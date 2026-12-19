import { randomBytes } from "node:crypto";
import { WorkerProviderError, type WorkerProvider } from "aurotrone/plugin-sdk/plugin-entry";
import type { SpawnResult } from "aurotrone/plugin-sdk/process-runtime";
import { withSetupSecretEgress } from "aurotrone/plugin-sdk/secret-egress-runtime";
import type { SecretRef } from "aurotrone/plugin-sdk/secret-ref-runtime";
import { runTaskboxProcess } from "./taskbox-process.js";
import type { LeaseCommandContext } from "./taskbox-worker-command.js";
import { assertTaskboxLeaseId, parseTaskboxProfile } from "./taskbox-worker-profile.js";

const UPSTREAM_PROXY_ENV = "TASKBOX_SETUP_PROXY";

function quote(value: string): string {
  if (value.includes("\0")) {
    throw new Error("Cloud setup environment cannot contain NUL");
  }
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export function assertTaskboxSetupEgressTarget(params: {
  target: string;
  projectPrepared?: boolean;
}): void {
  if (params.target !== "linux") {
    throw new Error("Setup secrets require a coordinator-owned Linux lease; select Linux");
  }
  if (params.projectPrepared === false) {
    throw new WorkerProviderError(
      "Protected repository setup requires a prepared Linux workspace; configure or select a machine class before retrying",
    );
  }
}

export function createTaskboxSetupCommandRunner(params: {
  resolveBinary: (binary?: string, signal?: AbortSignal) => Promise<string>;
}): NonNullable<WorkerProvider["runSetupCommand"]> {
  return async (lease, command) => {
    command.assertCurrent();
    const profile = parseTaskboxProfile(lease.profile);
    if (!Object.keys(profile.setupSecrets ?? {}).length) {
      return undefined;
    }
    assertTaskboxLeaseId(lease.leaseId);
    const binary = await params.resolveBinary(profile.binary, command.signal);
    const createScript = (env?: Record<string, string>) =>
      `set -eu\ncd -- ${quote(command.workspaceDir)}\nexport HOME=${quote(command.homeDir)}\nnode -e ${quote(command.createScript(env))}`;
    assertTaskboxSetupEgressTarget({
      target: profile.target,
    });
    return await runTaskboxSetupEgress({
      binary,
      provider: profile.provider,
      id: lease.leaseId,
      secrets: profile.setupSecrets ?? {},
      createScript,
      timeoutMs: command.timeoutMs,
      assertCurrent: command.assertCurrent,
      signal: command.signal,
    });
  };
}

export async function runTaskboxSetupEgress(
  params: LeaseCommandContext & {
    secrets: Readonly<Record<string, SecretRef>>;
    createScript: (env: Record<string, string>) => string;
    timeoutMs: number;
    assertCurrent: () => void;
    signal?: AbortSignal;
  },
): Promise<SpawnResult> {
  const signal = AbortSignal.any([
    AbortSignal.timeout(params.timeoutMs),
    ...(params.signal ? [params.signal] : []),
  ]);
  params.assertCurrent();
  return await withSetupSecretEgress({ secrets: params.secrets, signal }, async (egress) => {
    signal.throwIfAborted();
    params.assertCurrent();
    const directory = `/tmp/aurotrone-setup-egress.${randomBytes(16).toString("hex")}`;
    const caFile = `${directory}/ca.pem`;
    const remoteEnv = {
      ...egress.remoteEnv,
      HTTPS_PROXY: "http://127.0.0.1:3128",
      https_proxy: "http://127.0.0.1:3128",
      NO_PROXY: "localhost,127.0.0.1,::1",
      no_proxy: "localhost,127.0.0.1,::1",
      NODE_USE_ENV_PROXY: "1",
      NODE_EXTRA_CA_CERTS: caFile,
      SSL_CERT_FILE: caFile,
      CURL_CA_BUNDLE: caFile,
      REQUESTS_CA_BUNDLE: caFile,
      GIT_SSL_CAINFO: caFile,
    };
    const delimiter = `SETUP_EGRESS_CA_${randomBytes(12).toString("hex")}`;
    const script = `#!/bin/bash
set -euo pipefail
umask 077
mkdir -- ${quote(directory)}
trap 'rm -rf -- ${quote(directory)}' EXIT
cat > ${quote(caFile)} <<'${delimiter}'
${egress.caBundle}
${delimiter}
unset HTTP_PROXY http_proxy ALL_PROXY all_proxy
${Object.entries(remoteEnv)
  .map(([name, value]) => `export ${name}=${quote(value)}`)
  .join("\n")}
${params.createScript(remoteEnv)}
`;
    const processAbort = new AbortController();
    const abort = () => {
      egress.revoke();
      processAbort.abort(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      params.assertCurrent();
      const result = await runTaskboxProcess(
        [
          params.binary,
          "egress",
          "run",
          "--id",
          params.id,
          "--provider",
          params.provider,
          "--allow-public-destinations",
          "--upstream-proxy-env",
          UPSTREAM_PROXY_ENV,
          "--no-sync",
          "--no-hydrate",
          "--script-stdin",
        ],
        {
          env: { TASKBOX_ENV_ALLOW: ",", [UPSTREAM_PROXY_ENV]: egress.hostEnv.HTTPS_PROXY },
          input: script,
          timeoutMs: params.timeoutMs,
          maxOutputBytes: 64 * 1024,
          killProcessTree: true,
          requireProcessTreeExtinction: true,
          killGraceMs: 75_000,
          signal: processAbort.signal,
        },
      );
      signal.throwIfAborted();
      params.assertCurrent();
      if (result.cleanup === "uncertain") {
        throw new Error("Setup egress cleanup is uncertain; stop the owned lease before retrying");
      }
      return result;
    } finally {
      egress.revoke();
      signal.removeEventListener("abort", abort);
    }
  });
}

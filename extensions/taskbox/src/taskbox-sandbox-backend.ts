import { coerceErrorMessage } from "aurotrone/plugin-sdk/error-runtime";
import type { SpawnResult } from "aurotrone/plugin-sdk/process-runtime";
import {
  createRemoteShellSandboxBackend,
  createRemoteShellSandboxSession,
  getSandboxBackendWorkdirResolver,
  SandboxRuntimeRetiredError,
  type CreateSandboxBackendParams,
  type ReservedSandboxBackendFactoryV1,
  type SandboxBackendManager,
} from "aurotrone/plugin-sdk/sandbox";
import { isRecord } from "aurotrone/plugin-sdk/string-coerce-runtime";
import { resolveTaskboxBinary } from "./taskbox-binary.js";
import { ensureManagedTaskboxBinary } from "./taskbox-managed-binary.js";
import { runTaskboxProcess } from "./taskbox-process.js";
import type { ResolvedTaskboxSandboxConfig } from "./taskbox-sandbox-config.js";
import { TASKBOX_SANDBOX_LEASE_ID_PATTERN } from "./taskbox-sandbox-lease.js";
import { isUnrecognizedLease } from "./taskbox-worker-command.js";
import { TASKBOX_LIFECYCLE_TIMEOUT_MS } from "./taskbox-worker-timeouts.js";

export const TASKBOX_SANDBOX_BACKEND_ID = "taskbox";
const TASKBOX_SANDBOX_SLUG = "aurotrone-sandbox";
const READY_STATES = new Set(["started", "running", "ready"]);

type TaskboxSandboxBackendDependencies = {
  aurotroneRoot: string;
  pluginConfig: ResolvedTaskboxSandboxConfig;
};

type TaskboxSandboxClient = {
  binary: string;
  pluginConfig: ResolvedTaskboxSandboxConfig;
  acquisition?: Promise<void>;
  execSupport?: Promise<void>;
};

function configLabel(config: ResolvedTaskboxSandboxConfig): string {
  return `${config.provider ?? "configured"}/${config.class ?? "default"}`;
}

function createClient(dependencies: TaskboxSandboxBackendDependencies): TaskboxSandboxClient {
  return {
    binary: resolveTaskboxBinary({
      explicit: dependencies.pluginConfig.binary,
      aurotroneRoot: dependencies.aurotroneRoot,
    }),
    pluginConfig: dependencies.pluginConfig,
  };
}

async function runTaskbox(
  client: TaskboxSandboxClient,
  action: string,
  args: string[],
  cwd: string | undefined,
  timeoutMs: number,
): Promise<SpawnResult> {
  client.acquisition ??= ensureManagedTaskboxBinary({ binary: client.binary, cwd })
    .then(({ binary }) => {
      client.binary = binary;
    })
    .catch((error: unknown) => {
      client.acquisition = undefined;
      throw error;
    });
  await client.acquisition;
  try {
    return await runTaskboxProcess([client.binary, ...args], {
      ...(cwd ? { cwd } : {}),
      killProcessTree: true,
      maxOutputBytes: 64 * 1024,
      timeoutMs,
    });
  } catch (error) {
    throw new Error(`Taskbox sandbox ${action} could not start: ${coerceErrorMessage(error)}`, {
      cause: error,
    });
  }
}

function assertTaskboxSuccess(action: string, result: SpawnResult): void {
  if (result.code !== 0) {
    const detail =
      action === "warmup"
        ? `exit ${String(result.code)}`
        : result.stderr.trim() || result.stdout.trim() || `exit ${String(result.code)}`;
    throw new Error(`Taskbox sandbox ${action} failed: ${detail}`);
  }
}

async function requireExecSupport(client: TaskboxSandboxClient, cwd: string): Promise<void> {
  client.execSupport ??= runTaskbox(
    client,
    "exec capability",
    [
      "exec",
      "--check",
      ...(client.pluginConfig.provider ? ["--provider", client.pluginConfig.provider] : []),
    ],
    cwd,
    10_000,
  )
    .then((result) => {
      assertTaskboxSuccess("exec capability", result);
      const capability: unknown = JSON.parse(result.stdout);
      if (
        !isRecord(capability) ||
        capability.execution !== true ||
        capability.currentRepoStop !== true
      ) {
        throw new Error("The configured provider lacks repository-owned execution or cleanup.");
      }
    })
    .catch((error: unknown) => {
      client.execSupport = undefined;
      throw new Error(
        "Taskbox sandbox requires a build with claim-owned `taskbox exec` and repository-scoped cleanup for the configured provider. Upgrade Taskbox or select a supported provider before provisioning.",
        { cause: error },
      );
    });
  await client.execSupport;
}

function inspectLease(client: TaskboxSandboxClient, leaseId: string, cwd?: string) {
  return runTaskbox(
    client,
    "inspect",
    ["inspect", "--id", leaseId, "--json"],
    cwd,
    TASKBOX_LIFECYCLE_TIMEOUT_MS,
  );
}

function parseLeaseInspection(result: SpawnResult, leaseId: string) {
  assertTaskboxSuccess("inspect", result);
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    throw new Error(`Taskbox sandbox inspect returned invalid JSON for ${leaseId}`);
  }
  if (!isRecord(parsed) || parsed.id !== leaseId) {
    throw new Error(`Taskbox sandbox inspect did not return the requested lease ${leaseId}`);
  }
  const state = typeof parsed.state === "string" ? parsed.state : "";
  return { state, ready: parsed.ready === true || READY_STATES.has(state) };
}

async function ensureLease(client: TaskboxSandboxClient, leaseId: string, cwd: string) {
  await requireExecSupport(client, cwd);
  const config = client.pluginConfig;
  const result = await runTaskbox(
    client,
    "warmup",
    [
      "warmup",
      ...(config.provider ? ["--provider", config.provider] : []),
      ...(config.class ? ["--class", config.class] : []),
      "--lease-id",
      leaseId,
      "--slug",
      TASKBOX_SANDBOX_SLUG,
      "--keep",
      ...(config.ttl ? ["--ttl", config.ttl] : []),
      ...(config.idleTimeout ? ["--idle-timeout", config.idleTimeout] : []),
    ],
    cwd,
    10 * 60_000,
  );
  assertTaskboxSuccess("warmup", result);
  const lease = parseLeaseInspection(await inspectLease(client, leaseId, cwd), leaseId);
  if (!lease.ready) {
    throw new Error(`Taskbox lease ${leaseId} is not ready (state=${lease.state || "unknown"})`);
  }
}

async function stopLease(client: TaskboxSandboxClient, leaseId: string, cwd?: string) {
  const result = await runTaskbox(
    client,
    "stop",
    ["stop", "--current-repo", "--id", leaseId],
    cwd,
    5 * 60_000,
  );
  assertTaskboxSuccess("stop", result);
}

export function createTaskboxSandboxBackendFactory(
  dependencies: TaskboxSandboxBackendDependencies,
): ReservedSandboxBackendFactoryV1 {
  const client = createClient(dependencies);
  return async (params) => {
    if ((params.cfg.docker.binds?.length ?? 0) > 0) {
      throw new Error("Taskbox sandbox backend does not support sandbox.docker.binds.");
    }
    const { runtimeId, assertRuntimeCurrent, workspaceDir } = params;
    if (!TASKBOX_SANDBOX_LEASE_ID_PATTERN.test(runtimeId)) {
      throw new Error("Taskbox sandbox requires a fixed lease runtime ID.");
    }
    assertRuntimeCurrent();
    await requireExecSupport(client, workspaceDir);
    assertRuntimeCurrent();
    try {
      await ensureLease(client, runtimeId, workspaceDir);
    } catch (error) {
      const lease = await inspectLease(client, runtimeId, workspaceDir)
        .then((result) => parseLeaseInspection(result, runtimeId))
        .catch(() => undefined);
      if (lease?.state === "released") {
        throw new SandboxRuntimeRetiredError(runtimeId);
      }
      throw error;
    }
    assertRuntimeCurrent();
    return createRemoteShellSandboxBackend(params, {
      backendId: TASKBOX_SANDBOX_BACKEND_ID,
      runtimeId,
      configLabel: configLabel(client.pluginConfig),
      configLabelKind: "Lease",
      createSession: async () =>
        createRemoteShellSandboxSession({
          assertCurrent: assertRuntimeCurrent,
          buildCommand: ({ remoteCommand, tty }) => ({
            argv: [
              client.binary,
              "exec",
              "--id",
              runtimeId,
              ...(tty ? ["--pty"] : []),
              "--",
              "/bin/sh",
              "-c",
              remoteCommand,
            ],
            env: process.env,
            cwd: workspaceDir,
          }),
        }),
    });
  };
}

export function createTaskboxSandboxBackendManager(
  dependencies: TaskboxSandboxBackendDependencies,
): SandboxBackendManager {
  const client = createClient(dependencies);
  const label = configLabel(client.pluginConfig);
  return {
    async describeRuntime({ entry }) {
      if (!TASKBOX_SANDBOX_LEASE_ID_PATTERN.test(entry.containerName)) {
        return { running: false, configLabelMatch: false };
      }
      const result = await inspectLease(client, entry.containerName, entry.workspaceDir);
      if (isUnrecognizedLease(result, entry.containerName, "inspect")) {
        return { running: false, actualConfigLabel: entry.image, configLabelMatch: false };
      }
      const lease = parseLeaseInspection(result, entry.containerName);
      return {
        running: lease.ready,
        actualConfigLabel: entry.image,
        configLabelMatch: entry.image === label,
      };
    },
    async removeRuntime({ entry }) {
      if (!TASKBOX_SANDBOX_LEASE_ID_PATTERN.test(entry.containerName)) {
        throw new Error(`Taskbox sandbox runtime ${entry.containerName} is not a fixed lease id`);
      }
      try {
        await stopLease(client, entry.containerName, entry.workspaceDir);
      } catch (error) {
        if (entry.runtimeState !== "removing-pending" || !entry.workspaceDir) {
          throw error;
        }
        await ensureLease(client, entry.containerName, entry.workspaceDir);
        await stopLease(client, entry.containerName, entry.workspaceDir);
      }
    },
  };
}

export function resolveTaskboxSandboxWorkdir(params: CreateSandboxBackendParams): string {
  const resolver = getSandboxBackendWorkdirResolver("ssh");
  if (!resolver) {
    throw new Error("Taskbox sandbox backend requires the shared remote workspace layout");
  }
  return resolver({ ...params, cfg: { ...params.cfg, backend: "ssh" } });
}

import { isRecord } from "aurotrone/plugin-sdk/string-coerce-runtime";
import {
  taskboxCommandError,
  taskboxCommandOutput,
  parseTaskboxJson,
  runTaskboxCommand,
  sanitizeTaskboxNotice,
  type LeaseCommandContext,
} from "./taskbox-worker-command.js";
import { parseTaskboxLeaseLifetime, type ParsedInspect } from "./taskbox-worker-inspect.js";
import { parseTaskboxDurationMs, type parseTaskboxProfile } from "./taskbox-worker-profile.js";
import { inspectWithContext, isNonRunnableState } from "./taskbox-worker-provision-commands.js";
import {
  resolveTaskboxCheckpointCaptureTimeoutMs,
  resolveTaskboxLifecycleTimeoutMs,
  WARM_IMAGE_COMMAND_ROUND_TRIP_TIMEOUT_MS,
} from "./taskbox-worker-timeouts.js";

type CaptureContext = LeaseCommandContext & {
  profile: ReturnType<typeof parseTaskboxProfile>;
  signal?: AbortSignal;
  assertCurrent?: () => void;
  sourcePreparationTimeoutMs: number;
};

export async function prepareTaskboxCaptureLifetime(
  context: CaptureContext,
  dependencies: {
    observe: (inspect: ParsedInspect) => void;
  },
): Promise<void> {
  const assertCurrent = () => {
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
  };
  const command = (action: string, args: string[]) => {
    assertCurrent();
    return runTaskboxCommand({
      ...context,
      action,
      args,
      timeoutMs: resolveTaskboxLifecycleTimeoutMs(context.provider),
    });
  };
  const inspect = async () => {
    assertCurrent();
    const observed = await inspectWithContext(context);
    assertCurrent();
    if (!observed || isNonRunnableState(observed.state)) {
      throw new Error(
        "Taskbox capture preparation failed: lease_not_active; the source lease is no longer active",
      );
    }
    dependencies.observe(observed);
    return observed;
  };
  const windowMs =
    context.sourcePreparationTimeoutMs +
    WARM_IMAGE_COMMAND_ROUND_TRIP_TIMEOUT_MS +
    resolveTaskboxCheckpointCaptureTimeoutMs(context.provider);
  const failure = (reason: string, observed: ParsedInspect): never => {
    const expiry = observed.lifetime?.expiresAtMs;
    throw new Error(
      `Taskbox capture preparation failed: ${reason}; source expiry ${expiry ? new Date(expiry).toISOString() : "unknown"}. Request sufficient TTL at creation or finish without a new image.`,
    );
  };
  await inspect();
  const heartbeat = await command("capture heartbeat", [
    "heartbeat",
    "--provider",
    context.provider,
    "--id",
    context.id,
    "--json",
  ]);
  taskboxCommandOutput("capture heartbeat", heartbeat);
  let observed = await inspect();
  const notice = sanitizeTaskboxNotice(heartbeat.stderr);
  if (notice) {
    dependencies.observe({ ...observed, lifetime: { ...observed.lifetime, policyNotice: notice } });
  }
  if ((observed.lifetime?.expiresAtMs ?? 0) - Date.now() >= windowMs) {
    return;
  }

  const totalDeadline = async (current: ParsedInspect): Promise<number | undefined> => {
    const lifetime = current.lifetime;
    if (lifetime?.createdAtMs !== undefined && lifetime.ttlMs !== undefined) {
      return (
        lifetime.createdAtMs + Math.min(lifetime.ttlMs, lifetime.maxLifetimeMs ?? lifetime.ttlMs)
      );
    }
    const result = await command("capture lifetime", [
      "list",
      "--provider",
      context.provider,
      "--json",
    ]);
    if (result.termination !== "exit" || result.code !== 0) {
      throw taskboxCommandError("capture lifetime", { ...result, stdout: "" });
    }
    const rows = parseTaskboxJson(result.stdout, "list");
    assertCurrent();
    if (!Array.isArray(rows)) {
      return undefined;
    }
    const matches = rows.filter(
      (row) => isRecord(row) && row.id === context.id && row.provider === context.provider,
    );
    if (matches.length !== 1 || !isRecord(matches[0])) {
      return undefined;
    }
    const facts = parseTaskboxLeaseLifetime(matches[0]);
    const effective = { ...current.lifetime, ...facts };
    observed = { ...current, lifetime: effective };
    dependencies.observe(observed);
    return effective.createdAtMs !== undefined && effective.ttlMs !== undefined
      ? effective.createdAtMs +
          Math.min(effective.ttlMs, effective.maxLifetimeMs ?? effective.ttlMs)
      : undefined;
  };
  let deadline = await totalDeadline(observed);
  assertCurrent();
  if (deadline === undefined) {
    deadline = observed.lifetime?.expiresAtMs;
  }
  if (deadline !== undefined && deadline - Date.now() >= windowMs) {
    return;
  }
  const lifetime = observed.lifetime;
  if (lifetime?.runtimeExtension === false || context.provider === "daytona") {
    failure("lease_extension_unsupported_provider (creation-fixed lifetime)", observed);
  }
  if (lifetime?.extension === "deny") {
    failure("lease_extension_denied", observed);
  }
  if (lifetime?.createdAtMs === undefined || lifetime.ttlMs === undefined) {
    return failure("cannot establish the remaining total lifetime", observed);
  }
  const requestedMs = parseTaskboxDurationMs(context.profile.ttl)!;
  const settlementMs = 4 * resolveTaskboxLifecycleTimeoutMs(context.provider);
  const desiredMs =
    Math.ceil((Date.now() + windowMs + settlementMs - lifetime.createdAtMs) / 1000) * 1000;
  if (
    desiredMs > requestedMs ||
    (lifetime.maxLifetimeMs !== undefined && desiredMs > lifetime.maxLifetimeMs)
  ) {
    failure("the required source window exceeds the configured TTL or effective maximum", observed);
  }
  const args = [
    "extend",
    context.id,
    "--provider",
    context.provider,
    "--ttl",
    `${desiredMs / 1000}s`,
    "--json",
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    let result;
    try {
      result = await command("capture extension", args);
    } catch (error) {
      assertCurrent();
      observed = await inspect();
      await totalDeadline(observed);
      return failure(
        error instanceof Error ? error.message : "extension outcome is uncertain",
        observed,
      );
    }
    assertCurrent();
    let partial = false;
    if (result.stdout.trim()) {
      let value: unknown;
      try {
        value = JSON.parse(result.stdout);
      } catch {}
      if (isRecord(value)) {
        if (value.id !== context.id) {
          failure("extension returned a different lease id", observed);
        }
        partial = value.guestExpiryRefreshPending === true || Boolean(value.error);
      }
    }
    if (partial) {
      if (attempt === 0) {
        continue;
      }
      failure(
        `direct guest expiry refresh remains unconfirmed; reconcile with taskbox extend ${context.id} --provider ${context.provider} --ttl ${desiredMs / 1000}s --json using the same Taskbox state`,
        observed,
      );
    }
    if (result.termination !== "exit" || result.code !== 0) {
      const detail = taskboxCommandError("capture extension", result).message;
      const code = [
        "lease_extension_denied",
        "lease_extension_budget_exceeded",
        "lease_extension_unsupported_provider",
        "lease_extension_not_advancing",
        "lease_not_active",
      ].find((name) => detail.includes(name));
      observed = await inspect();
      await totalDeadline(observed);
      failure(code ?? detail, observed);
    }
    observed = await inspect();
    deadline = await totalDeadline(observed);
    assertCurrent();
    if (deadline !== undefined && deadline - Date.now() >= windowMs) {
      return;
    }
    failure("extension did not confirm sufficient remaining total lifetime", observed);
  }
}

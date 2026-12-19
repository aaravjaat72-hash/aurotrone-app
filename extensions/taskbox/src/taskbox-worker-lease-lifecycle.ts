import type { WorkerProvider, WorkerLeaseStatus } from "aurotrone/plugin-sdk/plugin-entry";
import {
  taskboxCommandOutput,
  runTaskboxCommand,
  type LeaseCommandContext,
} from "./taskbox-worker-command.js";
import type { createTaskboxHeartbeatManager } from "./taskbox-worker-heartbeat.js";
import {
  assertTaskboxLeaseId,
  parseTaskboxCleanupProfile,
  type parseTaskboxProfile,
} from "./taskbox-worker-profile.js";
import type { createTaskboxWorkerBinaryResolver } from "./taskbox-worker-provider-binary.js";
import { inspectWithContext, isNonRunnableState } from "./taskbox-worker-provision-commands.js";
import {
  assertTaskboxResourceReceipt,
  taskboxResourceIdentityArgs,
} from "./taskbox-worker-resource-receipt.js";
import {
  prepareTaskboxRetention,
  assertTaskboxRetentionOperation,
} from "./taskbox-worker-retention.js";
import { TASKBOX_RETENTION_MUTATION_TIMEOUT_MS } from "./taskbox-worker-timeouts.js";

type TaskboxProfile = ReturnType<typeof parseTaskboxProfile>;
type LeaseHeartbeatContext = LeaseCommandContext &
  Pick<TaskboxProfile, "heartbeatIntervalMs" | "heartbeatTimeoutMs" | "idleTimeout">;

export function createTaskboxWorkerLeaseLifecycle(options: {
  resolveBinary: ReturnType<typeof createTaskboxWorkerBinaryResolver>["resolve"];
  heartbeats: ReturnType<typeof createTaskboxHeartbeatManager>;
  signal: AbortSignal;
}) {
  const { resolveBinary, heartbeats } = options;
  const resolveLeaseContext = async (
    lease: Parameters<WorkerProvider["inspect"]>[0],
  ): Promise<{ context: LeaseHeartbeatContext; profile: TaskboxProfile }> => {
    const profile = parseTaskboxCleanupProfile(lease.profile);
    assertTaskboxLeaseId(lease.leaseId);
    const retention = lease.retention && prepareTaskboxRetention(profile, lease.retention);
    if (retention && (!lease.resourceReceipt || lease.resourceReceipt.leaseId !== lease.leaseId)) {
      throw new Error("Taskbox retained lifecycle requires the original resource receipt");
    }
    return {
      context: {
        binary: (await resolveBinary(profile.binary, lease.signal)).binary,
        heartbeatIntervalMs: profile.heartbeatIntervalMs,
        heartbeatTimeoutMs: profile.heartbeatTimeoutMs,
        id: lease.leaseId,
        idleTimeout: profile.idleTimeout,
        provider: profile.provider,
        ...(retention ? { retention } : {}),
        ...(lease.resourceReceipt ? { resourceReceipt: lease.resourceReceipt } : {}),
      },
      profile,
    };
  };

  return {
    resolveLeaseContext,
    async inspect(
      this: void,
      lease: Parameters<WorkerProvider["inspect"]>[0],
    ): Promise<WorkerLeaseStatus> {
      const { context } = await resolveLeaseContext(lease);
      const inspected = await inspectWithContext({
        ...context,
        signal: lease.signal,
      });
      lease.signal?.throwIfAborted();
      const receipt = lease.resourceReceipt ? { resourceReceipt: lease.resourceReceipt } : {};
      if (context.retention) {
        await heartbeats.stop(context.id);
        if (!inspected?.retention) {
          throw new Error("Taskbox retained observation is unavailable; ownership preserved");
        }
        return {
          status: inspected.retention.state === "running" ? "active" : "dormant",
          ...(inspected.retention.state === "running" ? { sharedHost: false } : {}),
          ...receipt,
          retention: inspected.retention,
        };
      }
      if (!inspected || isNonRunnableState(inspected.state)) {
        await heartbeats.stop(context.id);
        return { status: "unknown", ...receipt };
      }
      heartbeats.start({ ...context, lifetime: inspected.lifetime });
      return { status: "active", sharedHost: false, ...receipt };
    },
    async setRetainedState(
      this: void,
      lease: Parameters<NonNullable<WorkerProvider["setRetainedState"]>>[0],
    ) {
      lease.assertCurrent();
      assertTaskboxRetentionOperation(lease.operation);
      const operation = Object.freeze({ ...lease.operation });
      const { context } = await resolveLeaseContext(lease);
      const signal = AbortSignal.any([options.signal, ...(lease.signal ? [lease.signal] : [])]);
      const assertCurrent = () => {
        signal.throwIfAborted();
        lease.assertCurrent();
      };
      assertCurrent();
      await heartbeats.stop(context.id);
      const before = await inspectWithContext({ ...context, signal });
      assertCurrent();
      assertTaskboxResourceReceipt(lease.resourceReceipt, before?.resourceReceipt);
      const retention = context.retention;
      if (!retention || before?.retention?.state === "unavailable") {
        throw new Error("Taskbox retained ownership is unavailable; operation preserved");
      }
      const previous = before?.retention;
      const replay = previous?.operation?.id === operation.id;
      if (
        !previous ||
        (replay
          ? previous.operation?.action !== operation.action ||
            previous.operation.expectedClaimRevision !== operation.expectedClaimRevision
          : previous.claimRevision !== operation.expectedClaimRevision ||
            previous.operation?.phase === "pending")
      ) {
        throw new Error(
          "Taskbox retained lifecycle revision or operation changed; inspect before retrying",
        );
      }
      const result = await runTaskboxCommand({
        binary: context.binary,
        action: operation.action,
        args: [
          operation.action,
          "--provider",
          context.provider,
          "--id",
          context.id,
          "--operation-id",
          operation.id,
          "--owner-binding",
          retention.ownerBinding,
          "--expected-claim-revision",
          operation.expectedClaimRevision,
          ...taskboxResourceIdentityArgs(lease.resourceReceipt),
          "--json",
        ],
        timeoutMs: TASKBOX_RETENTION_MUTATION_TIMEOUT_MS,
        signal,
        assertCurrent,
      });
      assertCurrent();
      taskboxCommandOutput(operation.action, { ...result, stdout: "" });
      const after = await inspectWithContext({ ...context, signal });
      assertCurrent();
      assertTaskboxResourceReceipt(lease.resourceReceipt, after?.resourceReceipt);
      const observed = after?.retention;
      if (
        !observed ||
        observed.operation?.id !== operation.id ||
        observed.operation.action !== operation.action ||
        observed.operation.expectedClaimRevision !== operation.expectedClaimRevision ||
        observed.operation.phase !== "observed" ||
        observed.state !== (operation.action === "pause" ? "suspended" : "running")
      ) {
        throw new Error(
          "Taskbox retained lifecycle readback remains uncertain; preserve and retry the same operation",
        );
      }
      return observed;
    },
  };
}

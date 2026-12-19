import { isDeepStrictEqual } from "node:util";
import { coerceErrorMessage } from "aurotrone/plugin-sdk/error-runtime";
import { isRecord } from "aurotrone/plugin-sdk/string-coerce-runtime";
import { parseTaskboxJson } from "./taskbox-worker-command.js";
import { inspectWithContext } from "./taskbox-worker-provision-commands.js";
import { WARM_IMAGE_COMMAND_TIMEOUT_MS } from "./taskbox-worker-timeouts.js";
import {
  checkpointCommand,
  CHECKPOINT_ID_PATTERN,
  TaskboxCheckpointDeleteTimeoutError,
  deleteCheckpoint,
  type MaintenanceContext,
  type CheckpointContext,
} from "./taskbox-worker-warm-image-checkpoint.js";
import {
  taskboxWarmImageHoldingLeaseIds,
  isTaskboxWarmImageHeld,
  WARM_IMAGE_MAX_ENTRIES,
  withoutTaskboxWarmImageOperation,
  type WarmProfileRecord,
} from "./taskbox-worker-warm-image-records.js";
import {
  clearTaskboxWarmImageCapture,
  sameTaskboxWarmImageGeneration as sameImage,
  type openTaskboxWarmImageStore,
} from "./taskbox-worker-warm-image-store.js";

type RetirementContext = CheckpointContext | MaintenanceContext;

const RETIREMENT_RETRY_MS = 5 * 60_000;

export function createTaskboxWarmImageRetirement(dependencies: {
  openStore: () => ReturnType<typeof openTaskboxWarmImageStore>;
  isLeaseActive: (leaseId: string) => boolean;
  warn: (message: string) => void;
  warnOnce: (action: string, error: unknown, failed?: boolean) => void;
  deleteEmptyProfile: (key: string) => Promise<boolean>;
}) {
  const { openStore, warnOnce, deleteEmptyProfile } = dependencies;
  const timeouts = new Map<string, number>();
  const assertCurrent = (context: RetirementContext) => {
    context.assertCurrent?.();
    context.signal?.throwIfAborted();
  };
  const releaseRetirementHolds = async (
    context: MaintenanceContext,
    key: string,
    record: WarmProfileRecord,
    remainingMs: () => number,
  ) => {
    if (record.operation?.type !== "retire") {
      return record;
    }
    const checkpointId = record.operation.checkpointId;
    for (const leaseId of taskboxWarmImageHoldingLeaseIds(record, checkpointId)) {
      if (dependencies.isLeaseActive(leaseId) || remainingMs() <= 0) {
        continue;
      }
      const allocation = record.allocations[leaseId];
      try {
        await confirmTaskboxWarmImageLeaseGone(
          context,
          { leaseId, provider: record.backend },
          remainingMs,
        );
        await openStore().update(key, (current) => {
          assertCurrent(context);
          if (
            !current ||
            dependencies.isLeaseActive(leaseId) ||
            !isDeepStrictEqual(current.allocations[leaseId], allocation)
          ) {
            return undefined;
          }
          const allocations = { ...current.allocations };
          delete allocations[leaseId];
          return { ...current, allocations };
        });
      } catch (error) {
        assertCurrent(context);
        warnOnce(
          `allocation ${leaseId.slice(0, 128)} reconciliation`,
          coerceErrorMessage(error).slice(0, 1024),
        );
      }
    }
    return openStore().lookup(key);
  };

  const retireImage = async (
    context: RetirementContext,
    key: string,
    record: WarmProfileRecord,
    remainingMs: () => number = () => WARM_IMAGE_COMMAND_TIMEOUT_MS,
  ): Promise<void> => {
    const operation = record.operation;
    const pinned = (current: WarmProfileRecord) =>
      [current.image, current.previous].some(
        (image) =>
          operation?.type === "retire" &&
          image?.checkpointId === operation.checkpointId &&
          image.pinned,
      );
    if (operation?.type !== "retire") {
      return;
    }
    const holders = taskboxWarmImageHoldingLeaseIds(record, operation.checkpointId);
    if (holders.length > 0) {
      warnOnce(
        `checkpoint ${operation.checkpointId} retirement held`,
        `allocation leases: ${holders.join(", ").slice(0, 1024)}`,
        false,
      );
      return;
    }
    if (pinned(record)) {
      return;
    }
    const matches = (current: WarmProfileRecord | undefined) =>
      current?.operation?.type === "retire" &&
      current.operation.checkpointId === operation.checkpointId &&
      sameImage(current.image, record.image) &&
      sameImage(current.previous, record.previous) &&
      !pinned(current) &&
      !isTaskboxWarmImageHeld(current, operation.checkpointId);
    if (!matches(await openStore().lookup(key))) {
      return;
    }
    const periodic = "binaries" in context && context.periodic;
    const generation = JSON.stringify([
      key,
      operation.checkpointId,
      record.image?.checkpointId,
      record.image?.createdAtMs,
      record.previous?.checkpointId,
      record.previous?.createdAtMs,
    ]);
    const retryAt = timeouts.get(generation);
    if (periodic && retryAt !== undefined && performance.now() < retryAt) {
      return;
    }
    try {
      if (!(await deleteCheckpoint(context, operation.checkpointId, remainingMs))) {
        return;
      }
    } catch (error) {
      assertCurrent(context);
      if (matches(await openStore().lookup(key))) {
        if (periodic && error instanceof TaskboxCheckpointDeleteTimeoutError) {
          if (retryAt === undefined && timeouts.size >= WARM_IMAGE_MAX_ENTRIES) {
            const oldest = timeouts.keys().next();
            if (!oldest.done) {
              timeouts.delete(oldest.value);
            }
          }
          timeouts.set(
            generation,
            retryAt === undefined ? 0 : performance.now() + RETIREMENT_RETRY_MS,
          );
        } else if (periodic) {
          timeouts.delete(generation);
        }
        dependencies.warn(
          `Taskbox warm image checkpoint retirement (${operation.checkpointId} deletion obligation retained; retry during periodic maintenance or next warm-image-enabled worker teardown; inspect with aurotrone taskbox warm-images) failed: ${coerceErrorMessage(error)}`,
        );
      }
      return;
    }
    timeouts.delete(generation);
    await openStore().update(key, (current) => {
      assertCurrent(context);
      if (!current || !matches(current)) {
        return undefined;
      }
      const next = withoutTaskboxWarmImageOperation(current);
      if (next.image?.checkpointId === operation.checkpointId) {
        delete next.image;
      }
      if (next.previous?.checkpointId === operation.checkpointId) {
        delete next.previous;
      }
      return next;
    });
    await deleteEmptyProfile(key);
  };

  return { releaseRetirementHolds, retireImage };
}

async function confirmTaskboxWarmImageLeaseGone(
  context: MaintenanceContext,
  source: { leaseId?: string; provider?: string },
  remainingMs: () => number,
): Promise<void> {
  if (!source.leaseId || !source.provider || context.binaries.length === 0) {
    throw new Error("source lease, provider, or executable is unavailable");
  }
  for (const binary of context.binaries) {
    context.assertCurrent?.();
    context.signal?.throwIfAborted();
    const timeoutMs = remainingMs();
    if (timeoutMs <= 0) {
      throw new Error("reconciliation deadline exceeded");
    }
    const lease = await inspectWithContext({
      ...context,
      binary,
      id: source.leaseId,
      provider: source.provider,
      requireConfirmedAbsence: true,
      timeoutMs,
    });
    if (
      lease &&
      ![
        "stopped",
        "stopped_with_code",
        "terminated",
        "destroyed",
        "missing",
        "released",
        "expired",
      ].includes(lease.state)
    ) {
      throw new Error(
        `source lease ${source.leaseId} is still alive or unconfirmed (${lease.state})`,
      );
    }
  }
}

export async function reconcileTaskboxWarmImageCapture(
  context: MaintenanceContext,
  store: ReturnType<typeof openTaskboxWarmImageStore>,
  key: string,
  capture: Extract<NonNullable<WarmProfileRecord["operation"]>, { type: "capture" }>,
  remainingMs: () => number,
  info: (message: string) => void,
  isLeaseActive: (leaseId: string) => boolean,
): Promise<string | undefined> {
  const ids = new Set<string>();
  const assertCurrent = () => {
    context.assertCurrent?.();
    context.signal?.throwIfAborted();
    if (capture.leaseId && isLeaseActive(capture.leaseId)) {
      throw new Error(`source lease ${capture.leaseId} has an active dispatch`);
    }
  };
  const timeout = () => {
    assertCurrent();
    const ms = remainingMs();
    if (ms <= 0) {
      throw new Error("reconciliation deadline exceeded");
    }
    return ms;
  };
  try {
    await confirmTaskboxWarmImageLeaseGone(context, capture, timeout);
    for (const binary of context.binaries) {
      const records = parseTaskboxJson(
        await checkpointCommand(
          { ...context, binary },
          "list",
          ["checkpoint", "list", "--json"],
          timeout(),
        ),
        "checkpoint list",
      );
      if (records === null) {
        continue;
      }
      if (!Array.isArray(records)) {
        throw new Error("checkpoint list returned an invalid catalog");
      }
      for (const record of records) {
        if (
          !isRecord(record) ||
          typeof record.id !== "string" ||
          !CHECKPOINT_ID_PATTERN.test(record.id) ||
          typeof record.leaseId !== "string" ||
          !record.leaseId
        ) {
          throw new Error("checkpoint list returned an invalid checkpoint identity");
        }
        if (record.leaseId === capture.leaseId) {
          ids.add(record.id);
          if (record.provider !== capture.provider) {
            throw new Error(`checkpoint ${record.id} has an unexpected provider`);
          }
        }
      }
    }
    if (ids.size > 1) {
      throw new Error("multiple checkpoints match the source lease");
    }
    const record = await store.lookup(key);
    const current = record?.operation;
    assertCurrent();
    if (current?.type !== "capture" || current.id !== capture.id || current.phase !== "uncertain") {
      throw new Error("capture ownership changed");
    }
    const [checkpointId] = ids;
    if (
      checkpointId &&
      record &&
      (record.image?.checkpointId === checkpointId ||
        record.previous?.checkpointId === checkpointId ||
        isTaskboxWarmImageHeld(record, checkpointId))
    ) {
      throw new Error(
        `checkpoint ${checkpointId} is already owned by a published image or allocation`,
      );
    }
    if (checkpointId && !(await deleteCheckpoint(context, checkpointId, remainingMs))) {
      throw new Error("checkpoint deletion did not complete");
    }
    if (
      await clearTaskboxWarmImageCapture(store, key, capture.id, {
        assertCurrent,
        releaseSourceAllocation: true,
      })
    ) {
      info(
        `Taskbox warm image capture ${capture.id} reconciled: ${checkpointId ? `deleted unvalidated checkpoint ${checkpointId}` : "no checkpoint found"}`,
      );
    }
    return undefined;
  } catch (error) {
    assertCurrent();
    const checkpointIds = [...new Set([...(capture.checkpointIds ?? []), ...ids])].toSorted();
    if (checkpointIds.length > 0) {
      await store.update(key, (record) => {
        assertCurrent();
        return record?.operation?.type === "capture" &&
          record.operation.id === capture.id &&
          JSON.stringify(record.operation.checkpointIds) !== JSON.stringify(checkpointIds)
          ? { ...record, operation: { ...record.operation, checkpointIds } }
          : undefined;
      });
    }
    return `${coerceErrorMessage(error)}${checkpointIds.length ? `; candidate checkpoints: ${checkpointIds.join(", ")}` : ""}`;
  }
}

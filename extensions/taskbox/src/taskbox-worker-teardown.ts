import { coerceErrorMessage } from "aurotrone/plugin-sdk/error-runtime";
import type { WorkerProvider } from "aurotrone/plugin-sdk/plugin-entry";
import { stopTaskboxLease, type LeaseCommandContext } from "./taskbox-worker-command.js";
import type { createTaskboxHeartbeatManager } from "./taskbox-worker-heartbeat.js";
import {
  assertTaskboxLeaseId,
  parseTaskboxCleanupProfile,
  resolveTaskboxWarmImageProfile,
} from "./taskbox-worker-profile.js";
import { inspectWithContext } from "./taskbox-worker-provision-commands.js";
import type { createTaskboxWarmImageManager } from "./taskbox-worker-warm-image.js";

export function createTaskboxWorkerTeardown(dependencies: {
  heartbeats: ReturnType<typeof createTaskboxHeartbeatManager>;
  warmImages: ReturnType<typeof createTaskboxWarmImageManager>;
  providerSignal: AbortSignal;
  warn: (message: string) => void;
  resolveLeaseContext: (lease: Parameters<WorkerProvider["inspect"]>[0]) => Promise<{
    context: LeaseCommandContext;
    profile: ReturnType<typeof parseTaskboxCleanupProfile>;
  }>;
}) {
  const { heartbeats, warmImages, providerSignal, warn, resolveLeaseContext } = dependencies;
  const stopLease = async (
    context: LeaseCommandContext,
    onCleanupAccepted?: () => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    await heartbeats.stop(context.id);
    context.assertCurrent?.();
    await stopTaskboxLease({
      ...context,
      warn,
      onCleanupAccepted,
      signal,
    });
    context.assertCurrent?.();
    await warmImages.release({ ...context, signal });
  };
  return {
    stopLease,
    async destroy(this: void, lease: Parameters<WorkerProvider["destroy"]>[0]): Promise<void> {
      lease.signal?.throwIfAborted();
      assertTaskboxLeaseId(lease.leaseId);
      if (parseTaskboxCleanupProfile(lease.profile).warmImage === false) {
        await heartbeats.stop(lease.leaseId);
      }
      const { context, profile } = await resolveLeaseContext(lease).catch(
        async (error: unknown) => {
          await heartbeats.stop(lease.leaseId);
          throw error;
        },
      );
      if (lease.resourceReceipt) {
        if (
          !lease.assertCurrent ||
          profile.provider !== lease.resourceReceipt.identity.provider ||
          lease.leaseId !== lease.resourceReceipt.leaseId
        ) {
          throw new Error("Taskbox exact resource teardown authority is unavailable");
        }
        lease.assertCurrent();
        if (context.retention) {
          await inspectWithContext({ ...context, signal: lease.signal, exactTeardown: true });
          lease.assertCurrent();
        }
        await stopLease(
          {
            ...context,
            resourceReceipt: lease.resourceReceipt,
            assertCurrent: lease.assertCurrent,
          },
          undefined,
          lease.signal,
        );
        return;
      }
      let onCleanupAccepted = lease.onCleanupAccepted;
      try {
        const allocation = await warmImages.lookupLease(context.id);
        const captureProfile = resolveTaskboxWarmImageProfile(
          profile,
          allocation?.machineClass ?? profile.class,
          allocation ? (allocation.os ?? "linux") : profile.target,
        );
        if (captureProfile.warmImage) {
          await warmImages.capture({
            ...context,
            signal: lease.signal ? AbortSignal.any([providerSignal, lease.signal]) : providerSignal,
            profile: captureProfile,
            teardown: true,
            onCaptureStart: () => {
              onCleanupAccepted?.();
              onCleanupAccepted = undefined;
            },
          });
        }
      } catch (error) {
        if (lease.signal?.aborted) {
          await heartbeats.stop(context.id);
          lease.signal.throwIfAborted();
        }
        warn(
          `Taskbox warm image capture failed for lease ${context.id}: ${coerceErrorMessage(error)}; next step: taskbox stop --provider ${context.provider} ${context.id}`,
        );
      }
      await stopLease(context, onCleanupAccepted, lease.signal);
    },
  };
}

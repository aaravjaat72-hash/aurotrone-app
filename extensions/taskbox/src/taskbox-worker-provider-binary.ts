import { toErrorObject } from "aurotrone/plugin-sdk/error-runtime";
import { racePromiseWithAbortSignal } from "aurotrone/plugin-sdk/time-runtime";
import { resolveTaskboxBinary } from "./taskbox-binary.js";
import { ensureManagedTaskboxBinary, type TaskboxBinary } from "./taskbox-managed-binary.js";

export function createTaskboxWorkerBinaryResolver(dependencies: {
  aurotroneRoot: string;
  signal: AbortSignal;
  warn: (message: string) => void;
}) {
  const pathEnv = process.env.PATH;
  const binaries = new Map<string, Promise<TaskboxBinary>>();
  const reportedFallbacks = new Set<string>();
  let defaultCandidate: string | undefined;
  const discoverDefault = () =>
    (defaultCandidate ??= resolveTaskboxBinary({
      aurotroneRoot: dependencies.aurotroneRoot,
      pathEnv,
    }));
  return {
    async resolve(this: void, explicit?: string, signal?: AbortSignal): Promise<TaskboxBinary> {
      signal?.throwIfAborted();
      const candidate = explicit ?? discoverDefault();
      let resolution = binaries.get(candidate);
      if (!resolution) {
        dependencies.signal.throwIfAborted();
        resolution = ensureManagedTaskboxBinary({
          binary: candidate,
          ...(explicit ? { fallbackBinary: discoverDefault() } : {}),
          signal: dependencies.signal,
        })
          .then((resolved) => {
            dependencies.signal.throwIfAborted();
            return resolved;
          })
          .catch((error: unknown) => {
            binaries.delete(candidate);
            throw error;
          });
        binaries.set(candidate, resolution);
      }
      const resolved = await racePromiseWithAbortSignal(resolution, signal, ({ reason }) =>
        toErrorObject(reason, "Taskbox acquisition aborted"),
      );
      signal?.throwIfAborted();
      if (explicit && resolved.rejected && !reportedFallbacks.has(candidate)) {
        reportedFallbacks.add(candidate);
        dependencies.warn(resolved.rejected);
      }
      return resolved;
    },
    async settle() {
      await Promise.allSettled(binaries.values());
    },
  };
}

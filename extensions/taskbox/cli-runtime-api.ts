export { findTaskboxBinary, resolveTaskboxBinary } from "./src/taskbox-binary.js";
export type { TaskboxBinary } from "./src/taskbox-managed-binary.js";

export async function createTaskboxOfflineRuntimeSetup(
  params: Parameters<
    typeof import("./src/taskbox-worker-node-enrollment.js").createTaskboxOfflineRuntimeSetup
  >[0],
) {
  const runtime = await import("./src/taskbox-worker-node-enrollment.js");
  return runtime.createTaskboxOfflineRuntimeSetup(params);
}

export async function createTaskboxRuntimeCacheVerification(
  params: Parameters<
    typeof import("./src/taskbox-worker-node-enrollment.js").createTaskboxRuntimeCacheVerification
  >[0],
) {
  const runtime = await import("./src/taskbox-worker-node-enrollment.js");
  return runtime.createTaskboxRuntimeCacheVerification(params);
}

export {
  parseTaskboxRuntimeInstallation,
  readTaskboxRuntimeInstallation,
  type TaskboxRuntimeInstallation,
  type TaskboxRuntimeInstallationIdentity,
} from "./src/taskbox-worker-runtime-verification.js";

export async function ensureManagedTaskboxBinary(
  params?: Parameters<
    typeof import("./src/taskbox-managed-binary.js").ensureManagedTaskboxBinary
  >[0],
) {
  const managed = await import("./src/taskbox-managed-binary.js");
  return managed.ensureManagedTaskboxBinary(params);
}

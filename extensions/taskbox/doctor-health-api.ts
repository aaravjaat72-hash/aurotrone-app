import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveAurotroneRoot } from "./src/taskbox-worker-profile.js";
import {
  TASKBOX_CLOUD_WORKER_PROFILE_CHECK_ID,
  type TaskboxDoctorRegistrationHost,
  registerTaskboxWorkerProviderDoctorChecks as registerChecks,
} from "./src/doctor.js";

const TASKBOX_PLUGIN_ROOT = path.dirname(fileURLToPath(import.meta.url));

export { TASKBOX_CLOUD_WORKER_PROFILE_CHECK_ID };

export function registerWorkerProviderDoctorChecks(
  host: Omit<TaskboxDoctorRegistrationHost, "aurotroneRoot">,
): void {
  registerChecks({
    ...host,
    aurotroneRoot: resolveAurotroneRoot(TASKBOX_PLUGIN_ROOT),
  });
}

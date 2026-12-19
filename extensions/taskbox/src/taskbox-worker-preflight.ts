import { WorkerProviderError } from "aurotrone/plugin-sdk/plugin-entry";
import {
  isRecord,
  normalizeOptionalString as nonEmptyString,
} from "aurotrone/plugin-sdk/string-coerce-runtime";
import {
  taskboxCommandOutput,
  parseTaskboxJson,
  runTaskboxCommand,
} from "./taskbox-worker-command.js";
import { TASKBOX_CONFIG_TIMEOUT_MS } from "./taskbox-worker-timeouts.js";

export async function loadTaskboxConfigShow(params: {
  binary: string;
  signal?: AbortSignal;
}): Promise<unknown> {
  const result = await runTaskboxCommand({
    action: "config show",
    args: ["config", "show", "--json"],
    binary: params.binary,
    signal: params.signal,
    timeoutMs: TASKBOX_CONFIG_TIMEOUT_MS,
  });
  return parseTaskboxJson(taskboxCommandOutput("config show", result), "config show");
}

export async function assertAwsWorkerHasNoInstanceProfile(params: {
  binary: string;
  signal?: AbortSignal;
}): Promise<void> {
  const config = await loadTaskboxConfigShow(params);
  const instanceProfile =
    isRecord(config) && isRecord(config.aws) ? config.aws.instanceProfile : undefined;
  if (typeof instanceProfile !== "string") {
    throw new WorkerProviderError("Taskbox config show returned an invalid AWS instance profile");
  }
  if (nonEmptyString(instanceProfile)) {
    throw new WorkerProviderError("Taskbox AWS instance profile must be empty for cloud workers");
  }
}

export async function assertHetznerDesktopHasManagedCoordinator(params: {
  binary: string;
  signal?: AbortSignal;
}): Promise<void> {
  const config = await loadTaskboxConfigShow(params);
  const view = isRecord(config) ? config : undefined;
  if (nonEmptyString(view?.coordinator) && view?.brokerMode === "managed") {
    return;
  }
  throw new Error("Taskbox Hetzner desktop profiles require a managed coordinator");
}

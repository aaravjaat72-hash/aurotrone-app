import { formatErrorMessage } from "aurotrone/plugin-sdk/error-runtime";
import {
  ErrorCodes,
  errorShape,
  type GatewayRequestHandlerOptions,
} from "aurotrone/plugin-sdk/gateway-runtime";
import type { AurotronePluginApi } from "aurotrone/plugin-sdk/plugin-entry";
import { isRecord, normalizeOptionalString } from "aurotrone/plugin-sdk/string-coerce-runtime";
import {
  TASKBOX_WORKER_PROVIDER_ID,
  parseTaskboxProfile,
  resolveTaskboxWarmImageProfile,
} from "./taskbox-worker-profile.js";
import type { TaskboxSnapshotActions } from "./taskbox-worker-snapshot-actions.js";
import {
  taskboxWarmImageRecoveryHint,
  isTaskboxWarmImageHeld,
} from "./taskbox-worker-warm-image-records.js";
import {
  type TaskboxState,
  TaskboxWarmImageRequestError,
  listTaskboxLegacyWarmLeases,
  listTaskboxWarmImages,
  recoverTaskboxWarmImageCapture,
} from "./taskbox-worker-warm-image-store.js";

type Request = Pick<GatewayRequestHandlerOptions, "respond"> & { params?: unknown };

export async function mutateTaskboxImage(
  api: AurotronePluginApi,
  images: TaskboxSnapshotActions,
  action: "pin" | "delete" | "rollback",
  { params, respond }: Request,
): Promise<void> {
  const checkpointId = isRecord(params) ? normalizeOptionalString(params.checkpointId) : undefined;
  if (
    !checkpointId ||
    !isRecord(params) ||
    (action === "pin" && typeof params.pinned !== "boolean") ||
    Object.keys(params).some(
      (key) => key !== "checkpointId" && !(action === "pin" && key === "pinned"),
    )
  ) {
    sendError(
      respond,
      new Error(
        `taskbox.images.${action} requires checkpointId${action === "pin" ? " and pinned: boolean" : ""}.`,
      ),
      true,
    );
    return;
  }
  try {
    if (action === "pin") {
      respond(true, snapshotSummary(await images.pin(checkpointId, params.pinned === true)));
    } else if (action === "rollback") {
      respond(true, snapshotSummary(await images.rollback(checkpointId)));
    } else {
      const profiles = Object.values(api.runtime.config.current().cloudWorkers?.profiles ?? {})
        .filter((profile) => profile.provider.trim().toLowerCase() === TASKBOX_WORKER_PROVIDER_ID)
        .map((profile) => profile.settings ?? {});
      respond(true, await images.delete(checkpointId, profiles));
    }
  } catch (error) {
    sendError(respond, error, error instanceof TaskboxWarmImageRequestError);
  }
}

function sendError(respond: Request["respond"], error: unknown, invalidRequest = false) {
  const payload = { error: formatErrorMessage(error) };
  respond(
    false,
    payload,
    errorShape(
      invalidRequest ? ErrorCodes.INVALID_REQUEST : ErrorCodes.UNAVAILABLE,
      payload.error,
      {
        details: payload,
      },
    ),
  );
}

function profileStatus(settings: Readonly<Record<string, unknown>>) {
  try {
    const configured = parseTaskboxProfile(settings);
    const profile = resolveTaskboxWarmImageProfile(configured);
    const warmImages = profile.warmImage && profile.class ? "on" : "off";
    const reason =
      configured.warmImage === false
        ? "Disabled in this profile."
        : profile.target !== "linux"
          ? "Warm images require Linux."
          : !profile.class
            ? "Requires a configured or placement machine class."
            : configured.warmImage === true
              ? "Explicitly enabled in this profile."
              : "Enabled by default for Linux with a known machine class.";
    return {
      backend: configured.provider,
      machineClass: configured.class,
      os: configured.target,
      warmImages,
      reason,
    };
  } catch (error) {
    return { warmImages: "off", reason: formatErrorMessage(error) };
  }
}

function snapshotSummary(image: Awaited<ReturnType<typeof listTaskboxWarmImages>>[number]) {
  const allocations = Object.entries(image.allocations).toSorted(([a], [b]) => a.localeCompare(b));
  return {
    ...image,
    held: Boolean(image.checkpointId && isTaskboxWarmImageHeld(image, image.checkpointId)),
    allocationCount: allocations.length,
    allocations: Object.fromEntries(allocations.slice(0, 20)),
  };
}

async function snapshotStatus(state: TaskboxState) {
  return {
    images: (await listTaskboxWarmImages(state)).map(snapshotSummary),
    legacyLeases: (await listTaskboxLegacyWarmLeases(state)).map((lease) =>
      Object.assign(lease, { recoveryHint: taskboxWarmImageRecoveryHint(lease.selector) }),
    ),
  };
}

export async function listTaskboxImages(
  api: AurotronePluginApi,
  { params, respond }: Request,
): Promise<void> {
  if (params !== undefined && (!isRecord(params) || Object.keys(params).length > 0)) {
    sendError(respond, new Error("taskbox.images.list takes no parameters."), true);
    return;
  }
  try {
    const profiles = Object.entries(api.runtime.config.current().cloudWorkers?.profiles ?? {})
      .filter(([, profile]) => profile.provider.trim().toLowerCase() === TASKBOX_WORKER_PROVIDER_ID)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([id, profile]) => Object.assign({ id }, profileStatus(profile.settings ?? {})));
    respond(true, { ...(await snapshotStatus(api.runtime.state)), profiles });
  } catch (error) {
    sendError(respond, error);
  }
}

export async function recoverTaskboxImage(
  state: TaskboxState,
  { params, respond }: Request,
): Promise<void> {
  const selector = isRecord(params) ? normalizeOptionalString(params.selector) : undefined;
  if (
    !selector ||
    !isRecord(params) ||
    params.acknowledgeProviderCleanup !== true ||
    Object.keys(params).some((key) => key !== "selector" && key !== "acknowledgeProviderCleanup")
  ) {
    sendError(
      respond,
      new Error("Recovery requires a selector and acknowledgeProviderCleanup: true."),
      true,
    );
    return;
  }
  try {
    await recoverTaskboxWarmImageCapture(state, selector, true);
    respond(true, {
      ...(await snapshotStatus(state)),
      recoveredCapture: selector,
      nextSteps:
        "Restart the Gateway after manual reconciliation; the next eligible worker can capture again.",
    });
  } catch (error) {
    sendError(respond, error);
  }
}

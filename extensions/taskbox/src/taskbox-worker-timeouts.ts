type TaskboxProvisionTimeoutProfile = {
  provider: string;
  desktop?: boolean;
  setup?: string;
  warmImage?: boolean;
};

const TASKBOX_ACQUISITION_ENVELOPE_MS = 5 * 60_000;
const TASKBOX_BOOTSTRAP_TIMEOUT_MS = 20 * 60_000;
const TASKBOX_DESKTOP_BOOTSTRAP_TIMEOUT_MS = 45 * 60_000;
const TASKBOX_WARMUP_ATTEMPTS = 2;
export const TASKBOX_WARMUP_TIMEOUT_MS =
  TASKBOX_WARMUP_ATTEMPTS * (TASKBOX_ACQUISITION_ENVELOPE_MS + TASKBOX_BOOTSTRAP_TIMEOUT_MS);
export const TASKBOX_DESKTOP_WARMUP_TIMEOUT_MS =
  TASKBOX_WARMUP_ATTEMPTS *
  (TASKBOX_ACQUISITION_ENVELOPE_MS + TASKBOX_DESKTOP_BOOTSTRAP_TIMEOUT_MS);
const TASKBOX_COORDINATOR_READ_BUDGET_MS = 60_000;
const TASKBOX_LIFECYCLE_MARGIN_MS = 60_000;
export const TASKBOX_LIFECYCLE_TIMEOUT_MS =
  TASKBOX_COORDINATOR_READ_BUDGET_MS + TASKBOX_LIFECYCLE_MARGIN_MS;
export const TASKBOX_RETENTION_MUTATION_TIMEOUT_MS = 3 * 60_000 + TASKBOX_LIFECYCLE_MARGIN_MS;
export const TASKBOX_CONFIG_TIMEOUT_MS = 60_000;
export const TASKBOX_STOP_TIMEOUT_MS =
  2 * 10_000 + 35_000 + 2 * (5 * 60_000 + 20_000) + 5 * 60_000 + 10_000;
const TASKBOX_COMMAND_SETTLEMENT_TIMEOUT_MS = 10_000;
export const TASKBOX_HEARTBEAT_TIMEOUT_MS = 150_000;

export const TASKBOX_MACHINE_CATALOG_TIMEOUT_MS = 5_000;
export const WARM_IMAGE_COMMAND_TIMEOUT_MS = 60_000;
export const WARM_IMAGE_COMMAND_ROUND_TRIP_TIMEOUT_MS = 180_000;
export const WARM_IMAGE_NATIVE_WAIT_TIMEOUT_MS = 45 * 60_000;

export function resolveTaskboxCheckpointCaptureTimeoutMs(provider: string): number {
  const sourceLifecycleMs =
    provider === "machine0" ? 30 * 60_000 : provider === "daytona" ? 180_000 : 0;
  return (
    WARM_IMAGE_COMMAND_ROUND_TRIP_TIMEOUT_MS + WARM_IMAGE_NATIVE_WAIT_TIMEOUT_MS + sourceLifecycleMs
  );
}

export function resolveTaskboxWarmImageCaptureTimeoutMs(provider: string): number {
  return (
    8 * resolveTaskboxLifecycleTimeoutMs(provider) +
    TASKBOX_SETUP_TIMEOUT_MS +
    5 * WARM_IMAGE_COMMAND_TIMEOUT_MS +
    WARM_IMAGE_COMMAND_ROUND_TRIP_TIMEOUT_MS +
    resolveTaskboxCheckpointCaptureTimeoutMs(provider) +
    7 * TASKBOX_COMMAND_SETTLEMENT_TIMEOUT_MS
  );
}

const TASKBOX_MACHINE0_LIFECYCLE_TIMEOUT_MS =
  4 * TASKBOX_COORDINATOR_READ_BUDGET_MS + TASKBOX_LIFECYCLE_MARGIN_MS;
export const TASKBOX_SETUP_TIMEOUT_MS = 15 * 60_000;
export const TASKBOX_PROJECT_PREPARATION_TIMEOUT_MS = 4 * TASKBOX_SETUP_TIMEOUT_MS;
const TASKBOX_NODE_ENROLLMENT_TIMEOUT_FLOOR_MS = 15 * 60_000;
export const TASKBOX_NODE_ENROLLMENT_DIAGNOSTIC_TIMEOUT_MS = 60_000;

export function resolveTaskboxNodeEnrollmentTimeoutMs(bootstrapTimeoutMs?: number): number {
  return Math.max(TASKBOX_NODE_ENROLLMENT_TIMEOUT_FLOOR_MS, bootstrapTimeoutMs ?? 0);
}

export const TASKBOX_MACHINE0_READY_WAIT_TIMEOUT = "4m";

export function resolveTaskboxReadyPollIntervalMs(provider: string): number {
  return provider === "machine0" ? 60_000 : 2_000;
}

export function resolveTaskboxLifecycleTimeoutMs(provider: string): number {
  return provider === "machine0"
    ? TASKBOX_MACHINE0_LIFECYCLE_TIMEOUT_MS
    : TASKBOX_LIFECYCLE_TIMEOUT_MS;
}

export function resolveTaskboxProvisionBaseTimeoutMs(
  profile: TaskboxProvisionTimeoutProfile,
): number {
  const warmupTimeoutMs = profile.desktop
    ? TASKBOX_DESKTOP_WARMUP_TIMEOUT_MS
    : TASKBOX_WARMUP_TIMEOUT_MS;
  const lifecycleTimeoutMs = resolveTaskboxLifecycleTimeoutMs(profile.provider);
  return warmupTimeoutMs + lifecycleTimeoutMs * (profile.provider === "machine0" ? 2 : 1);
}

export function countTaskboxProvisionSetupPhases(profile: TaskboxProvisionTimeoutProfile): number {
  return Number(Boolean(profile.desktop)) + Number(Boolean(profile.setup));
}

export function resolveTaskboxProvisionCallTimeoutMs(
  profile: TaskboxProvisionTimeoutProfile,
  nodeBootstrapTimeoutMs?: number,
): number {
  return (
    resolveTaskboxProvisionBaseTimeoutMs(profile) +
    countTaskboxProvisionSetupPhases(profile) * TASKBOX_SETUP_TIMEOUT_MS +
    2 * resolveTaskboxNodeEnrollmentTimeoutMs(nodeBootstrapTimeoutMs) +
    TASKBOX_NODE_ENROLLMENT_DIAGNOSTIC_TIMEOUT_MS +
    TASKBOX_STOP_TIMEOUT_MS +
    3 * TASKBOX_COMMAND_SETTLEMENT_TIMEOUT_MS +
    (profile.warmImage === false
      ? 0
      : TASKBOX_PROJECT_PREPARATION_TIMEOUT_MS +
        resolveTaskboxWarmImageCaptureTimeoutMs(profile.provider))
  );
}

export function resolveTaskboxDestroyTimeoutMs(
  profile: Pick<TaskboxProvisionTimeoutProfile, "provider" | "warmImage">,
): number {
  return (
    TASKBOX_STOP_TIMEOUT_MS +
    2 * TASKBOX_COMMAND_SETTLEMENT_TIMEOUT_MS +
    (profile.warmImage === false ? 0 : resolveTaskboxWarmImageCaptureTimeoutMs(profile.provider))
  );
}

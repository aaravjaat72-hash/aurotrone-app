import { createHash } from "node:crypto";
import path from "node:path";
import {
  WorkerProviderError,
  type WorkerMachineOption,
  type WorkerProfile,
  type WorkerRetentionPolicy,
} from "aurotrone/plugin-sdk/plugin-entry";
import { isSecretRef, isValidSecretRef } from "aurotrone/plugin-sdk/secret-input";
import type { SecretRef } from "aurotrone/plugin-sdk/secret-ref-runtime";
import {
  asOptionalRecord,
  normalizeOptionalString as nonEmptyString,
} from "aurotrone/plugin-sdk/string-coerce-runtime";
import {
  parseTaskboxMachineType,
  resolveTaskboxMachineType,
} from "./taskbox-worker-machine-types.js";
import { TASKBOX_HEARTBEAT_TIMEOUT_MS } from "./taskbox-worker-timeouts.js";

const PROFILE_KEYS = new Set([
  "azureSandboxDiskId",
  "binary",
  "class",
  "type",
  "desktop",
  "idleTimeout",
  "provider",
  "runSetupScript",
  "setup",
  "setupEnv",
  "setupSecrets",
  "ttl",
  "target",
  "warmImage",
]);
const GO_DURATION_PATTERN = /^\+?(?:(?:\d+(?:\.\d*)?|\.\d+)(?:ns|us|µs|μs|ms|s|m|h))+$/u;
const GO_DURATION_TOKEN_PATTERN = /(\d+(?:\.\d*)?|\.\d+)(ns|us|µs|μs|ms|s|m|h)/gu;
const MAX_GO_DURATION_NANOSECONDS = 9_223_372_036_854_775_807n;
const TASKBOX_LEASE_ID_DOMAIN = "aurotrone:taskbox-worker-lease-id:v1\0";
const LEGACY_PROVISION_OPERATION_ID_PATTERN = /^provision:[a-f0-9]{64}$/u;
const DURATION_UNIT_NANOSECONDS: Readonly<Record<string, bigint>> = {
  h: 3_600_000_000_000n,
  m: 60_000_000_000n,
  s: 1_000_000_000n,
  ms: 1_000_000n,
  us: 1_000n,
  µs: 1_000n,
  μs: 1_000n,
  ns: 1n,
};

type TaskboxProfile = {
  azureSandboxDiskId?: string;
  binary?: string;
  class?: string;
  type?: string;
  desktop?: boolean;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  idleTimeout: string;
  idleTimeoutMs: number;
  provider: string;
  ttl: string;
  target: TaskboxOperatingSystem;
  setup?: string;
  setupSecrets?: Record<string, SecretRef & { source: "store" }>;
  warmImage?: boolean;
};

const MAX_TASKBOX_MACHINE_CLASS_LENGTH = 128;
const MAX_TASKBOX_MACHINE_OPTIONS = 64;
export const TASKBOX_ENROLLABLE_TARGETS = [
  "linux",
  "windows/wsl2",
  "windows/normal",
  "macos",
] as const;
export type TaskboxOperatingSystem = (typeof TASKBOX_ENROLLABLE_TARGETS)[number];
export const TASKBOX_OS_LABELS: Record<TaskboxOperatingSystem, string> = {
  linux: "Linux",
  "windows/wsl2": "Windows (WSL2)",
  "windows/normal": "Windows",
  macos: "macOS",
};

function parseTaskboxOperatingSystem(value: unknown): TaskboxOperatingSystem {
  if (value === undefined) {
    return "linux";
  }
  const target = nonEmptyString(value);
  const supported = TASKBOX_ENROLLABLE_TARGETS.find((os) => os === target);
  if (supported) {
    return supported;
  }
  throw new WorkerProviderError(
    `Taskbox target must be ${TASKBOX_ENROLLABLE_TARGETS.join(" or ")}`,
  );
}
const TASKBOX_DESKTOP_PROVIDERS = new Set(["aws", "azure", "hetzner"]);

export type TaskboxMachineShape = Readonly<{
  class: string;
  os: TaskboxOperatingSystem;
  cpu?: number;
  memoryGb?: number;
  label?: string;
}>;

export const TASKBOX_WORKER_PROVIDER_ID = "taskbox";

function requirePositiveDuration(
  value: unknown,
  key: string,
): { duration: string; milliseconds: number } {
  const duration = nonEmptyString(value);
  const nanoseconds = duration ? parsePositiveGoDurationNanoseconds(duration) : undefined;
  if (!duration || nanoseconds === undefined) {
    throw new WorkerProviderError(
      `Taskbox profile ${key} must be a positive Go duration such as 60m`,
    );
  }
  return { duration, milliseconds: Number(nanoseconds) / 1_000_000 };
}

export function parseTaskboxDurationMs(value: unknown): number | undefined {
  const text = nonEmptyString(value);
  const nanoseconds = text ? parsePositiveGoDurationNanoseconds(text) : undefined;
  return nanoseconds === undefined ? undefined : Number(nanoseconds) / 1_000_000;
}

function parsePositiveGoDurationNanoseconds(duration: string): bigint | undefined {
  if (!GO_DURATION_PATTERN.test(duration)) {
    return undefined;
  }
  let total = 0n;
  for (const match of duration.matchAll(GO_DURATION_TOKEN_PATTERN)) {
    const numberText = match[1];
    const unit = match[2] ? DURATION_UNIT_NANOSECONDS[match[2]] : undefined;
    if (!numberText || unit === undefined) {
      return undefined;
    }
    const [wholeText = "", fractionText = ""] = numberText.split(".", 2);
    const whole = wholeText.replace(/^0+/u, "") || "0";
    if (whole.length > 19) {
      return undefined;
    }
    total += BigInt(whole) * unit;
    const fraction = fractionText.slice(0, 18);
    if (fraction) {
      total += (BigInt(fraction) * unit) / 10n ** BigInt(fraction.length);
    }
    if (total > MAX_GO_DURATION_NANOSECONDS) {
      return undefined;
    }
  }
  return total > 0n ? total : undefined;
}

export function heartbeatIntervalMs(idleTimeoutMs: number): number {
  const referenceIntervalMs = Math.max(5_000, Math.min(60_000, idleTimeoutMs / 3));
  return Math.min(referenceIntervalMs, Math.max(1, Math.floor(idleTimeoutMs / 2)));
}

export function parseTaskboxProfile(profile: Readonly<Record<string, unknown>>): TaskboxProfile {
  for (const key of Object.keys(profile)) {
    if (!PROFILE_KEYS.has(key)) {
      throw new WorkerProviderError(`unknown Taskbox profile setting: ${key}`);
    }
  }

  const provider = nonEmptyString(profile.provider)?.toLowerCase();
  const machineClass = nonEmptyString(profile.class);
  const machineType = parseTaskboxMachineType(profile, provider);
  const target = parseTaskboxOperatingSystem(profile.target);
  if (!provider) {
    throw new WorkerProviderError("Taskbox profile provider must be a non-empty string");
  }
  if (profile.class !== undefined && !machineClass) {
    throw new WorkerProviderError("Taskbox profile class must be a non-empty string");
  }
  const { duration: ttl } = requirePositiveDuration(profile.ttl, "ttl");
  const { duration: idleTimeout, milliseconds: idleTimeoutMs } = requirePositiveDuration(
    profile.idleTimeout,
    "idleTimeout",
  );
  const binary = nonEmptyString(profile.binary);
  if (profile.binary !== undefined && !binary) {
    throw new WorkerProviderError("Taskbox profile binary must be a non-empty string");
  }
  if (binary && !path.isAbsolute(binary)) {
    throw new WorkerProviderError("Taskbox profile binary must be an absolute path");
  }
  const setup = nonEmptyString(profile.setup);
  if (profile.setup !== undefined && !setup) {
    throw new WorkerProviderError("Taskbox profile setup must be a non-empty command string");
  }
  if (profile.setupEnv !== undefined) {
    throw new WorkerProviderError(
      "Taskbox profile setupEnv is retired; run aurotrone doctor --fix to migrate protected, destination-bound store entries to setupSecrets. Repair any reported entries before provisioning; plaintext forwarding is unavailable.",
    );
  }
  const setupSecrets = parseTaskboxSetupSecrets(profile.setupSecrets);
  const azureSandboxDiskId = nonEmptyString(profile.azureSandboxDiskId);
  if (
    profile.azureSandboxDiskId !== undefined &&
    (provider !== "azure-sandbox" || !azureSandboxDiskId || azureSandboxDiskId.length > 256)
  ) {
    throw new WorkerProviderError(
      "Taskbox Azure Sandbox disk ID requires an azure-sandbox profile and a non-empty string of at most 256 characters",
    );
  }
  const desktop = profile.desktop;
  if (desktop !== undefined && typeof desktop !== "boolean") {
    throw new WorkerProviderError("Taskbox profile desktop must be a boolean");
  }
  if (desktop && !TASKBOX_DESKTOP_PROVIDERS.has(provider)) {
    throw new WorkerProviderError(
      "Taskbox desktop profiles support only AWS, Azure, and coordinator-backed Hetzner",
    );
  }
  const warmImage = profile.warmImage;
  if (warmImage !== undefined && typeof warmImage !== "boolean") {
    throw new WorkerProviderError("Taskbox profile warmImage must be a boolean");
  }
  return {
    ...(azureSandboxDiskId ? { azureSandboxDiskId } : {}),
    binary,
    class: machineClass,
    ...(machineType ? { type: machineType } : {}),
    desktop,
    heartbeatIntervalMs: heartbeatIntervalMs(idleTimeoutMs),
    heartbeatTimeoutMs: Math.min(
      TASKBOX_HEARTBEAT_TIMEOUT_MS,
      Math.max(1, Math.floor(idleTimeoutMs / 2)),
    ),
    idleTimeout,
    idleTimeoutMs,
    provider,
    setup,
    setupSecrets,
    ttl,
    target,
    warmImage,
  };
}

export function parseTaskboxCleanupProfile(
  profile: Parameters<typeof parseTaskboxProfile>[0],
): TaskboxProfile {
  const { setupEnv: retiredSetupEnv, ...settings } = profile;
  const parsed = parseTaskboxProfile(settings);
  if (retiredSetupEnv !== undefined) {
    parsed.warmImage = false;
  }
  return parsed;
}

export function isReservedTaskboxSetupSecretName(name: string): boolean {
  return (
    [
      "TASKBOX_ENV_ALLOW",
      "HOME",
      "PATH",
      "LANG",
      "NODE_EXTRA_CA_CERTS",
      "SSL_CERT_FILE",
      "CURL_CA_BUNDLE",
      "GIT_SSL_CAINFO",
      "REQUESTS_CA_BUNDLE",
      "NODE_USE_ENV_PROXY",
      "TASKBOX_SETUP_PROXY",
    ].includes(name) ||
    /^(?:https?|all|no)_proxy$/iu.test(name) ||
    name.startsWith("AUROTRONE_")
  );
}

export function parseTaskboxSetupSecrets(value: unknown): TaskboxProfile["setupSecrets"] {
  if (value === undefined) {
    return undefined;
  }
  const entries = asOptionalRecord(value);
  if (!entries) {
    throw new WorkerProviderError("Taskbox profile setupSecrets must be a map of store SecretRefs");
  }
  if (Object.keys(entries).length > 16) {
    throw new WorkerProviderError("Taskbox profile setupSecrets must contain at most 16 names");
  }
  const parsed: NonNullable<TaskboxProfile["setupSecrets"]> = {};
  for (const [name, ref] of Object.entries(entries)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) {
      throw new WorkerProviderError(
        "Taskbox profile setupSecrets keys must be valid POSIX environment variable names",
      );
    }
    if (isReservedTaskboxSetupSecretName(name)) {
      throw new WorkerProviderError(`Taskbox profile setupSecrets name ${name} is reserved`);
    }
    if (!isSecretRef(ref) || !isValidSecretRef(ref) || ref.source !== "store") {
      throw new WorkerProviderError(
        `Taskbox profile setupSecrets entry ${name} must use a store SecretRef { source: "store", provider, id }; inline values and other sources are unavailable`,
      );
    }
    parsed[name] = { source: "store", provider: ref.provider, id: ref.id };
  }
  return parsed;
}

export function resolveTaskboxWarmImageProfile(
  profile: TaskboxProfile,
  machineClass = profile.type ?? profile.class,
  target = profile.target,
) {
  if (target === "windows/wsl2" && profile.desktop) {
    throw new WorkerProviderError(
      "Taskbox WSL2 does not support desktops; select native Windows for a desktop viewer",
    );
  }
  const machineType =
    profile.provider === "azure-sandbox" ? resolveTaskboxMachineType(machineClass) : undefined;
  return {
    ...profile,
    type: machineType,
    class: machineType ?? machineClass,
    target,
    warmImage: target === "linux" && (profile.warmImage ?? machineClass !== undefined),
  };
}

export function resolveTaskboxWarmImageProfileKey(
  profile: TaskboxProfile,
  projectKey?: string,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        backendProvider: profile.provider,
        ...(profile.azureSandboxDiskId ? { azureSandboxDiskId: profile.azureSandboxDiskId } : {}),
        ...(profile.target !== "linux" ? { target: profile.target } : {}),
        setup: profile.setup ?? "",
        setupSecretMode: "protected-egress-v1",
        setupSecrets: Object.entries(profile.setupSecrets ?? {}).toSorted(([left], [right]) =>
          left.localeCompare(right),
        ),
        desktop: profile.desktop ?? false,
        machineClass: profile.class,
        ...(profile.type ? { machineType: profile.type } : {}),
        ...(projectKey ? { projectKey } : {}),
      }),
    )
    .digest("hex");
}

export function resolveTaskboxPreparationTarget(
  profile: WorkerProfile,
  machineClass?: string,
  os?: string,
) {
  const parsed = parseTaskboxProfile(profile);
  const effective = resolveTaskboxWarmImageProfile(
    parsed,
    machineClass ?? parsed.type ?? parsed.class,
    os === undefined ? parsed.target : parseTaskboxOperatingSystem(os),
  );
  return supportsResolvedTaskboxProjectPreparation(effective) &&
    effective.class &&
    effective.target === "linux"
    ? {
        machineClass: effective.class,
        platform: effective.target,
        profileKey: resolveTaskboxWarmImageProfileKey(effective),
      }
    : undefined;
}

export function supportsTaskboxProjectPreparation(
  profile: WorkerProfile,
  machineClass?: string,
  os?: string,
): boolean {
  const parsed = parseTaskboxProfile(profile);
  const resolved = resolveTaskboxWarmImageProfile(
    parsed,
    machineClass ?? parsed.type ?? parsed.class,
    os === undefined ? parsed.target : parseTaskboxOperatingSystem(os),
  );
  return supportsResolvedTaskboxProjectPreparation(resolved);
}

export function supportsResolvedTaskboxProjectPreparation(resolved: TaskboxProfile): boolean {
  return (
    Boolean(resolved.warmImage) ||
    Object.keys(resolved.setupSecrets ?? {}).length > 0 ||
    Boolean(
      resolved.provider === "azure-sandbox" &&
      resolved.azureSandboxDiskId &&
      resolved.target === "linux" &&
      resolved.class,
    )
  );
}

export function resolveTaskboxPreparedIdleTimeoutMs(profile: WorkerProfile): number | undefined {
  const parsed = parseTaskboxProfile(profile);
  return (parsed.warmImage === false && !parsed.azureSandboxDiskId) || parsed.target !== "linux"
    ? undefined
    : parsed.idleTimeoutMs;
}

export function isTaskboxSetupTargetCompatible(
  profile: TaskboxProfile,
  target: TaskboxOperatingSystem,
): boolean {
  return !profile.setup || (profile.target === "windows/normal") === (target === "windows/normal");
}

type TaskboxProvisionProfile = TaskboxProfile &
  ({ warmImage: false } | { warmImage: true; class: string });

export function resolveTaskboxProvisionProfile(
  profile: WorkerProfile,
  requestedClassValue: unknown,
  requestedOsValue?: unknown,
): { profile: TaskboxProvisionProfile } {
  const configured = parseTaskboxProfile(profile);
  const requestedClass = nonEmptyString(requestedClassValue);
  if (
    requestedClassValue !== undefined &&
    (!requestedClass || requestedClass.length > MAX_TASKBOX_MACHINE_CLASS_LENGTH)
  ) {
    throw new WorkerProviderError(
      "Taskbox machine class must be a non-empty string of at most 128 characters",
    );
  }
  const resolved = resolveTaskboxWarmImageProfile(
    configured,
    requestedClass ?? configured.type ?? configured.class,
    requestedOsValue === undefined
      ? configured.target
      : parseTaskboxOperatingSystem(requestedOsValue),
  );
  if (!isTaskboxSetupTargetCompatible(configured, resolved.target)) {
    const shell = resolved.target === "windows/normal" ? "PowerShell" : "POSIX";
    throw new WorkerProviderError(
      `Taskbox profile setup for ${configured.target} cannot run on ${resolved.target}; select a profile with settings.target=${resolved.target} and a compatible ${shell} setup command`,
    );
  }
  if (!resolved.warmImage) {
    return { profile: { ...resolved, warmImage: false } };
  }
  if (!resolved.class) {
    throw new WorkerProviderError(
      "Taskbox warmImage requires a configured class or a placement machine class",
    );
  }
  return { profile: { ...resolved, class: resolved.class, warmImage: true } };
}

export function listTaskboxMachineOptions(
  configuredClass: string | undefined,
  shapes: readonly TaskboxMachineShape[] = [],
): readonly WorkerMachineOption[] {
  const seen = new Set<string>();
  const options: WorkerMachineOption[] = [];
  for (const os of TASKBOX_ENROLLABLE_TARGETS) {
    const candidates = shapes.filter((shape) => {
      const key = `${shape.os}:${shape.class}`;
      if (
        shape.os !== os ||
        shape.class.length > MAX_TASKBOX_MACHINE_CLASS_LENGTH ||
        seen.has(key)
      ) {
        return false;
      }
      seen.add(key);
      return true;
    });
    if (candidates.length === 0) {
      continue;
    }
    const remaining = MAX_TASKBOX_MACHINE_OPTIONS - options.length;
    const reserveDefault =
      configuredClass !== undefined &&
      !candidates.slice(0, remaining).some((shape) => shape.class === configuredClass);
    for (const shape of candidates.slice(0, Math.max(0, remaining - Number(reserveDefault)))) {
      options.push({
        id: shape.class,
        os,
        label: shape.label ?? shape.class.replace(/^./u, (initial) => initial.toUpperCase()),
        ...(shape.cpu !== undefined ? { cpu: shape.cpu } : {}),
        ...(shape.memoryGb !== undefined ? { memoryGb: shape.memoryGb } : {}),
        ...(shape.class === configuredClass ? { default: true } : {}),
      });
    }
    if (reserveDefault && remaining > 0) {
      options.push({ id: configuredClass, os, label: configuredClass, default: true });
    }
  }
  return options;
}

export function buildTaskboxAllocationArgs(
  profile: TaskboxProfile,
  leaseId: string,
  slug: string,
  retention?: WorkerRetentionPolicy,
): string[] {
  const args = [
    "--provider",
    profile.provider,
    ...(retention
      ? [
          "--azure-sandbox-retention",
          "session-disk",
          "--azure-sandbox-owner-binding",
          retention.ownerBinding,
        ]
      : []),
    ...(profile.azureSandboxDiskId ? ["--azure-sandbox-disk-id", profile.azureSandboxDiskId] : []),
    "--network",
    "public",
    "--tailscale=false",
    ...(profile.type ? ["--type", profile.type] : profile.class ? ["--class", profile.class] : []),
    ...(profile.target === "linux" ? ["--target", "linux"] : []),
    ...(profile.target === "windows/wsl2" ? ["--target", "windows", "--windows-mode", "wsl2"] : []),
    ...(profile.target === "windows/normal"
      ? ["--target", "windows", "--windows-mode", "normal"]
      : []),
    ...(profile.target === "macos" ? ["--target", "macos", "--market", "on-demand"] : []),
    "--ttl",
    retention ? `${retention.computeWindowSeconds}s` : profile.ttl,
    "--idle-timeout",
    profile.idleTimeout,
    "--lease-id",
    leaseId,
    "--slug",
    slug,
    "--keep=true",
  ];
  if (profile.desktop) {
    args.push("--desktop");
    if (profile.target === "linux") {
      args.push("--browser", "--desktop-env", "xfce");
    }
  }
  return args;
}

export function resolveAurotroneRoot(pluginRoot: string | undefined): string {
  if (!pluginRoot) {
    return process.cwd();
  }
  const extensionsDir = path.dirname(pluginRoot);
  if (path.basename(extensionsDir) !== "extensions") {
    return process.cwd();
  }
  const extensionParent = path.dirname(extensionsDir);
  return path.basename(extensionParent) === "dist" ||
    path.basename(extensionParent) === "dist-runtime"
    ? path.dirname(extensionParent)
    : extensionParent;
}

export function operationSlug(operationId: string): string {
  return `aurotrone-${createHash("sha256").update(operationId).digest("hex").slice(0, 32)}`;
}

const LEASE_ID_PATTERN = /^(?:cbx_|tbx_)[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;

export function assertTaskboxLeaseId(leaseId: string): void {
  if (!LEASE_ID_PATTERN.test(leaseId)) {
    throw new Error("Taskbox lease id is invalid");
  }
}

export function operationLeaseId(operationId: string): string {
  if (!operationId.trim()) {
    throw new Error("Taskbox provision requires an operation id");
  }
  if (LEGACY_PROVISION_OPERATION_ID_PATTERN.test(operationId)) {
    throw new Error(
      "Legacy Taskbox provision state cannot be replayed safely; clean up any prior lease and dispatch again",
    );
  }
  return `cbx_${createHash("sha256")
    .update(TASKBOX_LEASE_ID_DOMAIN)
    .update(operationId)
    .digest("hex")
    .slice(0, 12)}`;
}

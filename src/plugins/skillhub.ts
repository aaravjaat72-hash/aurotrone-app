import {
  normalizeLowercaseStringOrEmpty,
  normalizeOptionalString,
} from "@aurotrone/normalization-core/string-coerce";
import { sanitizeTerminalText } from "../../packages/terminal-core/src/safe-text.js";
import type { PluginInstallRecord } from "../config/types.plugins.js";
import {
  DEFAULT_MAX_ARCHIVE_BYTES_ZIP,
  DEFAULT_MAX_ENTRIES,
  DEFAULT_MAX_EXTRACTED_BYTES,
  DEFAULT_MAX_ENTRY_BYTES,
  type ArchiveEntryKind,
} from "../infra/archive.js";
import { downloadSkillHubPackageArchive } from "../infra/skillhub-artifacts.js";
import {
  SkillHubRequestError,
  isDefaultSkillHubBaseUrl,
  resolveSkillHubBaseUrl,
} from "../infra/skillhub-client.js";
import { checkSkillHubPackageTrust } from "../infra/skillhub-install-trust.js";
import {
  normalizeSkillHubSha256Integrity,
  normalizeSkillHubSha256Hex,
} from "../infra/skillhub-integrity.js";
import {
  fetchSkillHubPackageArtifact,
  fetchSkillHubPackageDetail,
  fetchSkillHubPackageVersion,
  resolveLatestVersionFromPackage,
  type SkillHubPackageArtifactSummary,
  type SkillHubPackageArtifactResolverResponse,
  type SkillHubPackageCompatibility,
  type SkillHubPackageDetail,
  type SkillHubPackageAuroPackSummary,
  type SkillHubResolvedArtifact,
} from "../infra/skillhub-packages.js";
import { parseSkillHubPluginSpec } from "../infra/skillhub-spec.js";
import { formatErrorMessage } from "../infra/errors.js";
import type { ExtractedArchiveVerification } from "../infra/install-flow.js";
import type { TimedInstallModeOptions } from "../infra/install-mode-options.js";
import { withInstallActivity } from "../infra/install-progress.js";
import { resolveCompatibilityHostVersion } from "../version.js";
import type { RuntimeVersionEnv } from "../version.js";
import {
  SKILLHUB_GENERATED_ARCHIVE_METADATA_FILE,
  mapSkillHubArchiveReadFailure,
  verifySkillHubExtractedFiles,
  type SkillHubFileVerificationEntry,
} from "./skillhub-archive-verification.js";
import {
  buildSkillHubInstallFailure,
  SKILLHUB_INSTALL_ERROR_CODE,
  type SkillHubInstallFailure,
} from "./skillhub-error-codes.js";
import {
  normalizeSkillHubAuroPackInstallFields,
  type SkillHubPluginInstallRecordFields,
} from "./skillhub-install-records.js";
import { isDefaultOfficialSkillHubPackage } from "./skillhub-official-source.js";
import {
  formatSkillHubReleaseLabel,
  formatSkillHubSpecifier,
  logSkillHubPackageSummary,
  type PluginInstallLogger,
} from "./skillhub-presentation.js";
import { prepareSkillHubInstalledRetention } from "./skillhub-retained-install.js";
import type { InstallSafetyOverrides } from "./install-security-scan.js";
import { copyPluginInstallTransactionRequest } from "./install-transaction.js";
import type { PluginInstallArtifactCallbacks } from "./install-types.js";
import {
  installPluginFromArchive,
  PLUGIN_INSTALL_ERROR_CODE,
  type InstallPluginResult,
} from "./install.js";
import { checkMinHostVersion } from "./min-host-version.js";
import { satisfiesPluginApiRange } from "./package-compat.js";

export { SKILLHUB_INSTALL_ERROR_CODE };

type SkillHubFileEntryLike = {
  path?: unknown;
  sha256?: unknown;
};

type SkillHubArchiveVerification =
  | {
      kind: "archive-integrity";
      integrity: string;
    }
  | {
      kind: "file-list";
      files: SkillHubFileVerificationEntry[];
    };

type SkillHubArchiveVerificationResolution =
  | {
      ok: true;
      verification: SkillHubArchiveVerification | null;
    }
  | SkillHubInstallFailure;

type SkillHubArtifactResolverVersion = NonNullable<
  Exclude<SkillHubPackageArtifactResolverResponse["version"], string | null | undefined>
>;

type SkillHubInstallArtifactDecision = {
  version: string;
  compatibility?: SkillHubPackageCompatibility | null;
  verification: SkillHubArchiveVerification | null;
  auropack?: SkillHubPackageArtifactSummary | SkillHubPackageAuroPackSummary | null;
};

const SKILLHUB_ARCHIVE_LIMITS = {
  maxArchiveBytes: DEFAULT_MAX_ARCHIVE_BYTES_ZIP,
  maxEntries: DEFAULT_MAX_ENTRIES,
  maxExtractedBytes: DEFAULT_MAX_EXTRACTED_BYTES,
  maxEntryBytes: DEFAULT_MAX_ENTRY_BYTES,
};

function resolveSkillHubNpmPackArtifact(
  version: Pick<SkillHubArtifactResolverVersion, "artifact" | "auropack">,
): SkillHubPackageArtifactSummary | SkillHubPackageAuroPackSummary | null {
  if (version.artifact?.kind === "npm-pack") {
    return version.artifact;
  }
  if (version.auropack?.available === true) {
    return version.auropack;
  }
  return null;
}

type SkillHubResolvedArtifactWire = {
  artifactKind?: string | null;
  kind?: string | null;
  artifactSha256?: string | null;
  sha256?: string | null;
  npmIntegrity?: string | null;
  npmShasum?: string | null;
  size?: number | null;
  downloadUrl?: string | null;
};

function resolveTopLevelNpmPackArtifact(
  artifact: SkillHubResolvedArtifact | null | undefined,
): SkillHubPackageArtifactSummary | null {
  const wire = artifact as SkillHubResolvedArtifactWire | null | undefined;
  const artifactKind = wire?.artifactKind ?? wire?.kind;
  if (artifactKind !== "npm-pack") {
    return null;
  }
  if (typeof wire?.npmIntegrity !== "string") {
    return null;
  }
  return {
    kind: "npm-pack",
    format: "tgz",
    sha256: wire.artifactSha256 ?? wire.sha256 ?? null,
    npmIntegrity: wire.npmIntegrity,
    npmShasum: wire.npmShasum ?? null,
    size: wire.size ?? null,
    downloadUrl: wire.downloadUrl ?? null,
  };
}

function resolveTopLevelLegacyArchiveVerification(
  artifact: SkillHubResolvedArtifact | null | undefined,
): SkillHubArchiveVerification | null {
  const wire = artifact as SkillHubResolvedArtifactWire | null | undefined;
  const artifactKind = wire?.artifactKind ?? wire?.kind;
  const artifactSha256 = wire?.artifactSha256 ?? wire?.sha256;
  if (artifactKind !== "legacy-zip" || typeof artifactSha256 !== "string") {
    return null;
  }
  const integrity = normalizeSkillHubSha256Integrity(artifactSha256);
  return integrity ? { kind: "archive-integrity", integrity } : null;
}

function mapSkillHubRequestError(
  error: unknown,
  context: { stage: "package" | "version"; name: string; version?: string },
): SkillHubInstallFailure {
  if (error instanceof SkillHubRequestError && error.status === 404) {
    if (context.stage === "package") {
      return buildSkillHubInstallFailure(
        "Package not found on SkillHub.",
        SKILLHUB_INSTALL_ERROR_CODE.PACKAGE_NOT_FOUND,
      );
    }
    return buildSkillHubInstallFailure(
      `Version not found on SkillHub: ${context.name}@${context.version ?? "unknown"}.`,
      SKILLHUB_INSTALL_ERROR_CODE.VERSION_NOT_FOUND,
    );
  }
  return buildSkillHubInstallFailure(formatErrorMessage(error));
}

function isSkillHubArtifactDownloadPolicyBlock(error: unknown): boolean {
  if (!(error instanceof SkillHubRequestError)) {
    return false;
  }
  const body = normalizeLowercaseStringOrEmpty(error.responseBody);
  return (
    body.includes("blocked from download") ||
    body.includes("download disabled") ||
    body.includes("disabled download") ||
    body.includes("cannot be downloaded") ||
    body.includes("malicious") ||
    body.includes("quarantine") ||
    body.includes("revoked")
  );
}

function validateSkillHubRelativePath(value: unknown): { path: string } | { error: string } {
  if (typeof value !== "string") {
    return { error: `non-string value of type ${typeof value}` };
  }
  if (value.length === 0) {
    return { error: "empty string" };
  }
  if (value.trim() !== value) {
    return { error: `path "${value}" has leading or trailing whitespace` };
  }
  if (value.includes("\\")) {
    return { error: `path "${value}" contains backslashes` };
  }
  if (value.startsWith("/")) {
    return { error: `path "${value}" is absolute` };
  }
  const segments = value.split("/");
  if (segments.some((segment) => segment.length === 0)) {
    return { error: `path "${value}" contains an empty segment` };
  }
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return { error: `path "${value}" contains dot segments` };
  }
  return { path: value };
}

function describeInvalidSkillHubSha256(value: unknown): string {
  if (typeof value !== "string") {
    return `non-string value of type ${typeof value}`;
  }
  if (value.length === 0) {
    return "empty string";
  }
  if (value.trim().length === 0) {
    return "whitespace-only string";
  }
  return `value "${value}" is not a 64-character hexadecimal SHA-256 digest`;
}

function resolveSkillHubArchiveVerification(
  metadata: Pick<SkillHubArtifactResolverVersion, "sha256hash" | "files">,
  packageName: string,
  version: string,
): SkillHubArchiveVerificationResolution {
  const sha256hashValue = metadata.sha256hash;
  const sha256hash = normalizeOptionalString(sha256hashValue);
  const integrity = sha256hash ? normalizeSkillHubSha256Integrity(sha256hash) : null;
  if (integrity) {
    return {
      ok: true,
      verification: {
        kind: "archive-integrity",
        integrity,
      },
    };
  }
  if (sha256hashValue !== undefined && sha256hashValue !== null) {
    const detail =
      typeof sha256hashValue === "string" && sha256hashValue.trim().length === 0
        ? "empty string"
        : typeof sha256hashValue === "string"
          ? `unrecognized value "${sha256hashValue.trim()}"`
          : `non-string value of type ${typeof sha256hashValue}`;
    return buildSkillHubInstallFailure(
      `SkillHub version metadata for "${packageName}@${version}" has an invalid sha256hash (${detail}).`,
      SKILLHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
    );
  }
  const files = metadata.files;
  if (!Array.isArray(files) || files.length === 0) {
    return {
      ok: true,
      verification: null,
    };
  }
  const normalizedFiles: SkillHubFileVerificationEntry[] = [];
  const seenPaths = new Set<string>();
  for (const [index, file] of files.entries()) {
    if (!file || typeof file !== "object") {
      return buildSkillHubInstallFailure(
        `SkillHub version metadata for "${packageName}@${version}" has an invalid files[${index}] entry (expected an object, got ${file === null ? "null" : typeof file}).`,
        SKILLHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    const fileRecord = file as SkillHubFileEntryLike;
    const validatedPath = validateSkillHubRelativePath(fileRecord.path);
    const sha256Value = normalizeOptionalString(fileRecord.sha256);
    const sha256 = sha256Value ? normalizeSkillHubSha256Hex(sha256Value) : null;
    if ("error" in validatedPath) {
      return buildSkillHubInstallFailure(
        `SkillHub version metadata for "${packageName}@${version}" has an invalid files[${index}].path (${validatedPath.error}).`,
        SKILLHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    const filePath = validatedPath.path;
    if (filePath === SKILLHUB_GENERATED_ARCHIVE_METADATA_FILE) {
      return buildSkillHubInstallFailure(
        `SkillHub version metadata for "${packageName}@${version}" must not include generated file "${filePath}" in files[].`,
        SKILLHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    if (!sha256) {
      return buildSkillHubInstallFailure(
        `SkillHub version metadata for "${packageName}@${version}" has an invalid files[${index}].sha256 (${describeInvalidSkillHubSha256(fileRecord.sha256)}).`,
        SKILLHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    if (seenPaths.has(filePath)) {
      return buildSkillHubInstallFailure(
        `SkillHub version metadata for "${packageName}@${version}" has duplicate files[] path "${filePath}".`,
        SKILLHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    seenPaths.add(filePath);
    normalizedFiles.push({ path: filePath, sha256 });
  }
  return {
    ok: true,
    verification: {
      kind: "file-list",
      files: normalizedFiles,
    },
  };
}

async function resolveCompatiblePackageVersion(params: {
  detail: SkillHubPackageDetail;
  requestedVersion?: string;
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
}): Promise<({ ok: true } & SkillHubInstallArtifactDecision) | SkillHubInstallFailure> {
  const requestedVersion = params.requestedVersion
    ? (params.detail.package?.tags?.[params.requestedVersion] ?? params.requestedVersion)
    : resolveLatestVersionFromPackage(params.detail);
  if (!requestedVersion) {
    return buildSkillHubInstallFailure(
      `SkillHub package "${params.detail.package?.name ?? "unknown"}" has no installable version.`,
      SKILLHUB_INSTALL_ERROR_CODE.NO_INSTALLABLE_VERSION,
    );
  }
  let artifactResponse: SkillHubPackageArtifactResolverResponse;
  try {
    artifactResponse = await fetchSkillHubPackageArtifact({
      name: params.detail.package?.name ?? "",
      version: requestedVersion,
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs,
    });
  } catch (error) {
    if (
      error instanceof SkillHubRequestError &&
      error.status === 404 &&
      error.requestPath.endsWith("/artifact")
    ) {
      try {
        const versionDetail = await fetchSkillHubPackageVersion({
          name: params.detail.package?.name ?? "",
          version: requestedVersion,
          baseUrl: params.baseUrl,
          token: params.token,
          timeoutMs: params.timeoutMs,
        });
        artifactResponse = { version: versionDetail.version };
      } catch (versionError) {
        return mapSkillHubRequestError(versionError, {
          stage: "version",
          name: params.detail.package?.name ?? "unknown",
          version: requestedVersion,
        });
      }
    } else {
      return mapSkillHubRequestError(error, {
        stage: "version",
        name: params.detail.package?.name ?? "unknown",
        version: requestedVersion,
      });
    }
  }
  let artifactVersion: SkillHubArtifactResolverVersion;
  if (
    artifactResponse.version &&
    typeof artifactResponse.version === "object" &&
    !Array.isArray(artifactResponse.version)
  ) {
    artifactVersion = artifactResponse.version;
  } else if (
    typeof artifactResponse.version === "string" &&
    artifactResponse.version.trim().length > 0
  ) {
    artifactVersion = { version: artifactResponse.version.trim() };
  } else {
    artifactVersion = { version: requestedVersion };
  }
  const resolvedVersion = normalizeOptionalString(artifactVersion.version) ?? requestedVersion;
  const latestVersion = resolveLatestVersionFromPackage(params.detail);
  const packageCompatibilityFallback =
    resolvedVersion === latestVersion ? (params.detail.package?.compatibility ?? null) : null;
  let versionEndpointCompatibility: SkillHubPackageCompatibility | null = null;
  if (!artifactVersion.compatibility && resolvedVersion !== latestVersion) {
    try {
      const selectedVersion = await fetchSkillHubPackageVersion({
        name: params.detail.package?.name ?? "",
        version: resolvedVersion,
        baseUrl: params.baseUrl,
        token: params.token,
        timeoutMs: params.timeoutMs,
      });
      versionEndpointCompatibility = selectedVersion.version?.compatibility ?? null;
    } catch (error) {
      return mapSkillHubRequestError(error, {
        stage: "version",
        name: params.detail.package?.name ?? "unknown",
        version: resolvedVersion,
      });
    }
  }
  const compatibility =
    artifactVersion.compatibility ?? versionEndpointCompatibility ?? packageCompatibilityFallback;
  if (params.detail.package?.family === "skill") {
    return {
      ok: true,
      version: resolvedVersion,
      compatibility,
      verification: null,
      auropack:
        artifactVersion.auropack ?? resolveTopLevelNpmPackArtifact(artifactResponse.artifact),
    };
  }
  const auropack =
    resolveSkillHubNpmPackArtifact(artifactVersion) ??
    resolveTopLevelNpmPackArtifact(artifactResponse.artifact);
  const verificationState = resolveSkillHubArchiveVerification(
    artifactVersion,
    params.detail.package?.name ?? "unknown",
    resolvedVersion,
  );
  if (!verificationState.ok && !normalizeSkillHubAuroPackInstallFields(auropack).auropackSha256) {
    return verificationState;
  }
  return {
    ok: true,
    version: resolvedVersion,
    compatibility,
    verification: verificationState.ok
      ? (verificationState.verification ??
        resolveTopLevelLegacyArchiveVerification(artifactResponse.artifact))
      : null,
    auropack,
  };
}

export async function installPluginFromSkillHub(
  params: InstallSafetyOverrides &
    TimedInstallModeOptions<PluginInstallLogger> &
    PluginInstallArtifactCallbacks & {
      spec: string;
      baseUrl?: string;
      token?: string;
      extensionsDir?: string;
      expectedPluginId?: string;
      expectedIntegrity?: string;
      env?: RuntimeVersionEnv;
      confirmOnUpdate?: boolean;
      confirmInstall?: (warning?: string) => boolean | Promise<boolean>;
      requireSkillHubTrust?: boolean;
      retainInstalled?: { record: PluginInstallRecord; installPath: string };
    },
): Promise<
  | ({
      ok: true;
    } & Extract<InstallPluginResult, { ok: true }> & {
        skillhub: SkillHubPluginInstallRecordFields;
        packageName: string;
        unchanged?: true;
        warning?: string;
      })
  | SkillHubInstallFailure
  | Extract<InstallPluginResult, { ok: false }>
> {
  const parsed = parseSkillHubPluginSpec(params.spec);
  if (!parsed?.name) {
    return buildSkillHubInstallFailure(
      `invalid SkillHub plugin spec: ${params.spec}`,
      SKILLHUB_INSTALL_ERROR_CODE.INVALID_SPEC,
    );
  }
  const expectedIntegrity =
    params.expectedIntegrity === undefined
      ? undefined
      : normalizeSkillHubSha256Integrity(params.expectedIntegrity);
  if (params.expectedIntegrity !== undefined && !expectedIntegrity) {
    return buildSkillHubInstallFailure(
      `invalid expected SkillHub archive integrity: ${sanitizeTerminalText(params.expectedIntegrity)}`,
      SKILLHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
    );
  }

  params.logger?.info?.(`Resolving ${formatSkillHubSpecifier(parsed)}…`);
  const resolved = await withInstallActivity(params.logger, "resolve", async () => {
    let detail: SkillHubPackageDetail;
    try {
      detail = await fetchSkillHubPackageDetail({
        name: parsed.name,
        baseUrl: params.baseUrl,
        token: params.token,
        timeoutMs: params.timeoutMs,
      });
    } catch (error) {
      return mapSkillHubRequestError(error, {
        stage: "package",
        name: parsed.name,
      });
    }
    const versionState = await resolveCompatiblePackageVersion({
      detail,
      requestedVersion: parsed.version,
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs,
    });
    if (!versionState.ok) {
      return versionState;
    }
    const runtimeVersion = resolveCompatibilityHostVersion(params.env);
    const compatibility = versionState.compatibility;
    const pkg = detail.package;
    if (!pkg) {
      return buildSkillHubInstallFailure(
        "Package not found on SkillHub.",
        SKILLHUB_INSTALL_ERROR_CODE.PACKAGE_NOT_FOUND,
      );
    }
    if (pkg.family === "skill") {
      const installRef = pkg.ownerHandle ? `@${pkg.ownerHandle}/${pkg.name}` : pkg.name;
      return buildSkillHubInstallFailure(
        `"${pkg.name}" is a skill. Use "aurotrone skills install ${installRef}" instead.`,
        SKILLHUB_INSTALL_ERROR_CODE.SKILL_PACKAGE,
      );
    }
    if (pkg.family !== "code-plugin" && pkg.family !== "bundle-plugin") {
      return buildSkillHubInstallFailure(
        `Unsupported SkillHub package family: ${pkg.family}`,
        SKILLHUB_INSTALL_ERROR_CODE.UNSUPPORTED_FAMILY,
      );
    }
    if (pkg.channel === "private") {
      return buildSkillHubInstallFailure(
        `"${pkg.name}" is private on SkillHub and cannot be installed anonymously.`,
        SKILLHUB_INSTALL_ERROR_CODE.PRIVATE_PACKAGE,
      );
    }

    if (
      compatibility?.pluginApiRange &&
      !satisfiesPluginApiRange(runtimeVersion, compatibility.pluginApiRange)
    ) {
      return buildSkillHubInstallFailure(
        `Plugin "${pkg.name}" requires plugin API ${compatibility.pluginApiRange}, but this Aurotrone runtime exposes ${runtimeVersion}. Upgrade Aurotrone or choose an explicit compatible plugin version.`,
        SKILLHUB_INSTALL_ERROR_CODE.INCOMPATIBLE_PLUGIN_API,
      );
    }

    const minGatewayVersion = compatibility?.minGatewayVersion;
    if (minGatewayVersion) {
      const minGatewayVersionCheck = checkMinHostVersion({
        currentVersion: runtimeVersion,
        minHostVersion: minGatewayVersion,
        allowLegacyBareSemver: true,
      });
      if (!minGatewayVersionCheck.ok) {
        if (minGatewayVersionCheck.kind === "invalid") {
          return buildSkillHubInstallFailure(
            `SkillHub package "${pkg.name}" declares invalid minGatewayVersion metadata "${sanitizeTerminalText(minGatewayVersion)}"; report the package metadata to its publisher.`,
            SKILLHUB_INSTALL_ERROR_CODE.INVALID_GATEWAY_VERSION,
          );
        }
        if (minGatewayVersionCheck.kind === "unknown_host_version") {
          return buildSkillHubInstallFailure(
            `Plugin "${pkg.name}" requires Aurotrone >=${minGatewayVersionCheck.requirement.minimumLabel}, but this host version could not be determined. Re-run from a released build or set AUROTRONE_VERSION and retry.`,
            SKILLHUB_INSTALL_ERROR_CODE.UNKNOWN_GATEWAY_VERSION,
          );
        }
        return buildSkillHubInstallFailure(
          `Plugin "${pkg.name}" requires Aurotrone >=${minGatewayVersionCheck.requirement.minimumLabel}, but this host is ${minGatewayVersionCheck.currentVersion}. Upgrade Aurotrone or choose an explicit compatible plugin version.`,
          SKILLHUB_INSTALL_ERROR_CODE.INCOMPATIBLE_GATEWAY,
        );
      }
    }
    const skillhubFamily = pkg.family;
    const expectedPluginIdInput = params.expectedPluginId;
    const packageRuntimeId = normalizeOptionalString(detail.package?.runtimeId);
    const capabilitiesRuntimeId = normalizeOptionalString(detail.package?.capabilities?.runtimeId);
    if (packageRuntimeId && capabilitiesRuntimeId && packageRuntimeId !== capabilitiesRuntimeId) {
      const failure: Extract<InstallPluginResult, { ok: false }> = {
        ok: false,
        error: `SkillHub package runtime id mismatch: package advertises "${sanitizeTerminalText(packageRuntimeId)}" but capabilities advertise "${sanitizeTerminalText(capabilitiesRuntimeId)}".`,
        code: PLUGIN_INSTALL_ERROR_CODE.PLUGIN_ID_MISMATCH,
      };
      return failure;
    }

    const advertisedRuntimeId = packageRuntimeId ?? capabilitiesRuntimeId;
    const expectedPluginId = normalizeOptionalString(expectedPluginIdInput);
    if (expectedPluginId && advertisedRuntimeId && expectedPluginId !== advertisedRuntimeId) {
      const failure: Extract<InstallPluginResult, { ok: false }> = {
        ok: false,
        error: `SkillHub package runtime id mismatch: expected "${sanitizeTerminalText(expectedPluginId)}", got "${sanitizeTerminalText(advertisedRuntimeId)}".`,
        code: PLUGIN_INSTALL_ERROR_CODE.PLUGIN_ID_MISMATCH,
      };
      return failure;
    }
    const resolvedExpectedPluginId = expectedPluginId ?? advertisedRuntimeId;
    return {
      ok: true as const,
      detail,
      versionState,
      expectedPluginId: resolvedExpectedPluginId,
      skillhubFamily,
    };
  });
  if (!resolved.ok) {
    return resolved;
  }
  const { detail, versionState, expectedPluginId, skillhubFamily } = resolved;
  const expectedAuroPackSha256 = normalizeSkillHubAuroPackInstallFields(
    versionState.auropack,
  ).auropackSha256;
  const canonicalPackageName = detail.package?.name ?? parsed.name;
  const officialSkillHubPackage = detail.package
    ? isDefaultOfficialSkillHubPackage({ baseUrl: params.baseUrl, pkg: detail.package })
    : false;
  logSkillHubPackageSummary({
    detail,
    version: versionState.version,
    compatibility: versionState.compatibility,
    baseUrl: params.baseUrl,
    logger: params.logger,
  });
  const trustResult =
    officialSkillHubPackage && !params.requireSkillHubTrust
      ? null
      : await checkSkillHubPackageTrust({
          subject: { kind: "plugin", packageName: canonicalPackageName },
          version: versionState.version,
          baseUrl: params.baseUrl,
          token: params.token,
          timeoutMs: params.timeoutMs,
          logger: params.logger,
          mode: params.mode,
        });
  if (trustResult && !trustResult.ok) {
    return trustResult;
  }
  if (
    (params.mode !== "update" || params.confirmOnUpdate) &&
    params.confirmInstall &&
    !(await params.confirmInstall(trustResult?.warning))
  ) {
    return buildSkillHubInstallFailure("Install cancelled.");
  }
  if (!versionState.verification && !expectedAuroPackSha256) {
    return buildSkillHubInstallFailure(
      `SkillHub package "${canonicalPackageName}@${versionState.version}" does not expose a downloadable plugin artifact yet. Use "npm:${canonicalPackageName}@${versionState.version}" for launch installs while SkillHub artifact routing is being rolled out.`,
      SKILLHUB_INSTALL_ERROR_CODE.ARTIFACT_UNAVAILABLE,
    );
  }
  const releaseLabel = formatSkillHubReleaseLabel(canonicalPackageName, versionState.version);

  let archive;
  params.logger?.info?.(
    `Downloading ${detail.package?.family === "bundle-plugin" ? "bundle" : "plugin"} ${releaseLabel} from SkillHub…`,
  );
  try {
    archive = await withInstallActivity(params.logger, "download", () =>
      downloadSkillHubPackageArchive({
        name: canonicalPackageName,
        version: versionState.version,
        artifact: expectedAuroPackSha256 ? "auropack" : "archive",
        baseUrl: params.baseUrl,
        token: params.token,
        timeoutMs: params.timeoutMs,
      }),
    );
  } catch (error) {
    if (isSkillHubArtifactDownloadPolicyBlock(error)) {
      return buildSkillHubInstallFailure(
        `SkillHub blocked artifact download for "${canonicalPackageName}@${versionState.version}"; install was not started. ${formatErrorMessage(error)}`,
        SKILLHUB_INSTALL_ERROR_CODE.SKILLHUB_DOWNLOAD_BLOCKED,
        undefined,
        versionState.version,
      );
    }
    const downloadErrorMessage = formatErrorMessage(error);
    return buildSkillHubInstallFailure(
      expectedAuroPackSha256 && error instanceof SkillHubRequestError
        ? `SkillHub artifact download for "${canonicalPackageName}@${versionState.version}" is not available yet (${downloadErrorMessage}). Use "npm:${canonicalPackageName}@${versionState.version}" for launch installs while SkillHub artifact routing is being rolled out.`
        : downloadErrorMessage,
      expectedAuroPackSha256 &&
        error instanceof SkillHubRequestError &&
        error.status === 404 &&
        error.requestPath.endsWith("/artifact/download")
        ? SKILLHUB_INSTALL_ERROR_CODE.ARTIFACT_DOWNLOAD_UNAVAILABLE
        : error instanceof SkillHubRequestError
          ? SKILLHUB_INSTALL_ERROR_CODE.ARTIFACT_UNAVAILABLE
          : undefined,
    );
  }
  try {
    let verification: ExtractedArchiveVerification<SkillHubInstallFailure> | undefined;
    if (expectedIntegrity && archive.integrity !== expectedIntegrity) {
      return buildSkillHubInstallFailure(
        `SkillHub archive integrity mismatch for "${releaseLabel}": expected ${expectedIntegrity}, got ${archive.integrity}.`,
        SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
      );
    }
    if (expectedAuroPackSha256) {
      const expectedAuroPackIntegrity = normalizeSkillHubSha256Integrity(expectedAuroPackSha256);
      const expectedNpmIntegrity = normalizeOptionalString(versionState.auropack?.npmIntegrity);
      if (
        archive.artifact !== "auropack" ||
        archive.auropackHeaderSha256 !== expectedAuroPackSha256 ||
        archive.sha256Hex !== expectedAuroPackSha256 ||
        archive.integrity !== expectedAuroPackIntegrity
      ) {
        return buildSkillHubInstallFailure(
          `SkillHub AuroPack integrity mismatch for "${releaseLabel}": expected ${expectedAuroPackSha256}, got ${archive.sha256Hex}.`,
          SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
      if (expectedNpmIntegrity && archive.npmIntegrity !== expectedNpmIntegrity) {
        return buildSkillHubInstallFailure(
          `SkillHub AuroPack npm integrity mismatch for "${releaseLabel}": expected ${expectedNpmIntegrity}, got ${archive.npmIntegrity ?? "unknown"}.`,
          SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
      const expectedNpmShasum = normalizeOptionalString(versionState.auropack?.npmShasum);
      if (expectedNpmShasum && archive.npmShasum !== expectedNpmShasum) {
        return buildSkillHubInstallFailure(
          `SkillHub AuroPack npm shasum mismatch for "${releaseLabel}": expected ${expectedNpmShasum}, got ${archive.npmShasum ?? "unknown"}.`,
          SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
    } else if (versionState.verification?.kind === "archive-integrity") {
      if (archive.integrity !== versionState.verification.integrity) {
        return buildSkillHubInstallFailure(
          `SkillHub archive integrity mismatch for "${releaseLabel}": expected ${versionState.verification.integrity}, got ${archive.integrity}.`,
          SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
    } else if (versionState.verification) {
      const files = versionState.verification.files;
      const archiveEntries = new Map<string, ArchiveEntryKind>();
      verification = {
        limits: SKILLHUB_ARCHIVE_LIMITS,
        entryFilter: (entry) => {
          if (entry.kind !== "directory") {
            archiveEntries.set(entry.path, entry.kind);
          }
          return "extract";
        },
        onExtractionError: mapSkillHubArchiveReadFailure,
        verify: async (extractDir) => {
          const result = await verifySkillHubExtractedFiles({
            extractDir,
            archiveEntries,
            packageName: canonicalPackageName,
            packageVersion: versionState.version,
            files,
          });
          if (!result.ok) {
            return result;
          }
          const validatedPaths = files
            .map((file) => file.path)
            .toSorted()
            .join(", ");
          const validatedGeneratedPaths =
            result.validatedGeneratedPaths.length > 0
              ? ` Validated generated metadata files present in archive: ${result.validatedGeneratedPaths.join(", ")} (JSON parse plus slug/version match only).`
              : "";
          params.logger?.warn?.(
            `SkillHub package "${releaseLabel}" is missing sha256hash; falling back to files[] verification. Validated files: ${validatedPaths}.${validatedGeneratedPaths}`,
          );
          return null;
        },
      };
    }
    const skillhubRegistry = resolveSkillHubBaseUrl(params.baseUrl);
    const retention = await prepareSkillHubInstalledRetention({
      install: { ...params, expectedPluginId },
      officialSkillHubPackage,
      skillhubAuthority: isDefaultSkillHubBaseUrl(params.baseUrl) ? "aurotrone" : "third-party",
      canonicalPackageName,
      version: versionState.version,
      artifactKind: expectedAuroPackSha256 ? "npm-pack" : "legacy-zip",
      hasAttestedDigest: Boolean(
        expectedAuroPackSha256 || versionState.verification?.kind === "archive-integrity",
      ),
      integrity: archive.integrity,
    });
    const sourceRecord = {
      source: "skillhub" as const,
      spec: params.spec,
      skillhubUrl: skillhubRegistry,
      skillhubPackage: canonicalPackageName,
      skillhubChannel: detail.package!.channel,
      integrity: archive.integrity,
    };
    const installResult =
      retention.retainedResult ??
      (await installPluginFromArchive<SkillHubInstallFailure>(
        copyPluginInstallTransactionRequest(params, {
          archivePath: archive.archivePath,
          repairDependencies: retention.repairDependencies,
          verification,
          onInstallPolicyWarning: params.onInstallPolicyWarning,
          trustedSourceLinkedOfficialInstall: officialSkillHubPackage,
          config: params.config,
          logger: params.logger,
          mode: params.mode,
          extensionsDir: params.extensionsDir,
          timeoutMs: params.timeoutMs,
          workTimeoutMs: params.workTimeoutMs,
          dryRun: params.dryRun,
          expectedPluginId,
          beforePersistentApply: params.beforePersistentApply,
          onPluginArtifactInspect: params.onPluginArtifactInspect,
          onPluginArtifactAccept:
            params.onPluginArtifactAccept &&
            ((artifact) => params.onPluginArtifactAccept!({ ...artifact, sourceRecord })),
          onBeforePluginArtifactCommit:
            params.onBeforePluginArtifactCommit &&
            ((artifact) => params.onBeforePluginArtifactCommit!({ ...artifact, sourceRecord })),
          installPolicyRequest: retention.installPolicyRequest,
        }),
      ));
    if (!installResult.ok) {
      return installResult;
    }

    const pkg = detail.package!;
    const auropackFields = normalizeSkillHubAuroPackInstallFields(versionState.auropack);
    const observedAuroPackArtifactFields =
      archive.artifact === "auropack"
        ? ({
            artifactKind: "npm-pack",
            artifactFormat: "tgz",
            ...(archive.npmIntegrity ? { npmIntegrity: archive.npmIntegrity } : {}),
            ...(archive.npmShasum ? { npmShasum: archive.npmShasum } : {}),
            ...(archive.npmTarballName ? { npmTarballName: archive.npmTarballName } : {}),
          } satisfies Partial<SkillHubPluginInstallRecordFields>)
        : ({
            artifactKind: "legacy-zip",
            artifactFormat: "zip",
          } satisfies Partial<SkillHubPluginInstallRecordFields>);
    const expectedTarballName = normalizeOptionalString(versionState.auropack?.npmTarballName);
    return {
      ...installResult,
      ...(retention.retainedResult ? { unchanged: true as const } : {}),
      ...(trustResult?.warning ? { warning: trustResult.warning } : {}),
      packageName: canonicalPackageName,
      skillhub: {
        source: "skillhub",
        skillhubUrl: skillhubRegistry,
        skillhubPackage: canonicalPackageName,
        skillhubFamily,
        skillhubChannel: pkg.channel,
        version: installResult.version ?? versionState.version,
        integrity: archive.integrity,
        resolvedAt: new Date().toISOString(),
        ...auropackFields,
        ...observedAuroPackArtifactFields,
        ...(trustResult ? trustResult.trustInstallRecordFields : {}),
        ...(expectedTarballName && !archive.npmTarballName
          ? { npmTarballName: expectedTarballName }
          : {}),
      },
    };
  } finally {
    await archive.cleanup().catch((error: unknown) => {
      params.logger?.warn?.(
        `Failed to remove temporary SkillHub archive: ${formatErrorMessage(error)}`,
      );
    });
  }
}

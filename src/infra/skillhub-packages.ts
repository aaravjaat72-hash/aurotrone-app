import { isRecord as isJsonObject } from "@aurotrone/normalization-core/record-coerce";
import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import type { ExternalPluginCompatibility } from "../../packages/plugin-package-contract/src/index.js";
import {
  SkillHubRequestError,
  fetchSkillHubJson,
  readSkillHubStringField,
  readRequiredSkillHubBooleanField,
  readRequiredSkillHubStringArrayField,
  readRequiredSkillHubStringField,
  type SkillHubFetchOptions,
} from "./skillhub-client.js";
import { reportSkillHubInstallTelemetry } from "./skillhub-telemetry.js";

export type SkillHubPackageFamily = "skill" | "code-plugin" | "bundle-plugin" | "template";
export type SkillHubPackageChannel = "official" | "community" | "private";
export type SkillHubPackageCompatibility = ExternalPluginCompatibility;
type SkillHubPackageHostTarget = {
  os?: string | null;
  arch?: string | null;
  libc?: string | null;
  key?: string | null;
};
type SkillHubPackageEnvironmentSummary = {
  requiresLocalDesktop?: boolean;
  requiresBrowser?: boolean;
  requiresAudioDevice?: boolean;
  requiresNetwork?: boolean;
  requiresExternalServices?: string[];
  requiresOsPermissions?: string[];
  supportsRemoteHost?: boolean;
  knownUnsupported?: string[];
};
export type SkillHubPackageArtifactSummary = {
  kind?: string | null;
  sha256?: string | null;
  size?: number | null;
  format?: string | null;
  npmIntegrity?: string | null;
  npmShasum?: string | null;
  npmTarballName?: string | null;
  npmUnpackedSize?: number | null;
  npmFileCount?: number | null;
  downloadUrl?: string | null;
  tarballUrl?: string | null;
  legacyDownloadUrl?: string | null;
};
type SkillHubArtifactScanState =
  | "pending"
  | "clean"
  | "suspicious"
  | "malicious"
  | "not-run"
  | (string & {});
type SkillHubArtifactModerationState = "approved" | "quarantined" | "revoked" | (string & {});
export type SkillHubPackageSecurityTrust = {
  scanStatus?: SkillHubArtifactScanState | null;
  moderationState?: SkillHubArtifactModerationState | null;
  blockedFromDownload: boolean;
  reasons: string[];
  pending: boolean;
  stale: boolean;
};
export type SkillHubResolvedArtifact =
  | {
      kind: "npm-pack";
      sha256?: string | null;
      size?: number | null;
      format?: "tgz" | (string & {});
      downloadUrl?: string | null;
      npmIntegrity: string;
      npmShasum?: string | null;
    }
  | {
      source: "skillhub";
      artifactKind: "legacy-zip";
      packageName: string;
      version: string;
      downloadUrl?: string | null;
      artifactSha256?: string | null;
      scanState?: SkillHubArtifactScanState | null;
      moderationState?: SkillHubArtifactModerationState | null;
    }
  | {
      source: "skillhub";
      artifactKind: "npm-pack";
      packageName: string;
      version: string;
      downloadUrl?: string | null;
      npmIntegrity: string;
      npmShasum?: string | null;
      artifactSha256?: string | null;
      scanState?: SkillHubArtifactScanState | null;
      moderationState?: SkillHubArtifactModerationState | null;
    };
export type SkillHubPackageArtifactResolverResponse = {
  package?: {
    name?: string | null;
    displayName?: string | null;
    family?: SkillHubPackageFamily | (string & {}) | null;
  } | null;
  version?:
    | ({
        version?: string | null;
        createdAt?: number | null;
        changelog?: string | null;
        distTags?: string[];
        files?: unknown[];
        sha256hash?: string | null;
        compatibility?: SkillHubPackageCompatibility | null;
        artifact?: SkillHubPackageArtifactSummary | null;
        auropack?: SkillHubPackageAuroPackSummary | null;
      } & Record<string, unknown>)
    | string
    | null;
  artifact?: SkillHubResolvedArtifact | null;
};
export type SkillHubPackageSecurityResponse = {
  package?: {
    name?: string | null;
    displayName?: string | null;
    family?: SkillHubPackageFamily | (string & {}) | null;
  } | null;
  release?: {
    id?: string | null;
    version?: string | null;
    artifactKind?: string | null;
    artifactSha256?: string | null;
    npmIntegrity?: string | null;
    npmShasum?: string | null;
  } | null;
  overview: string;
  verdict?: string;
  securityAuditUrl: string;
  trust: SkillHubPackageSecurityTrust;
};
export type SkillHubPackageAuroPackSummary = {
  available: boolean;
  specVersion?: number | null;
  format?: string | null;
  sha256?: string | null;
  size?: number | null;
  fileCount?: number | null;
  manifestSha256?: string | null;
  npmIntegrity?: string | null;
  npmShasum?: string | null;
  npmTarballName?: string | null;
  builtAt?: number | null;
  buildVersion?: string | null;
  hostTargets?: SkillHubPackageHostTarget[];
  environment?: SkillHubPackageEnvironmentSummary | null;
  runtimeBundles?: unknown[];
};
type SkillHubTemplateManifestSummary = {
  schemaVersion: 1;
  agent: { id: string; name?: string; description?: string };
  workspace: { bootstrapFiles: string[]; fileCount: number };
  packages: { skillCount: number; pluginCount: number };
  profiles?: { count: number; hasAurotrone: boolean };
  extensions?: { count: number };
  mcpServerCount: number;
  cronJobCount: number;
};
export type SkillHubPackageListItem = {
  name: string;
  displayName: string;
  family: SkillHubPackageFamily;
  runtimeId?: string | null;
  channel: SkillHubPackageChannel;
  isOfficial: boolean;
  summary?: string | null;
  icon?: string | null;
  ownerHandle?: string | null;
  ownerOfficial?: boolean;
  categories?: string[] | null;
  createdAt: number;
  updatedAt: number;
  latestVersion?: string | null;
  featuredAt?: number;
  capabilityTags?: string[];
  executesCode?: boolean;
  verificationTier?: string | null;
  stats?: {
    downloads?: number;
    installs?: number;
    stars?: number;
    versions?: number;
  } | null;
  auropackAvailable?: boolean;
  hostTargetKeys?: string[];
  environmentFlags?: string[];
  artifact?: SkillHubPackageArtifactSummary | null;
  auropack?: SkillHubPackageAuroPackSummary;
};
export type SkillHubPackageListResponse = {
  items: SkillHubPackageListItem[];
  nextCursor: string | null;
};
export type SkillHubPackageDetail = {
  package:
    | (SkillHubPackageListItem & {
        tags?: Record<string, string>;
        compatibility?: SkillHubPackageCompatibility | null;
        capabilities?: {
          executesCode?: boolean;
          runtimeId?: string;
          capabilityTags?: string[];
          bundleFormat?: string;
          hostTargets?: string[];
          pluginKind?: string;
          channels?: string[];
          providers?: string[];
          hooks?: string[];
          bundledSkills?: string[];
        } | null;
        verification?: {
          tier?: string;
          scope?: string;
          summary?: string;
          sourceRepo?: string;
          sourceCommit?: string;
          hasProvenance?: boolean;
          scanStatus?: string;
        } | null;
        scanStatus?: string | null;
        templateManifestSummary?: SkillHubTemplateManifestSummary | null;
      })
    | null;
  owner?: {
    handle?: string | null;
    displayName?: string | null;
    image?: string | null;
    official?: boolean;
  } | null;
};

export type SkillHubPackageVersion = {
  package: {
    name: string;
    displayName: string;
    family: SkillHubPackageFamily;
  } | null;
  version: {
    version: string;
    createdAt: number;
    changelog: string;
    icon?: string | null;
    distTags?: string[];
    files?: Array<{
      path: string;
      size?: number;
      sha256: string;
      contentType?: string;
    }>;
    sha256hash?: string | null;
    compatibility?: SkillHubPackageCompatibility | null;
    capabilities?: NonNullable<SkillHubPackageDetail["package"]>["capabilities"];
    verification?: NonNullable<SkillHubPackageDetail["package"]>["verification"];
    artifact?: SkillHubPackageArtifactSummary | null;
    auropack?: SkillHubPackageAuroPackSummary;
    templateManifestSummary?: SkillHubTemplateManifestSummary | null;
  } | null;
};

export type SkillHubPackageSearchResult = {
  score: number;
  package: SkillHubPackageListItem;
};

function parseOptionalSecurityPackage(value: unknown): SkillHubPackageSecurityResponse["package"] {
  if (value === undefined || value === null) {
    return value;
  }
  if (!isJsonObject(value)) {
    throw new Error(
      "Malformed SkillHub security response: expected package to be an object or null.",
    );
  }
  const result: NonNullable<SkillHubPackageSecurityResponse["package"]> = {};
  for (const field of ["name", "displayName", "family"] as const) {
    const parsed = readSkillHubStringField(value, field, "security package");
    if (parsed !== undefined) {
      result[field] = parsed;
    }
  }
  return result;
}

function parseOptionalSecurityRelease(value: unknown): SkillHubPackageSecurityResponse["release"] {
  if (value === undefined || value === null) {
    return value;
  }
  if (!isJsonObject(value)) {
    throw new Error(
      "Malformed SkillHub security response: expected release to be an object or null.",
    );
  }
  const result: NonNullable<SkillHubPackageSecurityResponse["release"]> = {};
  const releaseId = readSkillHubStringField(value, "releaseId", "security release");
  const legacyId = readSkillHubStringField(value, "id", "security release");
  const version = readSkillHubStringField(value, "version", "security release");
  const id = releaseId ?? legacyId;
  if (id !== undefined) {
    result.id = id;
  }
  if (version !== undefined) {
    result.version = version;
  }
  for (const field of ["artifactKind", "artifactSha256", "npmIntegrity", "npmShasum"] as const) {
    const parsed = readSkillHubStringField(value, field, "security release");
    if (parsed !== undefined) {
      result[field] = parsed;
    }
  }
  return result;
}

export function parseSkillHubPackageSecurityResponse(
  value: unknown,
): SkillHubPackageSecurityResponse {
  if (!isJsonObject(value)) {
    throw new Error("Malformed SkillHub security response: expected an object.");
  }
  const trust = value.trust;
  if (!isJsonObject(trust)) {
    throw new Error("Malformed SkillHub security response: expected trust to be an object.");
  }
  const parsedTrust: SkillHubPackageSecurityTrust = {
    blockedFromDownload: readRequiredSkillHubBooleanField(
      trust,
      "blockedFromDownload",
      "security trust",
    ),
    reasons: readRequiredSkillHubStringArrayField(trust, "reasons", "security trust"),
    pending: readRequiredSkillHubBooleanField(trust, "pending", "security trust"),
    stale: readRequiredSkillHubBooleanField(trust, "stale", "security trust"),
  };
  const scanStatus = readSkillHubStringField(trust, "scanStatus", "security trust");
  const moderationState = readSkillHubStringField(trust, "moderationState", "security trust");
  if (scanStatus !== undefined) {
    parsedTrust.scanStatus = scanStatus;
  }
  if (moderationState !== undefined) {
    parsedTrust.moderationState = moderationState;
  }
  const result: SkillHubPackageSecurityResponse = {
    overview: readRequiredSkillHubStringField(value, "overview", "security response"),
    securityAuditUrl: readRequiredSkillHubStringField(
      value,
      "securityAuditUrl",
      "security response",
    ),
    trust: parsedTrust,
  };
  const parsedPackage = parseOptionalSecurityPackage(value.package);
  const verdict = readSkillHubStringField(value, "verdict", "security response");
  if (verdict) {
    result.verdict = verdict;
  }
  const parsedRelease = parseOptionalSecurityRelease(value.release);
  if (parsedPackage !== undefined) {
    result.package = parsedPackage;
  }
  if (parsedRelease !== undefined) {
    result.release = parsedRelease;
  }
  return result;
}

export async function fetchSkillHubPackageDetail(
  params: SkillHubFetchOptions & {
    name: string;
  },
): Promise<SkillHubPackageDetail> {
  return await fetchSkillHubJson<SkillHubPackageDetail>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
}

export type SkillHubTemplatesOverviewOptions = SkillHubFetchOptions & {
  limit?: number;
  includeCategoryEntries?: boolean;
};

export async function fetchSkillHubTemplatesOverview(
  params: SkillHubTemplatesOverviewOptions,
): Promise<unknown> {
  try {
    return await fetchSkillHubJson<unknown>({
      ...params,
      path: "/api/v1/templates/overview",
      search: {
        limit: String(params.limit ?? 8),
        include: params.includeCategoryEntries === true ? "categoryEntries" : undefined,
      },
    });
  } catch (error) {
    if (error instanceof SkillHubRequestError && error.status === 404) {
      return { complete: false };
    }
    throw error;
  }
}

export async function listSkillHubPackages(
  params: SkillHubFetchOptions & {
    family?: SkillHubPackageFamily;
    isOfficial?: boolean;
    category?: string;
    featured?: boolean;
    limit?: number;
    cursor?: string;
  },
): Promise<SkillHubPackageListResponse> {
  const result = await fetchSkillHubJson<SkillHubPackageListResponse>({
    baseUrl: params.baseUrl,
    path: "/api/v1/packages",
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
    search: {
      family: params.family,
      isOfficial: params.isOfficial === undefined ? undefined : String(params.isOfficial),
      category: params.category,
      featured: params.featured ? "true" : undefined,
      limit: params.limit === undefined ? undefined : String(params.limit),
      cursor: params.cursor,
    },
  });
  if (
    !isJsonObject(result) ||
    !Array.isArray(result.items) ||
    !result.items.every(isJsonObject) ||
    (result.nextCursor !== null && typeof result.nextCursor !== "string")
  ) {
    throw new Error("Malformed SkillHub package list response.");
  }
  return result;
}

export async function fetchSkillHubPackageVersion(
  params: SkillHubFetchOptions & {
    name: string;
    version: string;
  },
): Promise<SkillHubPackageVersion> {
  return await fetchSkillHubJson<SkillHubPackageVersion>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}/versions/${encodeURIComponent(
      params.version,
    )}`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
}

export async function fetchSkillHubPackageArtifact(
  params: SkillHubFetchOptions & {
    name: string;
    version: string;
  },
): Promise<SkillHubPackageArtifactResolverResponse> {
  return await fetchSkillHubJson<SkillHubPackageArtifactResolverResponse>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}/versions/${encodeURIComponent(
      params.version,
    )}/artifact`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
}

export async function fetchSkillHubPackageSecurity(
  params: SkillHubFetchOptions & {
    name: string;
    version: string;
  },
): Promise<SkillHubPackageSecurityResponse> {
  const response = await fetchSkillHubJson<unknown>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}/versions/${encodeURIComponent(
      params.version,
    )}/security`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
  return parseSkillHubPackageSecurityResponse(response);
}

export async function searchSkillHubPackages(
  params: SkillHubFetchOptions & {
    query: string;
    family?: SkillHubPackageFamily;
    isOfficial?: boolean;
    category?: string;
    limit?: number;
  },
): Promise<SkillHubPackageSearchResult[]> {
  const result = await fetchSkillHubJson<{ results: SkillHubPackageSearchResult[] }>({
    baseUrl: params.baseUrl,
    path: "/api/v1/packages/search",
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
    search: {
      q: params.query.trim(),
      family: params.family,
      isOfficial: params.isOfficial === undefined ? undefined : String(params.isOfficial),
      category: params.category,
      limit: params.limit ? String(params.limit) : undefined,
    },
  });
  return result.results ?? [];
}

export async function reportSkillHubPluginInstallTelemetry(
  params: SkillHubFetchOptions & {
    packageName: string;
    version?: string | null;
  },
): Promise<void> {
  return await reportSkillHubInstallTelemetry(params, () => {
    const packageName = normalizeOptionalString(params.packageName);
    return packageName
      ? {
          event: "plugin_install",
          packageName,
          version: params.version ?? undefined,
        }
      : undefined;
  });
}

export function resolveLatestVersionFromPackage(detail: SkillHubPackageDetail): string | null {
  return detail.package?.latestVersion ?? detail.package?.tags?.latest ?? null;
}

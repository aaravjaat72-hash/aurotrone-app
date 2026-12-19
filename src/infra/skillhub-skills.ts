import type { SkillsDetailResult } from "@aurotrone/gateway-protocol";
import { isRecord, isStringArray } from "@aurotrone/normalization-core/record-coerce";
import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import type { SchemaContract } from "../../packages/gateway-protocol/src/schema-contract.js";
import type {
  SkillsSearchParams,
  SkillsSearchResult,
} from "../../packages/gateway-protocol/src/schema/skills-search.js";
import {
  SkillHubRequestError,
  createSkillHubError,
  decodeSkillHubResponseBody,
  fetchSkillHubJson,
  parseSkillHubJsonBody,
  readSkillHubBytes,
  readSkillHubBooleanField,
  readSkillHubStringField,
  readRequiredSkillHubStringField,
  readRequiredSkillHubNumberField,
  withSkillHubResponse,
  resolveSkillHubBaseUrl,
  resolveSkillHubImageUrl,
  type SkillHubFetchOptions,
} from "./skillhub-client.js";
import { fetchSkillHubSkillCategories } from "./skillhub-skill-categories.js";
import { reportSkillHubInstallTelemetry } from "./skillhub-telemetry.js";

const SKILL_CARD_MAX_BYTES = 256 * 1024;
const SKILL_VERIFICATION_MAX_BYTES = 64 * 1024 * 1024;

export const SKILLHUB_SKILLS_SH_TRUST_STATE = "not-scanned-by-skillhub" as const;
export const SKILLHUB_SKILLS_SH_TRUST_LABEL = "Not scanned by SkillHub" as const;
export const SKILLHUB_SKILLS_SH_REF_PREFIX = "skills-sh:" as const;
export type SkillHubSkillsShTrustState = typeof SKILLHUB_SKILLS_SH_TRUST_STATE;

export type SkillHubSkillSearchResult = SchemaContract<SkillsSearchResult["results"][number]>;

const SKILLHUB_NATIVE_SOURCE_KIND = "skillhub";
const SKILLHUB_SKILLS_SH_SOURCE_KIND = "skills-sh";
const SKILLHUB_SUPPORTED_INSTALL_KINDS = new Set(["skillhub", "github", "skills-sh"]);

type SkillHubSkillSearchWireEntry = Omit<
  SkillHubSkillSearchResult,
  "registry" | "installRef" | "installOnly" | "trustState"
> & {
  source?: string | null;
  install?: { kind?: string | null; reference?: string | null } | null;
};

type SkillHubSkillTrendingWireEntry = Pick<
  SkillHubSkillSearchWireEntry,
  "slug" | "displayName" | "source" | "install" | "official" | "categories"
> & {
  summary?: string | null;
  publisher?: { handle?: string | null } | null;
  metrics?: { updatedAt?: number | null };
};

export type SkillHubSkillDetail = SkillsDetailResult;

export type SkillHubSkillInstallResolutionResponse =
  | {
      ok: true;
      slug: string;
      channel?: string | null;
      isOfficial?: boolean | null;
      installKind: "archive";
      archive: {
        version: string;
        downloadUrl: string;
        channel?: string | null;
        isOfficial?: boolean | null;
      };
    }
  | {
      ok: true;
      slug: string;
      channel?: string | null;
      isOfficial?: boolean | null;
      installKind: "github";
      trust?: {
        state: SkillHubSkillsShTrustState;
      };
      github: {
        repo: string;
        path: string;
        commit: string;
        contentHash: string;
        sourceUrl: string;
      };
    }
  | {
      ok: false;
      slug: string;
      reason: string;
      message: string;
      status: number;
    };

type SkillHubSkillVerificationDecision = "pass" | "fail" | (string & {});

export type SkillHubSkillVerificationResponse = {
  schema: "skillhub.skill.verify.v1";
  ok: boolean;
  decision: SkillHubSkillVerificationDecision;
  reasons: string[];
  slug?: string | null;
  displayName?: string | null;
  pageUrl?: string | null;
  publisherHandle?: string | null;
  publisherDisplayName?: string | null;
  createdAt?: number | null;
  skill: unknown;
  publisher: unknown;
  version: unknown;
  card: unknown;
  artifact: unknown;
  provenance: unknown;
  security: unknown;
  signature: unknown;
};

type SkillHubSkillSecurityVerdictRequestItem = {
  slug: string;
  ownerHandle?: string;
  version: string;
};

export type SkillHubSkillSecurityVerdictItem = {
  ok: boolean;
  decision: SkillHubSkillVerificationDecision;
  reasons: string[];
  requestedSlug: string;
  requestedOwnerHandle?: string;
  requestedVersion: string;
  slug?: string | null;
  version?: string | null;
  displayName?: string | null;
  publisherHandle?: string | null;
  publisherDisplayName?: string | null;
  createdAt?: number | null;
  checkedAt?: number | null;
  skillUrl?: string | null;
  overview?: string | null;
  securityAuditUrl?: string | null;
  security?: unknown;
  error?: {
    code?: string;
    message?: string;
  };
};

type SkillHubSkillSecurityVerdictsResponse = {
  schema: "skillhub.skill.security-verdicts.v1";
  items: SkillHubSkillSecurityVerdictItem[];
};

function buildVersionOrTagSearch(params: {
  version?: string;
  tag?: string;
  ownerHandle?: string;
}): { version?: string; tag?: string; ownerHandle?: string } | undefined {
  const version = normalizeOptionalString(params.version);
  const ownerHandle = normalizeOptionalString(params.ownerHandle);
  const tag = version ? undefined : normalizeOptionalString(params.tag);
  const selection = version ? { version } : tag ? { tag } : undefined;
  return selection || ownerHandle
    ? { ...selection, ...(ownerHandle ? { ownerHandle } : {}) }
    : undefined;
}

export async function searchSkillHubSkills(
  params: SkillHubFetchOptions & { query: string; limit?: number },
): Promise<SkillHubSkillSearchResult[]> {
  return (await searchSkillHubSkillsPage(params)).results;
}

export async function searchSkillHubSkillsPage(
  params: SkillHubFetchOptions & SkillsSearchParams,
): Promise<{ results: SkillHubSkillSearchResult[]; nextCursor?: string }> {
  const query = params.query?.trim();
  const request = { ...params, baseUrl: resolveSkillHubBaseUrl(params.baseUrl) };
  if (params.category) {
    const { categories } = await fetchSkillHubSkillCategories(request);
    if (!categories.some(({ slug }) => slug === params.category)) {
      throw new Error(`SkillHub does not advertise skill category "${params.category}".`);
    }
  }
  let entries: SkillHubSkillSearchWireEntry[];
  let nextCursor: string | null | undefined;
  if (query) {
    const result = await fetchSkillHubJson<{ results: SkillHubSkillSearchWireEntry[] }>({
      ...request,
      path: "/api/v1/search",
      search: {
        q: query,
        category: params.category,
        limit: params.limit ? String(params.limit) : undefined,
      },
    });
    entries = result.results ?? [];
  } else if (params.category) {
    const result = await fetchSkillHubJson<unknown>({
      ...request,
      path: "/api/v1/skills",
      search: {
        category: params.category,
        cursor: params.cursor,
        limit: String(params.limit ?? 20),
      },
    });
    if (!isRecord(result) || !Array.isArray(result.items)) {
      throw new Error("Malformed SkillHub skill category page: expected an item array.");
    }
    nextCursor = readSkillHubStringField(result, "nextCursor", "skill category page");
    entries = result.items.map((row): SkillHubSkillSearchWireEntry => {
      const context = "skill category listing";
      if (!isRecord(row) || (row.latestVersion != null && !isRecord(row.latestVersion))) {
        throw new Error(
          "Malformed SkillHub skill category listing: invalid item or latest version.",
        );
      }
      return {
        source: SKILLHUB_NATIVE_SOURCE_KIND,
        score: 0,
        slug: readRequiredSkillHubStringField(row, "slug", context),
        ownerHandle: readSkillHubStringField(row, "ownerHandle", context),
        displayName: readRequiredSkillHubStringField(row, "displayName", context),
        summary: readSkillHubStringField(row, "summary", context) ?? undefined,
        icon: readSkillHubStringField(row, "icon", context),
        updatedAt: readRequiredSkillHubNumberField(row, "updatedAt", context),
        version: row.latestVersion
          ? readRequiredSkillHubStringField(row.latestVersion, "version", context)
          : undefined,
      };
    });
  } else {
    const result = await fetchSkillHubJson<{
      items: SkillHubSkillTrendingWireEntry[];
      nextCursor?: string | null;
    }>({
      ...request,
      path: "/api/v1/trending",
      search: {
        kind: "skills",
        cursor: params.cursor,
        limit: String(Math.min(params.limit ?? 20, 100)),
      },
    });
    nextCursor = result.nextCursor;
    entries = (result.items ?? []).map((entry) => ({
      score: 0,
      slug: entry.slug,
      categories: entry.categories,
      displayName: entry.displayName,
      summary: entry.summary ?? undefined,
      source: entry.source,
      install: entry.install,
      official: entry.official,
      ownerHandle: entry.publisher?.handle,
      updatedAt: entry.metrics?.updatedAt ?? undefined,
    }));
  }
  const results = entries.flatMap((entry) => mapSkillHubSkillSearchEntry(entry, request.baseUrl));
  return { results, ...(nextCursor ? { nextCursor } : {}) };
}

export async function fetchSkillHubSkillCatalog(
  params: SkillHubFetchOptions & {
    query?: string;
    feed?: "catalog" | "trending";
    officialOnly?: boolean;
    cursor?: string;
    limit?: number;
  },
): Promise<{ items: SkillHubSkillSearchResult[]; nextCursor?: string }> {
  const query = params.query?.trim();
  if (query && params.cursor) {
    throw new Error("SkillHub skill search does not support a cursor.");
  }
  const registry = resolveSkillHubBaseUrl(params.baseUrl);
  const trending = !query && params.feed === "trending";
  const result = await fetchSkillHubJson<unknown>({
    ...params,
    baseUrl: registry,
    path: query ? "/api/v1/packages/search" : trending ? "/api/v1/trending" : "/api/v1/packages",
    search: {
      ...(trending
        ? { kind: "skills" }
        : {
            family: "skill",
            ...(query ? { q: query } : { sort: "downloads" }),
            isOfficial: params.officialOnly ? "true" : undefined,
          }),
      limit: String(Math.min(params.limit ?? 100, 100)),
      cursor: params.cursor,
    },
  });
  const rows = isRecord(result) ? result[query ? "results" : "items"] : undefined;
  if (!isRecord(result) || !Array.isArray(rows)) {
    throw new Error("Malformed SkillHub skill catalog: expected a result array.");
  }
  const nextCursor = readSkillHubStringField(result, "nextCursor", "skill catalog");
  const entries = rows.map((row, index): SkillHubSkillSearchWireEntry => {
    const context = `skill catalog item ${index}`;
    if (!isRecord(row)) {
      throw new Error(`Malformed SkillHub ${context}: expected an object.`);
    }
    const value = query ? row.package : row;
    if (!isRecord(value)) {
      throw new Error(`Malformed SkillHub ${context}: expected a package object.`);
    }
    const slug = readRequiredSkillHubStringField(value, trending ? "slug" : "name", context);
    const displayName = readRequiredSkillHubStringField(value, "displayName", context);
    const official = readSkillHubBooleanField(value, trending ? "official" : "isOfficial", context);
    const summary = readSkillHubStringField(value, "summary", context) ?? undefined;
    const icon = readSkillHubStringField(value, "icon", context);
    const entry = { score: 0, slug, displayName, official, summary, icon };
    if (trending) {
      const publisher = value.publisher;
      const metrics = value.metrics;
      const install = value.install;
      if (
        (publisher !== null && publisher !== undefined && !isRecord(publisher)) ||
        (metrics !== undefined && !isRecord(metrics)) ||
        !isRecord(install)
      ) {
        throw new Error(`Malformed SkillHub ${context}: invalid trending identity or metrics.`);
      }
      return Object.assign(entry, {
        source: readRequiredSkillHubStringField(value, "source", context),
        install: {
          kind: readRequiredSkillHubStringField(install, "kind", context),
          reference: readRequiredSkillHubStringField(install, "reference", context),
        },
        ownerHandle: publisher ? readSkillHubStringField(publisher, "handle", context) : undefined,
        updatedAt: metrics
          ? readRequiredSkillHubNumberField(metrics, "updatedAt", context)
          : undefined,
      });
    }
    if (value.family !== "skill") {
      throw new Error(`Malformed SkillHub ${context}: expected skill family.`);
    }
    entry.score = query ? readRequiredSkillHubNumberField(row, "score", context) : 0;
    return Object.assign(entry, {
      source: SKILLHUB_NATIVE_SOURCE_KIND,
      ownerHandle: readSkillHubStringField(value, "ownerHandle", context),
      version: readSkillHubStringField(value, "latestVersion", context) ?? undefined,
      updatedAt: readRequiredSkillHubNumberField(value, "updatedAt", context),
    });
  });
  const items = entries.flatMap((entry) => mapSkillHubSkillSearchEntry(entry, registry));
  if (trending) {
    for (let offset = 0; offset < items.length; offset += 4) {
      await Promise.all(
        items.slice(offset, offset + 4).map(async (item) => {
          if (item.installOnly) {
            item.official = undefined;
            return;
          }
          const detail = await fetchSkillHubJson<unknown>({
            ...params,
            baseUrl: registry,
            path: `/api/v1/packages/${encodeURIComponent(item.slug)}`,
            search: { family: "skill", ownerHandle: item.ownerHandle ?? undefined },
          });
          if (!isRecord(detail) || !isRecord(detail.package)) {
            throw new Error("Malformed SkillHub skill listing: expected a package object.");
          }
          const listing = detail.package;
          item.official =
            listing.family === "skill" &&
            listing.name === item.slug &&
            listing.ownerHandle === item.ownerHandle
              ? readSkillHubBooleanField(listing, "isOfficial", "skill listing")
              : undefined;
        }),
      );
    }
  }
  return { items, ...(nextCursor ? { nextCursor } : {}) };
}

function mapSkillHubSkillSearchEntry(
  entry: SkillHubSkillSearchWireEntry,
  registry: string,
): SkillHubSkillSearchResult | [] {
  const { install, source, categories, ...rest } = entry;
  const base = {
    ...rest,
    ...(isStringArray(categories) ? { categories } : {}),
    registry,
    icon: resolveSkillHubImageUrl(entry.icon, registry),
  };
  const installKind = normalizeOptionalString(install?.kind);
  const reference = normalizeOptionalString(install?.reference);
  if (installKind && !SKILLHUB_SUPPORTED_INSTALL_KINDS.has(installKind)) {
    return [];
  }
  switch (normalizeOptionalString(source)) {
    case SKILLHUB_SKILLS_SH_SOURCE_KIND: {
      if (!reference?.startsWith(SKILLHUB_SKILLS_SH_REF_PREFIX)) {
        return [];
      }
      return {
        ...base,
        installRef: reference,
        installOnly: true,
        trustState: SKILLHUB_SKILLS_SH_TRUST_STATE,
      };
    }
    case SKILLHUB_NATIVE_SOURCE_KIND: {
      const ownerHandle = normalizeOptionalString(entry.ownerHandle);
      return ownerHandle ? { ...base, installRef: `@${ownerHandle}/${entry.slug}` } : [];
    }
    default:
      return [];
  }
}

type SkillHubSkillVersionDetail = {
  version: {
    version: string;
    createdAt: number;
    changelog?: string;
    security?: {
      status: string;
      hasWarnings: boolean;
      hasScanResult: boolean;
      checkedAt?: number | null;
      virustotalUrl?: string | null;
      scanners?: { llm?: { summary?: string | null } | null };
    } | null;
  };
};

export async function fetchSkillHubSkillDetail(
  params: SkillHubFetchOptions & {
    slug: string;
    ownerHandle?: string;
    version?: string;
    includeInspection?: boolean;
  },
): Promise<SkillHubSkillDetail> {
  const registry = resolveSkillHubBaseUrl(params.baseUrl);
  const detail = await fetchSkillHubJson<SkillHubSkillDetail>({
    ...params,
    baseUrl: registry,
    path: `/api/v1/skills/${encodeURIComponent(params.slug)}`,
    search: params.ownerHandle ? { ownerHandle: params.ownerHandle } : undefined,
  });
  if (detail.skill && detail.skill.slug !== params.slug) {
    throw new Error("SkillHub returned details for a different skill.");
  }
  if (params.ownerHandle && detail.owner?.handle && detail.owner.handle !== params.ownerHandle) {
    throw new Error("SkillHub returned details for a different publisher.");
  }
  if (!params.includeInspection && params.version === undefined) {
    return {
      ...detail,
      skill: detail.skill
        ? { ...detail.skill, icon: resolveSkillHubImageUrl(detail.skill.icon, registry) }
        : null,
    };
  }
  const ownerHandle = params.ownerHandle ?? detail.owner?.handle ?? undefined;
  const version = normalizeOptionalString(params.version) ?? detail.latestVersion?.version;
  const request = { ...params, baseUrl: registry, ownerHandle, version };
  const warnings: string[] = [];
  const [release, card] = version
    ? await Promise.allSettled([
        fetchSkillHubJson<SkillHubSkillVersionDetail>({
          ...request,
          path: `/api/v1/skills/${encodeURIComponent(params.slug)}/versions/${encodeURIComponent(version)}`,
          search: ownerHandle ? { ownerHandle } : undefined,
        }),
        fetchSkillHubSkillCard(request),
      ])
    : [];
  if (release?.status === "rejected") {
    warnings.push(`Selected release details unavailable: ${String(release.reason)}`);
  }
  const returnedVersion = release?.status === "fulfilled" ? release.value.version : undefined;
  const selectedVersion = returnedVersion?.version === version ? returnedVersion : undefined;
  const releaseMismatch = release?.status === "fulfilled" && selectedVersion === undefined;
  if (releaseMismatch) {
    warnings.push("SkillHub returned details for a different release.");
  }
  const releaseUnavailable =
    release?.status === "rejected" &&
    release.reason instanceof SkillHubRequestError &&
    [404, 410].includes(release.reason.status);
  const security = selectedVersion?.security;
  const validSecurity =
    security &&
    typeof security.status === "string" &&
    security.status.trim().length > 0 &&
    typeof security.hasWarnings === "boolean" &&
    typeof security.hasScanResult === "boolean";
  const isLatest = version !== undefined && version === detail.latestVersion?.version;
  const canUseLatest = isLatest && !releaseUnavailable && !releaseMismatch;
  const displayRelease = selectedVersion ?? (canUseLatest ? detail.latestVersion : undefined);
  return {
    ...detail,
    registry,
    source: "skillhub",
    installRef: ownerHandle ? `@${ownerHandle}/${params.slug}` : params.slug,
    selectedRelease: displayRelease
      ? {
          version: displayRelease.version,
          createdAt: displayRelease.createdAt,
          changelog: displayRelease.changelog,
          ...(selectedVersion
            ? {
                tags: Object.entries(detail.skill?.tags ?? {})
                  .filter(([, taggedVersion]) => taggedVersion === selectedVersion.version)
                  .map(([tag]) => tag),
              }
            : {}),
        }
      : null,
    downloadability: !version
      ? {
          status: "unknown",
          reason: "The listing has no hosted release; source-backed availability is not reported.",
        }
      : releaseUnavailable
        ? { status: "unavailable", reason: "The selected release is not available from SkillHub." }
        : {
            status: "unknown",
            reason:
              release?.status === "rejected"
                ? `Selected release details unavailable: ${String(release.reason)}`
                : releaseMismatch
                  ? "SkillHub returned details for a different release."
                  : "SkillHub does not report downloadability for a selected skill release.",
          },
    card:
      card?.status === "fulfilled"
        ? { status: "available", content: card.value }
        : {
            status: "unavailable",
            reason:
              card?.status === "rejected"
                ? String(card.reason)
                : "No published release is available for a skill card.",
          },
    requirements:
      canUseLatest && detail.metadata?.setup
        ? {
            status: "available",
            setup: detail.metadata.setup,
            os: detail.metadata.os,
            systems: detail.metadata.systems,
            scope: "registry-setup",
            note: "Registry setup keys combine environment and configuration requirements; binary requirements are not reported.",
          }
        : {
            status: "unavailable",
            reason: isLatest
              ? "SkillHub does not report setup requirements for this release."
              : "SkillHub reports structured setup requirements only for the latest release.",
          },
    security: validSecurity
      ? {
          status: "available",
          scanStatus: security.status,
          hasWarnings: security.hasWarnings,
          hasScanResult: security.hasScanResult,
          checkedAt: typeof security.checkedAt === "number" ? security.checkedAt : null,
          summary:
            typeof security.scanners?.llm?.summary === "string"
              ? security.scanners.llm.summary
              : null,
          virustotalUrl: typeof security.virustotalUrl === "string" ? security.virustotalUrl : null,
        }
      : {
          status: "unavailable",
          reason: "SkillHub has no security scan snapshot for this release.",
        },
    warnings,
    skill: detail.skill
      ? { ...detail.skill, icon: resolveSkillHubImageUrl(detail.skill.icon, registry) }
      : null,
    owner: detail.owner
      ? { ...detail.owner, image: resolveSkillHubImageUrl(detail.owner.image, registry) }
      : detail.owner,
  };
}

export async function fetchSkillHubSkillInstallResolution(
  params: SkillHubFetchOptions & {
    slug: string;
    ownerHandle?: string;
    requestedReference?: string;
    forceInstall?: boolean;
  },
): Promise<SkillHubSkillInstallResolutionResponse> {
  return await withSkillHubResponse(
    {
      ...params,
      path: `/api/v1/skills/${encodeURIComponent(params.slug)}/install`,
      search: {
        ownerHandle: params.ownerHandle,
        reference: params.requestedReference,
        forceInstall: params.forceInstall ? "1" : undefined,
      },
    },
    async ({ response, url, hasToken }) => {
      const isStructuredBlock = [403, 409, 410, 423].includes(response.status);
      if (!response.ok && !isStructuredBlock) {
        throw await createSkillHubError(response, url, hasToken, params.timeoutMs);
      }
      return parseSkillHubJsonBody<SkillHubSkillInstallResolutionResponse>(
        response,
        url,
        params.timeoutMs,
      );
    },
  );
}

export async function fetchSkillHubSkillVerification(
  params: SkillHubFetchOptions & {
    slug: string;
    ownerHandle?: string;
    requestedReference?: string;
    version?: string;
    tag?: string;
    skipAuth?: boolean;
  },
): Promise<SkillHubSkillVerificationResponse> {
  return await fetchSkillHubJson<SkillHubSkillVerificationResponse>({
    ...params,
    path: `/api/v1/skills/${encodeURIComponent(params.slug)}/verify`,
    maxResponseBytes: SKILL_VERIFICATION_MAX_BYTES,
    search: {
      ...buildVersionOrTagSearch(params),
      reference: params.requestedReference,
    },
  });
}

export async function fetchSkillHubSkillSecurityVerdicts(
  params: SkillHubFetchOptions & {
    items: SkillHubSkillSecurityVerdictRequestItem[];
    skipAuth?: boolean;
  },
): Promise<SkillHubSkillSecurityVerdictsResponse> {
  return await fetchSkillHubJson<SkillHubSkillSecurityVerdictsResponse>({
    ...params,
    path: "/api/v1/skills/-/security-verdicts",
    method: "POST",
    json: { items: params.items },
  });
}

export async function fetchSkillHubSkillCard(
  params: SkillHubFetchOptions & {
    slug?: string;
    ownerHandle?: string;
    url?: string;
    version?: string;
    tag?: string;
  },
): Promise<string> {
  const cardUrl = normalizeOptionalString(params.url);
  const slug = normalizeOptionalString(params.slug);
  if (!cardUrl && !slug) {
    throw new Error("SkillHub skill card fetch requires a slug or card URL");
  }
  const providedToken = normalizeOptionalString(params.token);
  const skipAuth =
    cardUrl != null &&
    providedToken == null &&
    new URL(cardUrl, `${resolveSkillHubBaseUrl(params.baseUrl)}/`).origin !==
      new URL(`${resolveSkillHubBaseUrl(params.baseUrl)}/`).origin;
  return await withSkillHubResponse(
    {
      ...params,
      url: cardUrl,
      path: slug ? `/api/v1/skills/${encodeURIComponent(slug)}/card` : undefined,
      token: providedToken,
      search: cardUrl ? undefined : buildVersionOrTagSearch(params),
      skipAuth,
    },
    async ({ response, url, hasToken }) => {
      if (!response.ok) {
        throw await createSkillHubError(response, url, hasToken, params.timeoutMs);
      }
      const bytes = await readSkillHubBytes({
        response,
        maxBytes: SKILL_CARD_MAX_BYTES,
        timeoutMs: params.timeoutMs,
        resourceLabel: slug ? `skill card for ${slug}` : `skill card at ${url.pathname}`,
      });
      return decodeSkillHubResponseBody(bytes);
    },
  );
}

export async function reportSkillHubSkillInstallTelemetry(
  params: SkillHubFetchOptions & {
    slug: string;
    ownerHandle?: string;
    requestedReference?: string;
    trustState?: SkillHubSkillsShTrustState;
    version?: string | null;
  },
): Promise<void> {
  return await reportSkillHubInstallTelemetry(params, () => {
    const slug = params.slug.trim();
    return slug
      ? {
          event: "install",
          slug,
          ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
          ...(params.requestedReference ? { reference: params.requestedReference } : {}),
          ...(params.trustState ? { trustState: params.trustState } : {}),
          version: params.version ?? undefined,
        }
      : undefined;
  });
}

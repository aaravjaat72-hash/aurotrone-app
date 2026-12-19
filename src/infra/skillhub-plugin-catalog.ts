import { isRecord } from "@aurotrone/normalization-core/record-coerce";
import { truncateUtf16Safe } from "@aurotrone/normalization-core/utf16-slice";
import type { SchemaContract } from "../../packages/gateway-protocol/src/schema-contract.js";
import type {
  SkillHubDownloadability,
  SkillHubSelectedRelease,
} from "../../packages/gateway-protocol/src/schema/skillhub-listing.js";
import type {
  PluginDiscoveryDetail,
  PluginDiscoveryCategory,
  PluginInstallTrust,
} from "../../packages/gateway-protocol/src/schema/plugins.js";
import { validatePluginCategories } from "../../packages/plugin-package-contract/src/index.js";
import { normalizeCatalogIconUrl } from "../plugins/catalog-icon-registry.js";
import { isCanonicalSkillHubPackageName } from "../templates/schema-portability.js";
import {
  fetchSkillHubJson,
  isSkillHubTelemetryDisabled,
  isDefaultSkillHubBaseUrl,
  readSkillHubNonEmptyStringFields,
  readSkillHubStringArrayField,
  readSkillHubStringField,
  readRequiredSkillHubBooleanField as readRequiredBoolean,
  readRequiredSkillHubNumberField,
  readRequiredSkillHubStringField,
  resolveSkillHubImageUrl,
  resolveSkillHubBaseUrl,
  type SkillHubRequestParams,
} from "./skillhub-client.js";
import {
  parseSkillHubPluginCapabilities,
  parseSkillHubPluginMcpServer,
  parseSkillHubPluginCompatibility,
  type SkillHubPluginCompatibility,
  type SkillHubPluginCapabilities,
} from "./skillhub-plugin-manifest.js";
import {
  readSkillHubPluginReleaseFacts,
  type SkillHubPluginSecurity,
} from "./skillhub-plugin-release.js";

type SkillHubAppConnection = {
  app: { slug: string; name: string; iconUrl?: string };
  connectors: { id: string; name: string; packageName: string; appId: string }[];
};

type SkillHubConnectionEvidence = {
  connections?: SkillHubAppConnection[];
  connectionsIncomplete?: boolean;
};

export type SkillHubPluginCatalogEntry = {
  packageName: string;
  displayName: string;
  family: "code-plugin" | "bundle-plugin";
  summary?: string;
  ownerHandle?: string;
  isOfficial: boolean;
  categories: string[];
  latestVersion?: string;
  runtimeId?: string;
  iconUrl?: string;
  downloads?: number;
  installs?: number;
  verificationTier?: string;
  featured?: boolean;
  trending?: boolean;
  featuredRank?: number;
  trendingRank?: number;
};

export type SkillHubPluginDetail = SkillHubPluginCatalogEntry &
  SkillHubPluginCapabilities & {
    owner?: NonNullable<SchemaContract<PluginDiscoveryDetail["author"]>>;
    topics: string[];
    createdAt?: number;
    updatedAt?: number;
    readme?: string;
    repositoryUrl?: string;
    documentationUrl?: string;
    compatibility?: SkillHubPluginCompatibility;
    configFields: SchemaContract<PluginDiscoveryDetail["configuration"]>;
    mcpServers: string[];
    mcpServerDetails?: PluginDiscoveryDetail["mcpServerDetails"];
    skills: SchemaContract<PluginDiscoveryDetail["skills"]>;
    versions: SkillHubPluginVersion[];
    registry: string;
    tags: Record<string, string>;
    selectedRelease: SkillHubSelectedRelease | null;
    downloadability: SkillHubDownloadability;
    metadata: NonNullable<SchemaContract<PluginDiscoveryDetail["metadata"]>>;
    trust?: PluginInstallTrust;
    verification?: SkillHubPluginVerification;
    security?: SkillHubPluginSecurity;
  };

type SkillHubPluginVersion = PluginDiscoveryDetail["versions"][number];

type SkillHubPluginVerification = NonNullable<SchemaContract<PluginDiscoveryDetail["verification"]>>;

export type SkillHubPluginCategory = SchemaContract<PluginDiscoveryCategory>;

export type SkillHubPluginVersionCategories = {
  name: string;
  version: string;
  categories: string[] | null;
};

type SkillHubReadOptions = Pick<
  SkillHubRequestParams,
  "baseUrl" | "token" | "skipAuth" | "timeoutMs" | "signal"
>;

const BARE_ICON_KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const PLUGIN_CATEGORY_ICON_KEYS = new Set([
  "activity",
  "book-open",
  "brain",
  "bot",
  "database",
  "git-branch",
  "globe",
  "message-circle",
  "message-square",
  "mic",
  "monitor",
  "package",
  "palette",
  "shield",
  "wrench",
  "plug",
  "code-xml",
  "server",
  "files",
  "inbox",
  "list-todo",
  "calendar-days",
  "wallet-cards",
  "megaphone",
  "chart-no-axes-combined",
  "workflow",
  "search",
]);

function readOptionalNonNegativeNumber(
  value: Record<string, unknown>,
  field: string,
  context: string,
  kind: "number" | "integer" = "number",
): number | undefined {
  const candidate = value[field];
  if (candidate === undefined || candidate === null) {
    return undefined;
  }
  if (typeof candidate !== "number" || !Number.isFinite(candidate) || candidate < 0) {
    throw new Error(`Malformed SkillHub ${context}: expected ${field} to be non-negative.`);
  }
  if (kind === "integer" && !Number.isInteger(candidate)) {
    throw new Error(`Malformed SkillHub ${context}: expected ${field} to be an integer.`);
  }
  return candidate;
}

function readOptionalBoolean(
  value: Record<string, unknown>,
  field: string,
  context: string,
): boolean | undefined {
  return value[field] == null ? undefined : readRequiredBoolean(value, field, context);
}

function parseCatalogPackage(
  value: unknown,
  context: string,
  baseUrl?: string,
): SkillHubPluginCatalogEntry {
  if (!isRecord(value)) {
    throw new Error(`Malformed SkillHub ${context}: expected package to be an object.`);
  }
  const family = readRequiredSkillHubStringField(value, "family", context);
  if (family !== "code-plugin" && family !== "bundle-plugin") {
    throw new Error(`Malformed SkillHub ${context}: unsupported package family ${family}.`);
  }
  const stats = readOptionalRecord(value, "stats", context);
  const display = readSkillHubNonEmptyStringFields(
    value,
    ["summary", "ownerHandle", "latestVersion", "runtimeId"],
    context,
  );
  const icon =
    readSkillHubStringField(value, "icon", context) ??
    readSkillHubStringField(value, "ownerImage", context);
  const iconUrl = resolveSkillHubImageUrl(icon, baseUrl) ?? icon;
  const verificationTier = readSkillHubStringField(value, "verificationTier", context);
  const featured = readOptionalBoolean(value, "featured", context);
  const trending = readOptionalBoolean(value, "trending", context);
  const featuredRank = readOptionalNonNegativeNumber(value, "featuredRank", context, "integer");
  const trendingRank = readOptionalNonNegativeNumber(value, "trendingRank", context, "integer");
  const downloads = stats
    ? readOptionalNonNegativeNumber(stats, "downloads", `${context} stats`)
    : undefined;
  const installs = stats
    ? readOptionalNonNegativeNumber(stats, "installs", `${context} stats`)
    : undefined;
  return {
    packageName: readRequiredSkillHubStringField(value, "name", context),
    displayName: readRequiredSkillHubStringField(value, "displayName", context),
    family,
    isOfficial: readOptionalBoolean(value, "isOfficial", context) === true,
    categories: readSkillHubStringArrayField(value, "categories", context) ?? [],
    ...display,
    ...(iconUrl ? { iconUrl } : {}),
    ...(verificationTier ? { verificationTier } : {}),
    ...(featured !== undefined ? { featured } : {}),
    ...(trending !== undefined ? { trending } : {}),
    ...(featuredRank !== undefined ? { featuredRank } : {}),
    ...(trendingRank !== undefined ? { trendingRank } : {}),
    ...(downloads !== undefined ? { downloads } : {}),
    ...(installs !== undefined ? { installs } : {}),
  };
}

function parsePluginCategories(value: unknown): SkillHubPluginCategory[] {
  if (!isRecord(value) || !Array.isArray(value.categories)) {
    throw new Error(
      "Malformed SkillHub plugin categories response: expected categories to be an array.",
    );
  }
  const seenSlugs = new Set<string>();
  const seenOrders = new Set<number>();
  const categories = value.categories.map((entry, index): SkillHubPluginCategory => {
    if (!isRecord(entry)) {
      throw new Error(`Malformed SkillHub plugin category ${index}: expected an object.`);
    }
    const slug = readRequiredSkillHubStringField(entry, "slug", `plugin category ${index}`);
    const icon = readRequiredSkillHubStringField(entry, "icon", `plugin category ${index}`);
    const order = readRequiredSkillHubNumberField(entry, "order", `plugin category ${index}`);
    if (!BARE_ICON_KEY.test(icon)) {
      throw new Error(`Malformed SkillHub plugin category ${slug}: invalid icon key.`);
    }
    if (!Number.isInteger(order) || order < 0 || seenSlugs.has(slug) || seenOrders.has(order)) {
      throw new Error(`Malformed SkillHub plugin category ${slug}: duplicate or invalid ordering.`);
    }
    const pinnedPackages = readSkillHubStringArrayField(
      entry,
      "pinnedPackages",
      `plugin category ${slug}`,
    );
    if (
      pinnedPackages &&
      (new Set(pinnedPackages).size !== pinnedPackages.length ||
        pinnedPackages.some((name) => !name.trim() || name !== name.trim()))
    ) {
      throw new Error(
        `Malformed SkillHub plugin category ${slug}: duplicate or invalid pinned package.`,
      );
    }
    seenSlugs.add(slug);
    seenOrders.add(order);
    return {
      slug,
      label: readRequiredSkillHubStringField(entry, "label", `plugin category ${slug}`),
      description: readRequiredSkillHubStringField(entry, "description", `plugin category ${slug}`),
      icon: PLUGIN_CATEGORY_ICON_KEYS.has(icon) ? icon : "package",
      order,
      ...(pinnedPackages ? { pinnedPackages } : {}),
      ...readSkillHubNonEmptyStringFields(entry, ["previewCursor"], `plugin category ${slug}`),
    };
  });
  return categories.toSorted((left, right) => left.order - right.order);
}

function readOptionalRecord(
  source: Record<string, unknown>,
  field: string,
  context: string,
): Record<string, unknown> | undefined {
  const value = source[field];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new Error(`Malformed SkillHub ${context}: expected ${field} to be an object.`);
  }
  return value;
}

function parseManifest(
  value: Record<string, unknown> | undefined,
): Pick<
  SkillHubPluginDetail,
  | "compatibility"
  | "configFields"
  | "mcpServers"
  | "mcpServerDetails"
  | "skills"
  | keyof SkillHubPluginCapabilities
> {
  if (!value) {
    return { configFields: [], mcpServers: [], skills: [] };
  }
  const { configFields, mcpServers, bundledSkills } = value;
  if (!Array.isArray(configFields) || !Array.isArray(mcpServers) || !Array.isArray(bundledSkills)) {
    throw new Error("Malformed SkillHub plugin manifest summary: expected capability arrays.");
  }
  const compatibility = parseSkillHubPluginCompatibility(
    readOptionalRecord(value, "compatibility", "plugin manifest summary"),
    "plugin manifest compatibility",
  );
  const mcpServerDetails = mcpServers.map(parseSkillHubPluginMcpServer);
  return {
    ...(compatibility ? { compatibility } : {}),
    ...parseSkillHubPluginCapabilities(value),
    configFields: configFields.map((entry, index) => {
      if (!isRecord(entry)) {
        throw new Error(`Malformed SkillHub plugin config field ${index}: expected an object.`);
      }
      const description = readSkillHubStringField(
        entry,
        "description",
        `plugin config field ${index}`,
      );
      return Object.assign(
        {
          name: readRequiredSkillHubStringField(entry, "name", `plugin config field ${index}`),
          required: readRequiredBoolean(entry, "required", `plugin config field ${index}`),
          sensitive: readRequiredBoolean(entry, "sensitive", `plugin config field ${index}`),
        },
        description ? { description } : {},
      );
    }),
    mcpServers: mcpServerDetails.map(({ name }) => name),
    ...(mcpServerDetails.length ? { mcpServerDetails } : {}),
    skills: bundledSkills.map((entry, index) => {
      if (!isRecord(entry)) {
        throw new Error(`Malformed SkillHub bundled skill ${index}: expected an object.`);
      }
      const description = readSkillHubStringField(entry, "description", `bundled skill ${index}`);
      return Object.assign(
        { name: readRequiredSkillHubStringField(entry, "name", `bundled skill ${index}`) },
        description ? { description } : {},
      );
    }),
  };
}

function parseVerification(
  value: Record<string, unknown> | undefined,
): SkillHubPluginVerification | undefined {
  if (!value) {
    return undefined;
  }
  const display = readSkillHubNonEmptyStringFields(
    value,
    ["summary", "sourceRepo", "sourceCommit", "sourcePath", "scanStatus"],
    "plugin verification",
  );
  return {
    tier: readRequiredSkillHubStringField(value, "tier", "plugin verification"),
    ...display,
  };
}

function parseVersions(value: unknown): SkillHubPluginVersion[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Malformed SkillHub plugin versions response: expected items to be an array.");
  }
  return value.items.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`Malformed SkillHub plugin version ${index}: expected an object.`);
    }
    const changelog = readSkillHubStringField(entry, "changelog", `plugin version ${index}`);
    return {
      version: readRequiredSkillHubStringField(entry, "version", `plugin version ${index}`),
      createdAt: readRequiredSkillHubNumberField(entry, "createdAt", `plugin version ${index}`),
      changelog: changelog ?? "",
      tags: readSkillHubStringArrayField(entry, "distTags", `plugin version ${index}`) ?? [],
    };
  });
}

function readConnectionId(value: unknown, max: number): string | undefined {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value === value.trim()
    ? value
    : undefined;
}

function readConnectionDisplayName(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 512) {
    return undefined;
  }
  return truncateUtf16Safe(value.trim().replace(/\s+/gu, " "), 120) || undefined;
}

function readAppConnections(response: Record<string, unknown>): SkillHubConnectionEvidence {
  const evidence: SkillHubConnectionEvidence =
    typeof response.connectionsIncomplete === "boolean"
      ? { connectionsIncomplete: response.connectionsIncomplete }
      : {};
  const value = response.connections;
  if (!Array.isArray(value) || value.length > 1) {
    return evidence;
  }
  if (value.length === 0) {
    return { ...evidence, connections: [] };
  }
  const [entry] = value;
  if (!isRecord(entry) || !isRecord(entry.app) || !Array.isArray(entry.connectors)) {
    return evidence;
  }
  const slug = readConnectionId(entry.app.slug, 160);
  const name = readConnectionDisplayName(entry.app.name);
  if (!slug || !name) {
    return evidence;
  }
  const iconUrl =
    typeof entry.app.iconUrl === "string" ? normalizeCatalogIconUrl(entry.app.iconUrl) : undefined;
  const connectors: SkillHubAppConnection["connectors"] = [];
  const candidates = entry.connectors.slice(0, 5);
  if (candidates.length < entry.connectors.length) {
    evidence.connectionsIncomplete = true;
  }
  for (const item of candidates) {
    if (!isRecord(item)) {
      continue;
    }
    const id = readConnectionId(item.id, 128);
    const connectorName = readConnectionDisplayName(item.name);
    const appId = readConnectionId(item.appId, 256);
    const packageName = readConnectionId(item.packageName, 214);
    if (
      id &&
      connectorName &&
      appId &&
      packageName &&
      isCanonicalSkillHubPackageName(packageName) &&
      !connectors.some((other) => other.packageName === packageName)
    ) {
      connectors.push({ id, name: connectorName, packageName, appId });
    }
  }
  if (connectors.length || !entry.connectors.length) {
    evidence.connections = [{ app: { slug, name, ...(iconUrl ? { iconUrl } : {}) }, connectors }];
  }
  return evidence;
}

export async function fetchSkillHubPluginCatalog(
  params: SkillHubReadOptions & {
    query?: string;
    searchSource?: "aurotrone-control-ui";
    intent?: "all" | "trending" | "official" | "featured";
    officialOnly?: boolean;
    category?: string;
    cursor?: string;
    limit?: number;
  },
): Promise<
  SkillHubConnectionEvidence & {
    items: SkillHubPluginCatalogEntry[];
    categories?: SkillHubPluginCategory[];
    nextCursor?: string;
  }
> {
  const query = params.query?.trim();
  const shared = {
    baseUrl: params.baseUrl,
    token: params.token,
    skipAuth: params.skipAuth,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  };
  if (query) {
    const searchSource = isSkillHubTelemetryDisabled() ? undefined : params.searchSource;
    const value = await fetchSkillHubJson<unknown>({
      ...shared,
      path: "/api/v1/plugins/search",
      retryTransientReads: searchSource === undefined,
      search: {
        q: query,
        searchSource,
        category: params.category,
        isOfficial: params.officialOnly || params.intent === "official" ? "true" : undefined,
        limit: params.limit ? String(params.limit) : undefined,
      },
    });
    const baseUrl = params.baseUrl;
    if (!isRecord(value) || !Array.isArray(value.results)) {
      throw new Error("Malformed SkillHub plugin search response: expected results to be an array.");
    }
    return {
      ...readAppConnections(value),
      items: value.results.map((result, index) => {
        if (!isRecord(result)) {
          throw new Error(`Malformed SkillHub plugin search result ${index}: expected an object.`);
        }
        return parseCatalogPackage(result.package, `plugin search result ${index}`, baseUrl);
      }),
    };
  }
  const curatedCategory = (params.intent ?? "all") === "all" && Boolean(params.category);
  const value = await fetchSkillHubJson<unknown>({
    ...shared,
    skipAuth:
      params.skipAuth ??
      (curatedCategory && !params.token && isDefaultSkillHubBaseUrl(params.baseUrl)),
    path: "/api/v1/plugins",
    search: {
      category: params.category,
      cursor: params.cursor,
      featured: params.intent === "featured" ? "true" : undefined,
      isOfficial: params.officialOnly || params.intent === "official" ? "true" : undefined,
      curated: curatedCategory ? "true" : undefined,
      sort:
        params.intent === "featured"
          ? undefined
          : params.intent === "trending"
            ? "trending"
            : "downloads",
      limit: params.limit ? String(params.limit) : undefined,
    },
  });
  const baseUrl = params.baseUrl;
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Malformed SkillHub plugin catalog response: expected items to be an array.");
  }
  const nextCursor = readSkillHubStringField(value, "nextCursor", "plugin catalog response");
  return {
    items: value.items.map((item, index) =>
      parseCatalogPackage(item, `plugin catalog item ${index}`, baseUrl),
    ),
    ...(nextCursor ? { nextCursor } : {}),
    ...(value.categories !== undefined ? { categories: parsePluginCategories(value) } : {}),
  };
}

export async function fetchSkillHubPluginOverview(
  options: SkillHubReadOptions = {},
): Promise<{ items: SkillHubPluginCatalogEntry[]; categories: SkillHubPluginCategory[] }> {
  const value = await fetchSkillHubJson<unknown>({
    ...options,
    skipAuth: options.skipAuth ?? (!options.token && isDefaultSkillHubBaseUrl(options.baseUrl)),
    path: "/api/v1/plugins/overview",
    search: { previewCursors: "true" },
  });
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Malformed SkillHub plugin overview response: expected items to be an array.");
  }
  return {
    items: value.items.map((item, index) =>
      parseCatalogPackage(item, `plugin overview item ${index}`, options.baseUrl),
    ),
    categories: parsePluginCategories(value),
  };
}

export async function fetchSkillHubPluginCategories(
  options: SkillHubReadOptions = {},
): Promise<SkillHubPluginCategory[]> {
  const value = await fetchSkillHubJson<unknown>({
    ...options,
    skipAuth: options.skipAuth ?? (!options.token && isDefaultSkillHubBaseUrl(options.baseUrl)),
    path: "/api/v1/plugins/categories",
  });
  return parsePluginCategories(value);
}

export async function fetchSkillHubPluginVersionCategories(
  params: SkillHubReadOptions & {
    packages: ReadonlyArray<{ name: string; version: string }>;
  },
): Promise<SkillHubPluginVersionCategories[]> {
  if (params.packages.length === 0) {
    return [];
  }
  if (params.packages.length > 200) {
    throw new Error("SkillHub plugin category batch cannot exceed 200 packages.");
  }
  const value = await fetchSkillHubJson<unknown>({
    ...params,
    method: "POST",
    path: "/api/v1/packages/categories:batch",
    json: { packages: params.packages },
  });
  if (!isRecord(value) || !Array.isArray(value.packages)) {
    throw new Error(
      "Malformed SkillHub plugin category batch response: expected packages to be an array.",
    );
  }
  return value.packages.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`Malformed SkillHub plugin category batch item ${index}: expected an object.`);
    }
    const rawCategories = entry.categories;
    let categories: string[] | null;
    if (rawCategories === null) {
      categories = null;
    } else {
      const validation = validatePluginCategories(rawCategories);
      if (!validation.ok || !validation.categories) {
        throw new Error(
          `Malformed SkillHub plugin category batch item ${index}: expected categories to be a string array or null.`,
        );
      }
      categories = validation.categories;
    }
    return {
      name: readRequiredSkillHubStringField(entry, "name", `plugin category batch item ${index}`),
      version: readRequiredSkillHubStringField(
        entry,
        "version",
        `plugin category batch item ${index}`,
      ),
      categories,
    };
  });
}

export async function fetchSkillHubPluginDetail(
  params: SkillHubReadOptions & { packageName: string; version?: string },
): Promise<SkillHubPluginDetail> {
  const value = await fetchSkillHubJson<unknown>({
    ...params,
    path: `/api/v1/packages/${encodeURIComponent(params.packageName)}/detail`,
    search: { version: params.version },
  });
  if (!isRecord(value)) {
    throw new Error("Malformed SkillHub plugin detail response: expected an object.");
  }
  if (!isRecord(value.package)) {
    throw new Error("Malformed SkillHub plugin detail response: expected package to be an object.");
  }
  const catalog = parseCatalogPackage(value.package, "plugin detail", params.baseUrl);
  if (catalog.packageName !== params.packageName.trim().toLowerCase()) {
    throw new Error("SkillHub returned a different plugin package identity.");
  }
  const tagsRecord = readOptionalRecord(value.package, "tags", "plugin detail") ?? {};
  const tags = Object.fromEntries(
    Object.keys(tagsRecord).map((tag) => [
      tag,
      readRequiredSkillHubStringField(tagsRecord, tag, "plugin tags"),
    ]),
  );
  const topics = readSkillHubStringArrayField(value.package, "topics", "plugin detail") ?? [];
  const createdAt = readOptionalNonNegativeNumber(value.package, "createdAt", "plugin detail");
  const updatedAt = readOptionalNonNegativeNumber(value.package, "updatedAt", "plugin detail");
  const packageCompatibility = parseSkillHubPluginCompatibility(
    readOptionalRecord(value.package, "compatibility", "plugin detail"),
    "plugin compatibility",
  );
  const ownerRecord = readOptionalRecord(value, "owner", "plugin detail response");
  const ownerFields = readSkillHubNonEmptyStringFields(
    ownerRecord ?? {},
    ["handle", "displayName"],
    "plugin owner",
  );
  const ownerHandle = ownerFields.handle;
  const ownerImageUrl = ownerRecord
    ? readSkillHubStringField(ownerRecord, "image", "plugin owner")
    : undefined;

  const versionRecord = readOptionalRecord(value, "version", "plugin detail response");
  const { selectedRelease, readme, security, trust, downloadability } =
    await readSkillHubPluginReleaseFacts({
      value,
      versionRecord,
      packageName: catalog.packageName,
      version: params.version,
    });
  const manifestRecord = versionRecord
    ? readOptionalRecord(versionRecord, "pluginManifestSummary", "plugin version")
    : undefined;
  const manifest = parseManifest(manifestRecord);
  const verification = parseVerification(
    versionRecord ? readOptionalRecord(versionRecord, "verification", "plugin version") : undefined,
  );
  const owner = {
    ...ownerFields,
    ...(ownerImageUrl ? { imageUrl: ownerImageUrl } : {}),
    ...(typeof ownerRecord?.official === "boolean" ? { official: ownerRecord.official } : {}),
  };
  return {
    ...catalog,
    registry: resolveSkillHubBaseUrl(params.baseUrl),
    tags,
    selectedRelease,
    downloadability,
    metadata: {
      manifest: manifestRecord ? "available" : "missing",
      readme: readme != null ? "available" : "missing",
      security: security ? "available" : "missing",
    },
    ...(trust ? { trust } : {}),
    ...(ownerHandle && !catalog.ownerHandle ? { ownerHandle } : {}),
    ...(Object.keys(owner).length > 0 ? { owner } : {}),
    topics,
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
    ...(readme ? { readme } : {}),
    ...(verification?.sourceRepo ? { repositoryUrl: verification.sourceRepo } : {}),
    ...(packageCompatibility ? { compatibility: packageCompatibility } : {}),
    ...manifest,
    versions: parseVersions(value.versions),
    ...(verification ? { verification } : {}),
    ...(security ? { security } : {}),
  };
}

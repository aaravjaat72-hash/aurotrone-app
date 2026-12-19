import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { truncateUtf16Safe } from "../../packages/normalization-core/src/utf16-slice.js";
import { retrySkillHubRead } from "../../src/infra/skillhub-retry.js";
import { runTasksWithConcurrency } from "../../src/utils/run-with-concurrency.js";
import { readBoundedResponseText } from "./bounded-response.mjs";
import { resolveAurotroneSkillHubPackageFamily } from "./skillhub-package-family.mjs";
import {
  classifySkillHubPublication,
  type SkillHubPublicationState,
} from "./skillhub-publication-state.mjs";
import {
  assertPluginReleaseDependencyFreshness,
  collectChangedPathsFromGitRange,
  collectChangedExtensionIdsFromPaths,
  assertPluginReleaseVersionFloors,
  parsePluginReleaseArgs,
  resolveGitCommitSha,
  resolveChangedPublishablePluginPackages,
  resolveSelectedPublishablePluginPackages,
  type GitRangeSelection,
  type NpmLatestVersionResolver,
  type PluginReleaseSelectionMode,
} from "./plugin-npm-release.ts";
import {
  collectExtensionPackageJsonCandidates,
  hasPluginPublicationSharedAuthorityChanges,
  PLUGIN_PUBLICATION_SHARED_AUTHORITY_PATHS,
} from "./plugin-publication-candidates.ts";
import {
  collectPublishablePluginPackagesFromCandidates,
  type PluginPackageJson,
  type PublishablePluginPackage,
} from "./plugin-publication-collector.ts";

export {
  assertPluginReleaseDependencyFreshness,
  assertPluginReleaseVersionFloors,
  parsePluginReleaseArgs,
};
export type { PublishablePluginPackage } from "./plugin-publication-collector.ts";

type PluginReleasePlanItem = PublishablePluginPackage & {
  publication: SkillHubPublicationState;
  alreadyPublished: boolean;
  artifactName: string;
  family: "" | "code-plugin";
};

type PluginReleasePlan = {
  all: PluginReleasePlanItem[];
  warnings: string[];
  candidates: PluginReleasePlanItem[];
  bootstrapCandidates: PluginReleasePlanItem[];
  missingTrustedPublisher: PluginReleasePlanItem[];
  skippedPublished: PluginReleasePlanItem[];
  pendingPublication: PluginReleasePlanItem[];
  failedPublication: PluginReleasePlanItem[];
};

export type SkillHubPackageObservation = {
  publication: SkillHubPublicationState;
  packageExists: boolean;
  alreadyPublished: boolean;
  hasTrustedPublisher: boolean;
  trustedPublisher: {
    provider: string | null;
    repository: string | null;
    workflowFilename: string | null;
    environment: string | null;
  } | null;
};

type PluginReleasePlanItemWithPackageState = PluginReleasePlanItem & {
  packageExists: boolean;
  hasTrustedPublisher: boolean;
};

type SkillHubPublishablePluginPackageFilters = {
  extensionIds?: readonly string[];
  packageNames?: readonly string[];
};

const SKILLHUB_DEFAULT_REGISTRY = "https://skillhub.ai";
const SKILLHUB_REQUEST_TIMEOUT_MS = 30_000;
const SKILLHUB_RESPONSE_BODY_MAX_BYTES = 64 * 1024;
const SKILLHUB_ERROR_BODY_MAX_BYTES = 8 * 1024;
const SKILLHUB_ERROR_BODY_MAX_CHARS = 400;
const SKILLHUB_RELEASE_PLAN_CONCURRENCY = 8;
const AUROTRONE_PLUGIN_SKILLHUB_REPOSITORY = "aurotrone/aurotrone";
const AUROTRONE_PLUGIN_SKILLHUB_WORKFLOW_FILENAME = "plugin-skillhub-release.yml";
const SKILLHUB_RELEASE_AUTHORITY_PATHS = [
  ".github/workflows/plugin-skillhub-release.yml",
  ".github/actions/setup-node-env",
  "scripts/lib/bounded-command.mjs",
  "scripts/lib/bounded-command.mts",
  "scripts/lib/managed-child-process.mts",
  "scripts/lib/vitest-resource-ownership.mts",
  "scripts/lib/tsx-cli-shim.mjs",
  "scripts/lib/bounded-response.mjs",
  "scripts/lib/plugin-npm-release.ts",
  "scripts/lib/plugin-skillhub-release.ts",
  "scripts/lib/skillhub-package-family.mjs",
  "scripts/lib/skillhub-publication-state.mjs",
  "scripts/plugin-skillhub-recovery.mjs",
  "scripts/aurotrone-npm-release-check.ts",
  "scripts/skillhub-prepared-artifact.mjs",
  "scripts/plugin-skillhub-publish.sh",
  "scripts/plugin-skillhub-release-check.ts",
  "scripts/plugin-skillhub-release-plan.ts",
] as const;

function getRegistryBaseUrl(explicit?: string) {
  return (
    explicit?.trim() ||
    process.env.SKILLHUB_REGISTRY?.trim() ||
    process.env.SKILLHUB_SITE?.trim() ||
    SKILLHUB_DEFAULT_REGISTRY
  );
}

type SkillHubRequestOptions = {
  fetchImpl?: typeof fetch;
  requestTimeoutMs?: number;
};

type SkillHubRetryOptions = SkillHubRequestOptions & {
  sleep?: (ms: number) => Promise<void>;
};

async function fetchSkillHubRequest(
  url: URL,
  options: SkillHubRequestOptions = {},
): Promise<{
  clearTimeout: () => void;
  response: Response;
  signal: AbortSignal;
  timeoutPromise: Promise<never>;
}> {
  const timeoutMs = options.requestTimeoutMs ?? SKILLHUB_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutError = Object.assign(
    new Error(`SkillHub request timed out after ${timeoutMs}ms: ${url.href}`),
    { code: "ETIMEDOUT" },
  );
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      controller.abort(timeoutError);
      reject(timeoutError);
    }, timeoutMs);
    timeout.unref?.();
  });

  try {
    const response = await Promise.race([
      (options.fetchImpl ?? fetch)(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        signal: controller.signal,
      }),
      timeoutPromise,
    ]);
    return {
      clearTimeout: () => clearTimeout(timeout),
      response,
      signal: controller.signal,
      timeoutPromise,
    };
  } catch (error) {
    clearTimeout(timeout);
    throw error;
  }
}

async function cancelSkillHubResponseBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function fetchSkillHubRead(
  url: URL,
  options: SkillHubRetryOptions = {},
): Promise<Awaited<ReturnType<typeof fetchSkillHubRequest>>> {
  return await retrySkillHubRead(
    () =>
      fetchSkillHubRequest(url, {
        fetchImpl: options.fetchImpl,
        requestTimeoutMs: options.requestTimeoutMs,
      }),
    {
      disposeRetry: async (request) => {
        await cancelSkillHubResponseBody(request.response);
        request.clearTimeout();
      },
      retryRateLimit: true,
      sleep: options.sleep,
    },
  );
}

async function buildSkillHubQueryError(
  message: string,
  request: Awaited<ReturnType<typeof fetchSkillHubRequest>>,
): Promise<Error> {
  const { response } = request;
  let body: string;
  try {
    body = (
      await readBoundedResponseText(response, message, SKILLHUB_ERROR_BODY_MAX_BYTES, {
        signal: request.signal,
        timeoutPromise: request.timeoutPromise,
      })
    )
      .replace(/\s+/gu, " ")
      .trim();
  } catch {
    body = "";
  }
  if (body.length > SKILLHUB_ERROR_BODY_MAX_CHARS) {
    body = `${truncateUtf16Safe(body, SKILLHUB_ERROR_BODY_MAX_CHARS)}...`;
  }
  const diagnosticHeaders = ["retry-after", "x-request-id", "x-vercel-id", "cf-ray"]
    .map((name) => {
      const value = response.headers.get(name)?.trim();
      return value ? `${name}=${value}` : undefined;
    })
    .filter((value): value is string => Boolean(value));
  const detail = [
    body || response.statusText || `HTTP ${response.status}`,
    diagnosticHeaders.length > 0 ? `[${diagnosticHeaders.join("; ")}]` : undefined,
  ]
    .filter((value): value is string => Boolean(value))
    .join(" ");
  return new Error(`${message}: HTTP ${response.status} ${detail}`);
}

function formatSkillHubPackageArtifactName(
  plugin: Pick<PublishablePluginPackage, "packageName" | "version">,
) {
  const safeName = plugin.packageName
    .replace(/^@/u, "")
    .replace(/[^A-Za-z0-9_.-]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return `skillhub-package-${safeName}-${plugin.version}`;
}

export function collectSkillHubPublishablePluginPackages(
  rootDir = resolve("."),
  filters: SkillHubPublishablePluginPackageFilters = {},
): PublishablePluginPackage[] {
  return collectPublishablePluginPackagesFromCandidates(
    collectExtensionPackageJsonCandidates(rootDir),
    "skillhub",
    filters,
  );
}

export function collectPluginSkillHubReleasePathsFromGitRange(params: {
  rootDir?: string;
  gitRange: GitRangeSelection;
}): string[] {
  return collectChangedPathsFromGitRange({ ...params, pathspecs: ["extensions"] });
}

function collectPluginSkillHubRelevantPathsFromGitRange(params: {
  rootDir?: string;
  gitRange: GitRangeSelection;
}): string[] {
  return collectChangedPathsFromGitRange({
    ...params,
    pathspecs: [
      "extensions",
      ...PLUGIN_PUBLICATION_SHARED_AUTHORITY_PATHS,
      ...SKILLHUB_RELEASE_AUTHORITY_PATHS,
    ],
  });
}

function hasSharedSkillHubReleaseInputChanges(changedPaths: readonly string[]) {
  return (
    hasPluginPublicationSharedAuthorityChanges(changedPaths) ||
    changedPaths.some((path) =>
      SKILLHUB_RELEASE_AUTHORITY_PATHS.some(
        (authorityPath) => path === authorityPath || path.startsWith(`${authorityPath}/`),
      ),
    )
  );
}

function resolveChangedSkillHubPublishablePluginPackages(params: {
  plugins: PublishablePluginPackage[];
  changedPaths: readonly string[];
}): PublishablePluginPackage[] {
  return resolveChangedPublishablePluginPackages({
    plugins: params.plugins,
    changedExtensionIds: collectChangedExtensionIdsFromPaths(params.changedPaths),
  });
}

export function resolveSelectedSkillHubPublishablePluginPackages(params: {
  plugins: PublishablePluginPackage[];
  selection?: string[];
  selectionMode?: PluginReleaseSelectionMode;
  gitRange?: GitRangeSelection;
  rootDir?: string;
}): PublishablePluginPackage[] {
  if (params.selectionMode === "all-publishable") {
    return params.plugins;
  }
  if (params.selection && params.selection.length > 0) {
    return resolveSelectedPublishablePluginPackages({
      plugins: params.plugins,
      selection: params.selection,
    });
  }
  if (params.gitRange) {
    const changedPaths = collectPluginSkillHubRelevantPathsFromGitRange({
      rootDir: params.rootDir,
      gitRange: params.gitRange,
    });
    if (hasSharedSkillHubReleaseInputChanges(changedPaths)) {
      return params.plugins;
    }
    return resolveChangedSkillHubPublishablePluginPackages({
      plugins: params.plugins,
      changedPaths,
    });
  }
  return params.plugins;
}

function readPackageManifestAtGitRef(params: {
  rootDir?: string;
  ref: string;
  packageDir: string;
}): PluginPackageJson | null {
  const rootDir = params.rootDir ?? resolve(".");
  const commitSha = resolveGitCommitSha(rootDir, params.ref, "ref");
  try {
    const raw = execFileSync("git", ["show", `${commitSha}:${params.packageDir}/package.json`], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return JSON.parse(raw) as PluginPackageJson;
  } catch {
    return null;
  }
}

export function collectSkillHubVersionGateErrors(params: {
  plugins: PublishablePluginPackage[];
  gitRange: GitRangeSelection;
  rootDir?: string;
}): string[] {
  const changedPaths = collectPluginSkillHubReleasePathsFromGitRange({
    rootDir: params.rootDir,
    gitRange: params.gitRange,
  });
  const changedPlugins = resolveChangedSkillHubPublishablePluginPackages({
    plugins: params.plugins,
    changedPaths,
  });

  const errors: string[] = [];
  for (const plugin of changedPlugins) {
    const baseManifest = readPackageManifestAtGitRef({
      rootDir: params.rootDir,
      ref: params.gitRange.baseRef,
      packageDir: plugin.packageDir,
    });
    if (baseManifest?.aurotrone?.release?.publishToSkillHub !== true) {
      continue;
    }
    const baseVersion =
      typeof baseManifest.version === "string" && baseManifest.version.trim()
        ? baseManifest.version.trim()
        : null;
    if (baseVersion === null || baseVersion !== plugin.version) {
      continue;
    }
    errors.push(
      `${plugin.packageName}@${plugin.version}: changed publishable plugin still has the same version in package.json.`,
    );
  }

  return errors;
}

export async function readSkillHubPublication(
  packageName: string,
  version: string,
  options: SkillHubRetryOptions & {
    allowLegacyVersionFallback?: boolean;
    registryBaseUrl?: string;
  } = {},
): Promise<SkillHubPublicationState> {
  const resource = `/api/v1/packages/${encodeURIComponent(packageName)}/versions/${encodeURIComponent(version)}`;
  const message = `Failed to query SkillHub for ${packageName}@${version}`;
  const body = await readSkillHubJson(`${resource}/publication`, message, options, true);
  const publication =
    body === undefined ? null : classifySkillHubPublication(body, { name: packageName, version });
  if (publication) {
    return publication;
  }
  if (options.allowLegacyVersionFallback === false) {
    throw new Error(
      body === undefined
        ? "SkillHub publication-state endpoint is unavailable for " +
            packageName +
            "@" +
            version +
            "; refusing to infer authoritative absence from the legacy version probe."
        : "SkillHub returned an invalid publication state for " + packageName + "@" + version + ".",
    );
  }
  return {
    state: (await auroHubResourceExists(resource, message, options)) ? "published" : "absent",
  };
}

async function auroHubResourceExists(
  resource: string,
  errorMessage: string,
  options: SkillHubRetryOptions & { registryBaseUrl?: string },
): Promise<boolean> {
  const url = new URL(resource, getRegistryBaseUrl(options.registryBaseUrl));
  const request = await fetchSkillHubRead(url, options);
  const { response } = request;

  try {
    if (response.status === 404) {
      return false;
    }
    if (!response.ok) {
      throw await buildSkillHubQueryError(errorMessage, request);
    }

    return true;
  } finally {
    await cancelSkillHubResponseBody(response);
    request.clearTimeout();
  }
}

async function readSkillHubJson(
  resource: string,
  message: string,
  options: SkillHubRetryOptions & { registryBaseUrl?: string },
  allowMissing = false,
): Promise<unknown> {
  const request = await fetchSkillHubRead(
    new URL(resource, getRegistryBaseUrl(options.registryBaseUrl)),
    options,
  );
  try {
    if (allowMissing && request.response.status === 404) {
      return undefined;
    }
    if (!request.response.ok) {
      throw await buildSkillHubQueryError(message, request);
    }
    return JSON.parse(
      await readBoundedResponseText(request.response, message, SKILLHUB_RESPONSE_BODY_MAX_BYTES, {
        signal: request.signal,
        timeoutPromise: request.timeoutPromise,
      }),
    );
  } finally {
    await cancelSkillHubResponseBody(request.response);
    request.clearTimeout();
  }
}

export async function observeSkillHubPackage(
  packageName: string,
  version: string,
  options: SkillHubRetryOptions & { registryBaseUrl?: string } = {},
): Promise<SkillHubPackageObservation> {
  const resource = `/api/v1/packages/${encodeURIComponent(packageName)}`;
  const packageExists = await auroHubResourceExists(
    resource,
    `Failed to query SkillHub package ${packageName}`,
    options,
  );
  if (!packageExists) {
    const publication = await readSkillHubPublication(packageName, version, options);
    return {
      packageExists: publication.state !== "absent",
      publication,
      alreadyPublished: publication.state === "published",
      hasTrustedPublisher: false,
      trustedPublisher: null,
    };
  }
  const detail = await readSkillHubJson(
    `${resource}/trusted-publisher`,
    `Failed to query SkillHub trusted publisher for ${packageName}`,
    options,
  );
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) {
    throw new Error(`${packageName}: invalid SkillHub trusted-publisher response.`);
  }
  const raw = Reflect.get(detail, "trustedPublisher");
  let trustedPublisher: SkillHubPackageObservation["trustedPublisher"] = null;
  if (raw != null) {
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`${packageName}: invalid SkillHub trusted-publisher observation.`);
    }
    const field = (key: string): string | null => {
      const value = Reflect.get(raw, key);
      if (value == null) {
        return null;
      }
      if (typeof value !== "string" || value.length > 256) {
        throw new Error(`${packageName}: invalid SkillHub trusted-publisher ${key}.`);
      }
      for (const character of value) {
        const code = character.charCodeAt(0);
        if (code < 32 || code === 127) {
          throw new Error(`${packageName}: invalid SkillHub trusted-publisher ${key}.`);
        }
      }
      return value;
    };
    trustedPublisher = {
      provider: field("provider"),
      repository: field("repository"),
      workflowFilename: field("workflowFilename"),
      environment: field("environment"),
    };
  }
  const publication = await readSkillHubPublication(packageName, version, options);
  return {
    packageExists,
    publication,
    alreadyPublished: publication.state === "published",
    hasTrustedPublisher:
      trustedPublisher !== null &&
      trustedPublisher.repository === AUROTRONE_PLUGIN_SKILLHUB_REPOSITORY &&
      trustedPublisher.workflowFilename === AUROTRONE_PLUGIN_SKILLHUB_WORKFLOW_FILENAME &&
      trustedPublisher.environment === null,
    trustedPublisher,
  };
}

function stripPackageReleaseState(
  item: PluginReleasePlanItemWithPackageState,
): PluginReleasePlanItem {
  const {
    packageExists: _packageExists,
    hasTrustedPublisher: _hasTrustedPublisher,
    ...planItem
  } = item;
  return planItem;
}

export async function collectPluginSkillHubReleasePlan(params?: {
  rootDir?: string;
  selection?: string[];
  selectionMode?: PluginReleaseSelectionMode;
  gitRange?: GitRangeSelection;
  registryBaseUrl?: string;
  fetchImpl?: typeof fetch;
  requestTimeoutMs?: number;
  resolveLatestVersion?: NpmLatestVersionResolver;
  sleep?: (ms: number) => Promise<void>;
  resolvePackageState?: (
    packageName: string,
    version: string,
  ) => Promise<
    Omit<SkillHubPackageObservation, "publication"> & { publication?: SkillHubPublicationState }
  >;
}): Promise<PluginReleasePlan> {
  const rootDir = params?.rootDir;
  const selection = params?.selection ?? [];
  const changedPaths = params?.gitRange
    ? collectPluginSkillHubRelevantPathsFromGitRange({
        rootDir,
        gitRange: params.gitRange,
      })
    : [];
  const sharedInputChanged = hasSharedSkillHubReleaseInputChanges(changedPaths);
  const extensionIds =
    params?.selectionMode === "all-publishable" || !params?.gitRange || sharedInputChanged
      ? undefined
      : collectChangedExtensionIdsFromPaths(changedPaths);
  const allPublishable = collectSkillHubPublishablePluginPackages(rootDir, {
    extensionIds,
    packageNames: selection.length > 0 ? selection : undefined,
  });
  const selectedPublishable = resolveSelectedSkillHubPublishablePluginPackages({
    plugins: allPublishable,
    selection,
    selectionMode: params?.selectionMode,
    gitRange: params?.gitRange,
    rootDir,
  });

  const explicitPublishSelection = params?.selectionMode !== undefined || selection.length > 0;
  if (explicitPublishSelection) {
    assertPluginReleaseVersionFloors(selectedPublishable, "Plugin SkillHub release plan");
  }
  const warnings = assertPluginReleaseDependencyFreshness(
    selectedPublishable,
    "Plugin SkillHub release plan",
    params?.resolveLatestVersion,
  );

  const planTasks = selectedPublishable.map((plugin) => async () => {
    const queryOptions = {
      registryBaseUrl: params?.registryBaseUrl,
      fetchImpl: params?.fetchImpl,
      requestTimeoutMs: params?.requestTimeoutMs,
      sleep: params?.sleep,
    };
    const observation = await (
      params?.resolvePackageState ??
      ((name, version) => observeSkillHubPackage(name, version, queryOptions))
    )(plugin.packageName, plugin.version);
    const publication: SkillHubPublicationState = observation.publication ?? {
      state: observation.alreadyPublished ? "published" : "absent",
    };
    const { packageExists, hasTrustedPublisher } = observation;

    return {
      extensionId: plugin.extensionId,
      packageDir: plugin.packageDir,
      packageName: plugin.packageName,
      version: plugin.version,
      channel: plugin.channel,
      publishTag: plugin.publishTag,
      packageExists,
      hasTrustedPublisher,
      alreadyPublished: publication.state === "published",
      publication,
      artifactName: formatSkillHubPackageArtifactName(plugin),
      family: resolveAurotroneSkillHubPackageFamily(plugin.packageName),
    } satisfies PluginReleasePlanItemWithPackageState;
  });
  const planResult = await runTasksWithConcurrency({
    tasks: planTasks,
    limit: SKILLHUB_RELEASE_PLAN_CONCURRENCY,
    errorMode: "stop",
  });
  if (planResult.hasError) {
    throw planResult.firstError;
  }
  const planned = planResult.results;
  const all = planned.map(stripPackageReleaseState);

  return {
    all,
    warnings,
    candidates: planned
      .filter(
        (plugin) =>
          plugin.packageExists &&
          plugin.hasTrustedPublisher &&
          plugin.publication.state === "absent",
      )
      .map(stripPackageReleaseState),
    bootstrapCandidates: planned
      .filter((plugin) => !plugin.packageExists)
      .map(stripPackageReleaseState),
    missingTrustedPublisher: planned
      .filter(
        (plugin) =>
          plugin.packageExists &&
          !plugin.hasTrustedPublisher &&
          (plugin.publication.state === "absent" || plugin.publication.state === "published"),
      )
      .map(stripPackageReleaseState),
    pendingPublication: planned
      .filter((plugin) => plugin.publication.state === "pending")
      .map(stripPackageReleaseState),
    failedPublication: planned
      .filter((plugin) => plugin.publication.state === "failed")
      .map(stripPackageReleaseState),
    skippedPublished: planned
      .filter((plugin) => plugin.alreadyPublished)
      .map(stripPackageReleaseState),
  };
}

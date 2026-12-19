import fs from "node:fs/promises";
import { flattenMarkdownToPlainText } from "@aurotrone/normalization-core/markdown-plain-text";
import { isRecord as isJsonObject } from "@aurotrone/normalization-core/record-coerce";
import { MAX_TEMPLATE_INLINE_PERSONALITY_BYTES } from "../../packages/gateway-protocol/src/template-source-limits.js";
import { stripFrontmatterBlock } from "../../packages/markdown-core/src/frontmatter.js";
import {
  downloadSkillHubPackageArchive,
  type SkillHubDownloadResult,
} from "../infra/skillhub-artifacts.js";
import { resolveSkillHubBaseUrl, type SkillHubFetchOptions } from "../infra/skillhub-client.js";
import { checkSkillHubPackageTrust } from "../infra/skillhub-install-trust.js";
import {
  fetchSkillHubPackageArtifact,
  fetchSkillHubPackageDetail,
  fetchSkillHubPackageSecurity,
  fetchSkillHubPackageVersion,
  fetchSkillHubTemplatesOverview,
  listSkillHubPackages,
  searchSkillHubPackages,
  type SkillHubTemplatesOverviewOptions,
} from "../infra/skillhub-packages.js";
import { withExtractedArchiveRoot } from "../infra/install-flow.js";
import { projectTemplateCatalogDependencies } from "./catalog-dependencies.js";
import {
  requirePublicTemplatePackage,
  projectCatalogEntry,
  projectPublicEntries,
  rankByInstalls,
} from "./skillhub-catalog-entry.js";
import type {
  SkillHubTemplateCatalogDetail,
  SkillHubTemplateCatalogEntry,
  SkillHubTemplateCatalogOverview,
} from "./skillhub-catalog-types.js";
import { parseTemplateManifestSummary } from "./skillhub-manifest-summary.js";
import {
  readSkillHubCatalogExcerpt,
  readSkillHubCatalogPreview,
  type SkillHubTemplateCatalogPreview,
} from "./skillhub-preview-content.js";
import {
  SKILLHUB_TIMEOUT_MS,
  assertSkillHubDownloadIntegrity,
  readExactTemplateArtifact,
  type TemplateArtifactResponse,
  SkillHubSourceError,
  persistExtractedSource,
  readVerifiedArtifactSource,
  requireTemplateName,
  requireExactVersion,
  type ResolvedSkillHubSource,
} from "./skillhub-source-artifact.js";
import { templateDependencyInventory } from "./dependency-inventory.js";
import { separatePublicTemplateScripts } from "./public-scripts.js";
import { measureTemplateAddStage, startTemplateAddStage } from "./timings.js";

export type {
  SkillHubTemplateCatalogDetail,
  SkillHubTemplateCatalogEntry,
  SkillHubTemplateCatalogOverview,
} from "./skillhub-catalog-types.js";
export type { SkillHubTemplateCatalogPreview } from "./skillhub-preview-content.js";
export { SkillHubSourceError };

const CATALOG_PAGE_SIZE = 100;
const MAX_CATALOG_PAGES = 20;
const MAX_CONTENT_EXCERPT_CHARS = 2048;

function toCatalogExcerpt(content: string | undefined): string {
  return content ? flattenMarkdownToPlainText(content).slice(0, MAX_CONTENT_EXCERPT_CHARS) : "";
}

export type SkillHubCoordinate = { packageName: string; version: string };
type AcceptedTrust = Extract<Awaited<ReturnType<typeof checkSkillHubPackageTrust>>, { ok: true }>;
export type SkillHubTemplateTrust = {
  trustWarning?: string;
  riskAcknowledgementRequired: boolean;
  trustRecord: AcceptedTrust["trustInstallRecordFields"];
};

export async function listSkillHubTemplates(
  params: SkillHubFetchOptions & { limit?: number; category?: string; featured?: boolean } = {},
): Promise<SkillHubTemplateCatalogEntry[]> {
  const entries = new Map<string, SkillHubTemplateCatalogEntry>();
  const finish = () => {
    const result = [...entries.values()];
    return params.category && !params.featured ? result.toSorted(rankByInstalls) : result;
  };
  const seenCursors = new Set<string>();
  const requestedLimit =
    !params.category && params.limit && params.limit > 0 ? params.limit : undefined;
  let cursor: string | undefined;
  for (let page = 0; page < MAX_CATALOG_PAGES; page += 1) {
    const result = await listSkillHubPackages({
      ...params,
      family: "template",
      category: params.category,
      featured: params.featured,
      limit: Math.min(
        CATALOG_PAGE_SIZE,
        requestedLimit ? requestedLimit - entries.size : CATALOG_PAGE_SIZE,
      ),
      ...(cursor ? { cursor } : {}),
    });
    for (const entry of projectPublicEntries(result.items, params.baseUrl)) {
      entries.set(entry.packageName, entry);
      if (requestedLimit && entries.size >= requestedLimit) {
        return finish();
      }
    }
    if (result.nextCursor === null) {
      return finish();
    }
    if (!result.nextCursor || seenCursors.has(result.nextCursor)) {
      throw new SkillHubSourceError(
        "skillhub_catalog_cursor_invalid",
        "SkillHub returned a repeating catalog cursor.",
      );
    }
    seenCursors.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  throw new SkillHubSourceError(
    "skillhub_catalog_too_large",
    "SkillHub returned too many catalog pages for this request.",
  );
}

export async function readSkillHubTemplatesOverview(
  params: SkillHubTemplatesOverviewOptions = {},
): Promise<SkillHubTemplateCatalogOverview | undefined> {
  const result = await fetchSkillHubTemplatesOverview(params);
  if (isJsonObject(result) && result.complete === false) {
    return undefined;
  }
  if (
    !isJsonObject(result) ||
    result.complete !== true ||
    !Array.isArray(result.featured) ||
    !Array.isArray(result.sections) ||
    !result.sections.every(
      (section) =>
        isJsonObject(section) &&
        typeof section.category === "string" &&
        Array.isArray(section.items),
    )
  ) {
    throw new SkillHubSourceError(
      "skillhub_catalog_invalid",
      "SkillHub returned a malformed Template overview.",
    );
  }
  const { limit = 8, includeCategoryEntries } = params;
  return {
    featured: projectPublicEntries(result.featured, params.baseUrl).slice(0, limit),
    sections: result.sections.map(({ category, items }) => {
      const projected = projectPublicEntries(items, params.baseUrl);
      if (includeCategoryEntries !== true || result.completeCategoryEntries !== true) {
        return { category, entries: projected.toSorted(rankByInstalls).slice(0, limit) };
      }
      const unique = new Map(projected.map((entry) => [entry.packageName, entry]));
      const ranked = [...unique.values()].toSorted(rankByInstalls);
      return { category, entries: ranked.slice(0, limit), additionalEntries: ranked.slice(limit) };
    }),
  };
}

export async function searchSkillHubTemplates(
  params: SkillHubFetchOptions & { query: string; limit?: number; category?: string },
): Promise<SkillHubTemplateCatalogEntry[]> {
  const query = params.query.trim();
  if (!query) {
    return await listSkillHubTemplates(params);
  }
  const results = await searchSkillHubPackages({
    ...params,
    query,
    family: "template",
    category: params.category,
    limit: params.limit ?? CATALOG_PAGE_SIZE,
  });
  const entries = projectPublicEntries(
    results.map((result) => result.package),
    params.baseUrl,
  );
  return params.category ? entries.toSorted(rankByInstalls) : entries;
}

export async function readSkillHubTemplateDetail(
  params: SkillHubFetchOptions & { packageName: string; version?: string; includeScripts?: boolean },
): Promise<SkillHubTemplateCatalogDetail> {
  requireTemplateName(params.packageName);
  if (params.version !== undefined) {
    requireExactVersion(params.version);
  }
  const packagePromise = fetchSkillHubPackageDetail({ ...params, name: params.packageName }).then(
    (detail) => requirePublicTemplatePackage(detail, params.packageName),
  );
  const versionPromise =
    params.version !== undefined
      ? Promise.resolve(params.version)
      : packagePromise.then((pkg) => {
          if (!pkg.latestVersion) {
            throw new SkillHubSourceError(
              "skillhub_version_unavailable",
              "SkillHub has no published version.",
            );
          }
          requireExactVersion(pkg.latestVersion);
          return pkg.latestVersion;
        });
  const releasePromise = versionPromise.then((version) =>
    fetchSkillHubPackageVersion({ ...params, name: params.packageName, version }),
  );
  const securityPromise = versionPromise
    .then((version) =>
      fetchSkillHubPackageSecurity({ ...params, name: params.packageName, version }),
    )
    .catch(() => undefined);
  const downloadAbort = new AbortController();
  const downloadPromise = versionPromise.then((version) =>
    downloadSkillHubPackageArchive({
      ...params,
      signal: params.signal
        ? AbortSignal.any([params.signal, downloadAbort.signal])
        : downloadAbort.signal,
      name: params.packageName,
      version,
      artifact: "auropack",
      timeoutMs: params.timeoutMs ?? SKILLHUB_TIMEOUT_MS,
    }),
  );
  try {
    const [pkg, release, download, version] = await Promise.all([
      packagePromise,
      releasePromise,
      downloadPromise,
      versionPromise,
    ]);
    if (release.package?.name !== pkg.name || release.package.family !== "template") {
      throw new SkillHubSourceError(
        "skillhub_identity_mismatch",
        "SkillHub release identity changed.",
      );
    }
    if (!release.version || release.version.version !== version) {
      throw new SkillHubSourceError(
        "skillhub_version_unavailable",
        "SkillHub release identity changed.",
      );
    }
    const summary = parseTemplateManifestSummary(release.version.templateManifestSummary);
    const categories = Array.isArray(pkg.categories)
      ? pkg.categories.filter((category) => typeof category === "string" && category.length > 0)
      : [];
    const { contents } = await readSkillHubTemplateContents(
      {
        ...params,
        packageName: pkg.name,
        version,
      },
      undefined,
      {
        download,
        artifact: { package: release.package, version, artifact: release.version.artifact },
      },
    );
    const security = await securityPromise;
    return {
      ...projectCatalogEntry({ ...pkg, icon: release.version.icon }, params.baseUrl),
      version,
      agentId: summary.id,
      ...(summary.name ? { agentName: summary.name } : {}),
      ...(summary.description ? { agentDescription: summary.description } : {}),
      workspaceFiles: contents.instructions.length,
      skills: contents.skills.length,
      plugins: contents.integrations.filter((item) => item.kind === "plugin").length,
      mcpServers: contents.integrations.filter((item) => item.kind === "mcpServer").length,
      scheduledJobs: contents.automations.length,
      contents,
      ...(Number.isFinite(pkg.createdAt) ? { createdAtMs: Math.max(0, pkg.createdAt) } : {}),
      ...(categories.length ? { categories } : {}),
      ...(security?.package?.name === pkg.name && security.release?.version === version
        ? {
            security: {
              ...(security.verdict ? { verdict: security.verdict } : {}),
              auditUrl: security.securityAuditUrl,
            },
          }
        : {}),
    };
  } catch (error) {
    downloadAbort.abort(error);
    throw error;
  } finally {
    await downloadPromise.then(
      (download) => download.cleanup(),
      () => undefined,
    );
  }
}

export async function readSkillHubTemplatePreview(
  params: SkillHubFetchOptions &
    SkillHubCoordinate & {
      kind: SkillHubTemplateCatalogPreview["kind"];
      name: string;
    },
): Promise<SkillHubTemplateCatalogPreview> {
  requireTemplateName(params.packageName);
  requireExactVersion(params.version);
  const request = { ...params, name: params.packageName };
  const [detail, artifact] = await Promise.all([
    fetchSkillHubPackageDetail(request),
    fetchSkillHubPackageArtifact(request),
  ]);
  const pkg = requirePublicTemplatePackage(detail, params.packageName);
  const { preview } = await readSkillHubTemplateContents(
    { ...params, packageName: pkg.name },
    { kind: params.kind, name: params.name },
    { artifact },
  );
  if (!preview) {
    throw new SkillHubSourceError(
      "skillhub_preview_unavailable",
      "This item is not in the Template release.",
    );
  }
  return preview;
}

async function readPublicTemplate(params: Parameters<typeof readVerifiedArtifactSource>[0]) {
  const original = await readVerifiedArtifactSource(params);
  const { scripts, withheldSkillSources, withheldWorkspacePaths } =
    await separatePublicTemplateScripts(params.sourceRoot, original, "import");
  if (!withheldSkillSources.length && !withheldWorkspacePaths.length) {
    if (scripts.length) {
      original.source.scripts = scripts;
    }
    return original;
  }
  return readVerifiedArtifactSource({
    ...params,
    scripts,
    withheldWorkspacePaths,
    withheldSkillSources,
  });
}

async function readSkillHubTemplateContents(
  params: SkillHubFetchOptions & SkillHubCoordinate & { includeScripts?: boolean },
  requestedPreview: Pick<SkillHubTemplateCatalogPreview, "kind" | "name"> | undefined,
  prepared: {
    download?: SkillHubDownloadResult;
    artifact: TemplateArtifactResponse;
  },
): Promise<{
  contents: SkillHubTemplateCatalogDetail["contents"];
  preview?: SkillHubTemplateCatalogPreview;
}> {
  const expected = readExactTemplateArtifact(prepared.artifact, params);
  const download =
    prepared.download ??
    (await downloadSkillHubPackageArchive({
      name: params.packageName,
      version: params.version,
      artifact: "auropack",
      ...(params.baseUrl ? { baseUrl: params.baseUrl } : {}),
      ...(params.token ? { token: params.token } : {}),
      timeoutMs: params.timeoutMs ?? SKILLHUB_TIMEOUT_MS,
    }));
  try {
    assertSkillHubDownloadIntegrity(download, expected);
    const artifactByteLength = (await fs.stat(download.archivePath)).size;
    const extracted = await withExtractedArchiveRoot({
      archivePath: download.archivePath,
      tempDirPrefix: "aurotrone-template-catalog-",
      timeoutMs: params.timeoutMs ?? SKILLHUB_TIMEOUT_MS,
      rootMarkers: ["package.json", "AURO.md"],
      onExtracted: async (rootDir) => {
        const verified = await readPublicTemplate({
          sourceRoot: rootDir,
          packageName: params.packageName,
          version: params.version,
          artifactSha256: expected.sha256,
          artifactByteLength,
        });
        const manifest = verified.manifest;
        const instructions = [
          ...Object.entries(manifest.workspace.bootstrapFiles)
            .filter(([, declaration]) => Boolean(declaration))
            .map(([name, declaration]) => ({ name, source: declaration!.source })),
          ...manifest.workspace.files.map((file) => ({ name: file.path, source: file.source })),
        ];
        if (verified.packageBootstrap) {
          instructions.push({ name: "BOOTSTRAP.md", source: verified.packageBootstrap.sourcePath });
        }
        if (
          verified.templateMarkdownBody &&
          !instructions.some((file) => file.name === "SOUL.md")
        ) {
          instructions.push({ name: "SOUL.md", source: "AURO.md#body" });
        }
        const { skills, integrations } = projectTemplateCatalogDependencies(
          manifest,
          verified.snapshot.bundledSources,
        );
        let personalityMarkdown: string | undefined;
        const [describedInstructions, describedSkills] = requestedPreview
          ? [instructions, skills]
          : await Promise.all([
              Promise.all(
                instructions.map(async (instruction) => {
                  const preview = await readSkillHubCatalogExcerpt({
                    params,
                    requested: { kind: "instruction", name: instruction.name },
                    instructions,
                    skills,
                    verified,
                    rootDir,
                  });
                  const excerpt = toCatalogExcerpt(preview?.content);
                  if (
                    instruction.name === "SOUL.md" &&
                    preview &&
                    Buffer.byteLength(preview.content) <= MAX_TEMPLATE_INLINE_PERSONALITY_BYTES
                  ) {
                    personalityMarkdown = preview.content;
                  }
                  return { ...instruction, ...(excerpt ? { excerpt } : {}) };
                }),
              ),
              Promise.all(
                skills.map(async (skill) => {
                  const preview = await readSkillHubCatalogPreview({
                    params,
                    requested: { kind: "skill", name: skill.name },
                    instructions,
                    skills,
                    verified,
                    rootDir,
                  }).catch(() => undefined);
                  const excerpt = toCatalogExcerpt(
                    preview?.content ? stripFrontmatterBlock(preview.content) : undefined,
                  );
                  return { ...skill, ...(excerpt ? { excerpt } : {}) };
                }),
              ),
            ]);
        const preview = await readSkillHubCatalogPreview({
          params,
          requested: requestedPreview,
          instructions,
          skills,
          verified,
          rootDir,
        });
        return {
          ok: true as const,
          value: {
            contents: {
              ...(personalityMarkdown !== undefined ? { personalityMarkdown } : {}),
              ...(params.includeScripts && verified.source.scripts?.length
                ? { scripts: verified.source.scripts.map((s) => s.path) }
                : {}),
              instructions: describedInstructions,
              skills: describedSkills,
              integrations,
              automations: manifest.automations.map((job) => ({
                name: job.name || job.id,
                enabled: job.enabled ?? true,
                schedule: job.schedule.cron,
                timezone: job.schedule.timezone,
                message: job.message,
              })),
            },
            ...(preview ? { preview } : {}),
          },
        };
      },
    });
    if (!extracted.ok || !("value" in extracted)) {
      throw new SkillHubSourceError("skillhub_extract_failed", extracted.error);
    }
    return extracted.value;
  } finally {
    if (!prepared.download) {
      await download.cleanup();
    }
  }
}

type PersistSkillHubSource = () => Promise<ResolvedSkillHubSource>;

type SkillHubSourceRequest = SkillHubFetchOptions & {
  coordinate: { packageName: string; version?: string };
  mode: "preview" | "apply";
  acknowledgeSkillHubRisk?: boolean;
};

type FetchedSkillHubSource = {
  packageName: string;
  version: string;
  resolvedArtifact: ReturnType<typeof readExactTemplateArtifact>;
  trust: SkillHubTemplateTrust;
  download: SkillHubDownloadResult;
};

async function fetchSkillHubSource(params: SkillHubSourceRequest): Promise<FetchedSkillHubSource> {
  const requestedName = params.coordinate.packageName;
  requireTemplateName(requestedName);
  if (params.coordinate.version !== undefined) {
    requireExactVersion(params.coordinate.version);
  }
  const [detail, exactArtifact] = await measureTemplateAddStage("source.metadata", () =>
    Promise.all([
      measureTemplateAddStage("source.metadata.detail", () =>
        fetchSkillHubPackageDetail({ ...params, name: requestedName }),
      ),
      params.coordinate.version === undefined
        ? Promise.resolve(undefined)
        : fetchSkillHubPackageArtifact({
            ...params,
            name: requestedName,
            version: params.coordinate.version,
          }),
    ]),
  );

  const pkg = requirePublicTemplatePackage(detail, requestedName);
  const packageName = pkg.name;
  const version = params.coordinate.version ?? pkg.latestVersion;
  if (!version) {
    throw new SkillHubSourceError(
      "skillhub_version_unavailable",
      "SkillHub has no published version.",
    );
  }
  requireExactVersion(version);
  const artifact =
    exactArtifact ?? (await fetchSkillHubPackageArtifact({ ...params, name: packageName, version }));
  const resolvedArtifact = readExactTemplateArtifact(artifact, { packageName, version });
  const trust = await measureTemplateAddStage("source.trust", () =>
    checkSkillHubPackageTrust({
      subject: { kind: "template", packageName },
      version,
      expectedTemplateArtifact: {
        sha256: resolvedArtifact.sha256,
        npmIntegrity: resolvedArtifact.npmIntegrity,
        ...(resolvedArtifact.npmShasum !== undefined
          ? { npmShasum: resolvedArtifact.npmShasum }
          : {}),
      },
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs,
    }),
  );
  if (!trust.ok) {
    throw new SkillHubSourceError(trust.code ?? "skillhub_trust_failed", trust.error, trust.warning);
  }
  const riskAcknowledgementRequired =
    trust.trustInstallRecordFields.skillhubTrustDisposition === "review-required";
  if (params.mode === "apply" && riskAcknowledgementRequired && !params.acknowledgeSkillHubRisk) {
    throw new SkillHubSourceError(
      "skillhub_risk_acknowledgement_required",
      "Explicit acknowledgement is required for this SkillHub release.",
      trust.warning,
    );
  }
  const download = await measureTemplateAddStage("source.download", () =>
    downloadSkillHubPackageArchive({
      name: packageName,
      version,
      artifact: "auropack",
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs ?? SKILLHUB_TIMEOUT_MS,
      ...(params.signal ? { signal: params.signal } : {}),
    }),
  );
  return {
    packageName,
    version,
    resolvedArtifact,
    trust: {
      ...(trust.warning ? { trustWarning: trust.warning } : {}),
      riskAcknowledgementRequired,
      trustRecord: trust.trustInstallRecordFields,
    },
    download,
  };
}

export type PrefetchedSkillHubSource = {
  claim: () => Promise<FetchedSkillHubSource>;
  discard: () => Promise<void>;
};

export function prefetchSkillHubSource(params: SkillHubSourceRequest): PrefetchedSkillHubSource {
  const abort = new AbortController();
  const fetched = fetchSkillHubSource({
    ...params,
    signal: params.signal ? AbortSignal.any([params.signal, abort.signal]) : abort.signal,
  });
  fetched.catch(() => undefined);
  let claimed = false;
  return {
    claim: () => {
      claimed = true;
      return fetched;
    },
    discard: async () => {
      if (claimed) {
        return;
      }
      claimed = true;
      abort.abort();
      await fetched.then(
        (source) => source.download.cleanup(),
        () => undefined,
      );
    },
  };
}

export async function withResolvedSkillHubSource<T>(
  params: SkillHubSourceRequest & {
    stateDir?: string;
    prefetched?: PrefetchedSkillHubSource;
    run: (
      source: ResolvedSkillHubSource,
      trust: SkillHubTemplateTrust,
      persistSource: PersistSkillHubSource,
    ) => Promise<T>;
  },
): Promise<{ value: T } & SkillHubTemplateTrust> {
  const {
    packageName,
    version,
    resolvedArtifact,
    trust: trustProjection,
    download,
  } = await (params.prefetched ? params.prefetched.claim() : fetchSkillHubSource(params));
  const expectedSha256 = resolvedArtifact.sha256;
  try {
    assertSkillHubDownloadIntegrity(download, resolvedArtifact);
    const artifactByteLength = (await fs.stat(download.archivePath)).size;
    using extraction = startTemplateAddStage("source.extract");
    const extracted = await withExtractedArchiveRoot({
      archivePath: download.archivePath,
      tempDirPrefix: "aurotrone-template-source-",
      timeoutMs: params.timeoutMs ?? SKILLHUB_TIMEOUT_MS,
      rootMarkers: ["package.json", "AURO.md"],
      onExtracted: async (rootDir) => {
        extraction.end("ok");
        const artifactSource = await measureTemplateAddStage("source.verify", () =>
          readPublicTemplate({
            sourceRoot: rootDir,
            packageName,
            version,
            artifactSha256: expectedSha256,
            artifactByteLength,
          }),
        );
        if (
          params.baseUrl !== undefined &&
          resolveSkillHubBaseUrl(params.baseUrl) !== resolveSkillHubBaseUrl() &&
          templateDependencyInventory(artifactSource.manifest).length > 0
        ) {
          throw new SkillHubSourceError(
            "skillhub_registry_mismatch",
            "SkillHub Template dependencies require the configured registry.",
          );
        }
        let persistedSource: Promise<ResolvedSkillHubSource> | undefined;
        const persistSource: PersistSkillHubSource = async () => {
          if (params.mode !== "apply") {
            throw new SkillHubSourceError(
              "skillhub_preview_persistence_forbidden",
              "A SkillHub preview cannot persist package content.",
            );
          }
          persistedSource ??= (async () => {
            const sourceRoot = await measureTemplateAddStage("source.persist", () =>
              persistExtractedSource({
                rootDir,
                hasScripts: Boolean(artifactSource.source.scripts),
                archivePath: download.archivePath,
                artifactSha256: expectedSha256,
                artifactByteLength,
                stateDir: params.stateDir,
              }),
            );
            return await measureTemplateAddStage("source.verify", () =>
              readVerifiedArtifactSource({
                sourceRoot,
                scripts: artifactSource.source.scripts,
                withheldWorkspacePaths: artifactSource.source.withheldWorkspacePaths,
                withheldSkillSources: artifactSource.source.withheldSkillSources,
                packageName,
                version,
                artifactSha256: expectedSha256,
                artifactByteLength,
              }),
            );
          })();
          return await persistedSource;
        };
        return {
          ok: true as const,
          value: await params.run(artifactSource, trustProjection, persistSource),
        };
      },
    });
    if (!extracted.ok || !("value" in extracted)) {
      throw new SkillHubSourceError("skillhub_extract_failed", extracted.error);
    }
    return { value: extracted.value, ...trustProjection };
  } finally {
    await download.cleanup();
  }
}

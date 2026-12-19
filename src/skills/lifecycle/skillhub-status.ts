import fsSync from "node:fs";
import path from "node:path";
import { openRootFileSync, readFileDescriptorBoundedSync } from "../../infra/boundary-file-read.js";
import { resolveSkillHubBaseUrl } from "../../infra/skillhub-client.js";
import {
  SKILLHUB_SKILLS_SH_TRUST_STATE,
  SKILLHUB_SKILLS_SH_REF_PREFIX,
  searchSkillHubSkills,
  type SkillHubSkillSearchResult,
} from "../../infra/skillhub-skills.js";
import { formatErrorMessage } from "../../infra/errors.js";
import { pathExists } from "../../infra/fs-safe.js";
import {
  describeSkillHubSkillRefMismatch,
  normalizeDownloadedArtifactLock,
  normalizeOptionalStringValue,
  normalizeSkillFileLock,
  normalizeStoredRegistry,
  parseRequestedSkillHubSkillRef,
  readSkillHubSkillOriginStatusSync,
  readSkillHubSkillOriginStrict,
  readSkillHubSkillOrigin,
  readSkillHubSkillsLockfile,
  readSkillHubSkillsLockfileStatusSync,
  type SkillHubSkillsLockfileStatusRead,
  resolveWorkspaceSkillHubSkills,
} from "./skillhub-store.js";
import {
  normalizeTrackedSkillSlug,
  resolveWorkspaceSkillInstallDir,
  validateRequestedSkillSlug,
} from "./install-paths.js";
import type {
  WorkspaceSkillLifecycle,
  SkillHubSkillStatusLink,
  LocalSkillCardStatus,
  SkillHubSkillVerificationSelector,
  SkillHubSkillVerificationTargetResult,
  SkillHubSkillInstallPreflightResult,
  TrackedUpdateTarget,
} from "./workspace-types.js";

export type { SkillHubSkillInstallPreflightResult } from "./workspace-types.js";

const LOCAL_SKILL_CARD_FILENAME = "skill-card.md";
const LOCAL_SKILL_CARD_MAX_BYTES = 256 * 1024;

type LocalSkillCardRead = LocalSkillCardStatus & { content?: string };

function readRealPathSync(candidate: string): string | undefined {
  try {
    return fsSync.realpathSync.native(candidate);
  } catch {
    return undefined;
  }
}

function invalidLink(
  reason: string,
  details: Omit<Extract<SkillHubSkillStatusLink, { valid: false }>, "status" | "valid" | "reason">,
): SkillHubSkillStatusLink {
  return { status: "invalid", valid: false, reason, ...details };
}

export function resolveSkillHubSkillStatusLinkSync(params: {
  workspaceDir: string;
  skillDir: string;
  skillKey: string;
  lockRead?: SkillHubSkillsLockfileStatusRead;
  lockfileScope?: "workspace" | "managed";
}): SkillHubSkillStatusLink | undefined {
  const originRead = readSkillHubSkillOriginStatusSync(params.skillDir);
  const lockRead = params.lockRead ?? readSkillHubSkillsLockfileStatusSync(params.workspaceDir);
  const lockfileLabel = `${params.lockfileScope ?? "workspace"} SkillHub lockfile`;
  if (originRead.kind === "missing") {
    let trackedSlug: string;
    try {
      trackedSlug = normalizeTrackedSkillSlug(params.skillKey);
    } catch {
      return undefined;
    }
    const locked = lockRead.kind === "found" ? lockRead.lock.skills[trackedSlug] : undefined;
    if (!locked) {
      return undefined;
    }
    return invalidLink(
      `Skill "${trackedSlug}" is tracked by the ${lockfileLabel} but is missing local SkillHub origin metadata.`,
      {
        slug: trackedSlug,
        installedVersion: locked.version,
        installedAt: locked.installedAt,
        registry: normalizeStoredRegistry(locked.registry ?? resolveSkillHubBaseUrl()),
        lockPath: lockRead.kind === "found" ? lockRead.path : undefined,
      },
    );
  }
  if (originRead.kind === "malformed") {
    return invalidLink(
      `Malformed SkillHub origin metadata at ${originRead.path}: ${originRead.error}`,
      {
        originPath: originRead.path,
        lockPath: lockRead.kind === "found" ? lockRead.path : undefined,
      },
    );
  }

  const originDetails = {
    registry: originRead.origin.registry,
    installedVersion: originRead.origin.installedVersion,
    installedAt: originRead.origin.installedAt,
    originPath: originRead.path,
  };
  let trackedSlug: string;
  try {
    trackedSlug = normalizeTrackedSkillSlug(originRead.origin.slug);
  } catch (err) {
    return invalidLink(
      `Invalid SkillHub origin slug "${originRead.origin.slug}": ${formatErrorMessage(err)}`,
      {
        ...originDetails,
        slug: originRead.origin.slug,
        lockPath: lockRead.kind === "found" ? lockRead.path : undefined,
      },
    );
  }

  const invalid = (reason: string, registry = originDetails.registry) =>
    invalidLink(reason, {
      ...originDetails,
      registry,
      slug: trackedSlug,
      ...(lockRead.kind === "missing" ? {} : { lockPath: lockRead.path }),
    });
  if (lockRead.kind === "missing") {
    return invalid(
      `Skill "${trackedSlug}" has SkillHub origin metadata but is not tracked by the ${lockfileLabel}.`,
    );
  }
  if (lockRead.kind === "malformed") {
    return invalid(`Malformed ${lockfileLabel} at ${lockRead.path}: ${lockRead.error}`);
  }
  const locked = lockRead.lock.skills[trackedSlug];
  if (!locked) {
    return invalid(
      `Skill "${trackedSlug}" has SkillHub origin metadata but is not tracked by the ${lockfileLabel}.`,
    );
  }
  const expectedSkillDir = readRealPathSync(
    resolveWorkspaceSkillInstallDir(params.workspaceDir, trackedSlug),
  );
  if (!expectedSkillDir || readRealPathSync(params.skillDir) !== expectedSkillDir) {
    return invalid(
      `Skill "${trackedSlug}" SkillHub origin metadata is not in the expected SkillHub install directory.`,
    );
  }
  const originRegistry = originRead.origin.registry;
  const lockedRegistry =
    locked.registry === undefined ? originRegistry : normalizeStoredRegistry(locked.registry);
  const sourceUrl = normalizeOptionalStringValue(locked.sourceUrl);
  const ownerHandle = normalizeOptionalStringValue(locked.ownerHandle);
  const requestedReference = normalizeOptionalStringValue(locked.requestedReference);
  const trustState =
    locked.trustState === SKILLHUB_SKILLS_SH_TRUST_STATE ? SKILLHUB_SKILLS_SH_TRUST_STATE : undefined;
  const artifact = normalizeDownloadedArtifactLock(locked.artifact);
  const skillFile = normalizeSkillFileLock(locked.skillFile);
  const fileTreeSha256 = normalizeOptionalStringValue(locked.fileTreeSha256);
  const provenanceMatches =
    originRead.origin.ownerHandle === ownerHandle &&
    originRead.origin.requestedReference === requestedReference &&
    originRead.origin.trustState === trustState &&
    originRead.origin.sourceUrl === sourceUrl &&
    originRead.origin.artifact?.kind === artifact?.kind &&
    originRead.origin.artifact?.sha256 === artifact?.sha256 &&
    originRead.origin.artifact?.integrity === artifact?.integrity &&
    originRead.origin.skillFile?.path === skillFile?.path &&
    originRead.origin.skillFile?.sha256 === skillFile?.sha256 &&
    originRead.origin.fileTreeSha256 === fileTreeSha256;
  if (
    locked.version !== originRead.origin.installedVersion ||
    locked.installedAt !== originRead.origin.installedAt ||
    lockedRegistry !== originRegistry ||
    !provenanceMatches
  ) {
    return invalid(
      `Skill "${trackedSlug}" SkillHub origin metadata does not match the ${lockfileLabel}.`,
      lockedRegistry,
    );
  }
  const { version: _version, ...origin } = originRead.origin;
  return {
    ...origin,
    status: "linked",
    valid: true,
    registry: lockedRegistry,
    slug: trackedSlug,
    originPath: originRead.path,
    lockPath: lockRead.path,
  };
}

export function readLocalSkillCardSync(
  skillDir: string,
  includeContent = false,
): LocalSkillCardRead | undefined {
  const cardPath = path.join(skillDir, LOCAL_SKILL_CARD_FILENAME);
  let fd: number | undefined;
  try {
    const opened = openRootFileSync({
      absolutePath: cardPath,
      rootPath: skillDir,
      boundaryLabel: "skill directory",
      maxBytes: LOCAL_SKILL_CARD_MAX_BYTES,
      rejectHardlinks: false,
    });
    if (!opened.ok) {
      return undefined;
    }
    fd = opened.fd;
    const result: LocalSkillCardRead = {
      present: true,
      path: cardPath,
      sizeBytes: opened.stat.size,
    };
    if (includeContent) {
      result.content = readFileDescriptorBoundedSync(fd, LOCAL_SKILL_CARD_MAX_BYTES).toString(
        "utf8",
      );
    }
    return result;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) {
      try {
        fsSync.closeSync(fd);
      } catch {}
    }
  }
}

export function readLocalSkillCardContentSync(skillDir: string): string | undefined {
  return readLocalSkillCardSync(skillDir, true)?.content;
}

export async function searchSkillsFromSkillHub(params: {
  query?: string;
  limit?: number;
  signal?: AbortSignal;
}): Promise<SkillHubSkillSearchResult[]> {
  return await searchSkillHubSkills({
    query: params.query?.trim() ?? "",
    limit: params.limit,
    signal: params.signal,
  });
}

export async function resolveSkillHubSkillVerificationTarget(
  params: Parameters<WorkspaceSkillLifecycle["resolveSkillHubSkillVerificationTarget"]>[0],
): Promise<SkillHubSkillVerificationTargetResult> {
  try {
    const tracking = resolveWorkspaceSkillHubSkills(params.workspaceDir);
    if (tracking) {
      return await tracking.resolveSkillHubSkillVerificationTarget({
        ...params,
        baseUrl: resolveSkillHubBaseUrl(params.baseUrl),
      });
    }
    const version = normalizeOptionalStringValue(params.version);
    const tag = normalizeOptionalStringValue(params.tag);
    if (version && tag) {
      return { ok: false, error: "Use either --version or --tag." };
    }
    const requestedRef = parseRequestedSkillHubSkillRef(params.slug);
    if (requestedRef.requestedReference && (version || tag)) {
      return {
        ok: false,
        error: "--version and --tag are not supported for skills-sh references.",
      };
    }
    const trackedSlug = requestedRef.slug;
    const skillDir = resolveWorkspaceSkillInstallDir(params.workspaceDir, trackedSlug);
    const originRead = await readSkillHubSkillOriginStrict(skillDir);
    if (originRead.kind === "malformed") {
      return {
        ok: false,
        error: `Malformed SkillHub origin metadata at ${originRead.path}: ${originRead.error}`,
      };
    }

    if (originRead.kind === "found") {
      const locked = (await readSkillHubSkillsLockfile(params.workspaceDir)).skills[trackedSlug];
      if (!locked) {
        return {
          ok: false,
          error: `Skill "${trackedSlug}" has SkillHub origin metadata but is not tracked by the workspace SkillHub lockfile. Reinstall it from SkillHub before verifying it as an installed SkillHub skill.`,
        };
      }
      const originSlug = normalizeTrackedSkillSlug(originRead.origin.slug);
      if (originSlug !== trackedSlug) {
        return {
          ok: false,
          error: `Skill "${trackedSlug}" has SkillHub origin metadata for "${originRead.origin.slug}". Reinstall it from SkillHub before verifying it as an installed SkillHub skill.`,
        };
      }
      const originRegistry = originRead.origin.registry;
      const lockedRegistry =
        locked.registry === undefined ? originRegistry : normalizeStoredRegistry(locked.registry);
      const ownerHandle = normalizeOptionalStringValue(locked.ownerHandle);
      const requestedReference = normalizeOptionalStringValue(locked.requestedReference);
      const trustState =
        locked.trustState === SKILLHUB_SKILLS_SH_TRUST_STATE
          ? SKILLHUB_SKILLS_SH_TRUST_STATE
          : undefined;
      if (
        locked.version !== originRead.origin.installedVersion ||
        locked.installedAt !== originRead.origin.installedAt ||
        lockedRegistry !== originRegistry ||
        originRead.origin.ownerHandle !== ownerHandle ||
        originRead.origin.requestedReference !== requestedReference ||
        originRead.origin.trustState !== trustState
      ) {
        return {
          ok: false,
          error: `Skill "${trackedSlug}" SkillHub origin metadata does not match the workspace SkillHub lockfile. Reinstall it from SkillHub before verifying it as an installed SkillHub skill.`,
        };
      }
      if (requestedReference && (version || tag)) {
        return {
          ok: false,
          error: "--version and --tag are not supported for skills-sh references.",
        };
      }
      const mismatch = describeSkillHubSkillRefMismatch(requestedRef, {
        ownerHandle,
        requestedReference,
      });
      if (mismatch) {
        return { ok: false, error: mismatch };
      }
      const selector: SkillHubSkillVerificationSelector = version
        ? "version"
        : tag
          ? "tag"
          : "installed-version";
      const verificationVersion = requestedReference
        ? undefined
        : (version ?? (tag ? undefined : locked.version));
      return {
        ok: true,
        slug: trackedSlug,
        ...(ownerHandle ? { ownerHandle } : {}),
        ...(requestedReference ? { requestedReference } : {}),
        ...(trustState ? { trustState } : {}),
        baseUrl: lockedRegistry,
        version: verificationVersion,
        tag: requestedReference ? undefined : tag,
        resolution: {
          source: "installed",
          selector,
          registry: lockedRegistry,
          skillDir,
          installedVersion: locked.version,
        },
      };
    }

    const lockRead = readSkillHubSkillsLockfileStatusSync(params.workspaceDir);
    if (lockRead.kind === "malformed") {
      return {
        ok: false,
        error: `Malformed workspace SkillHub lockfile at ${lockRead.path}: ${lockRead.error}`,
      };
    }
    if (lockRead.kind === "found" && lockRead.lock.skills[trackedSlug]) {
      return {
        ok: false,
        error: `Skill "${trackedSlug}" is tracked by the workspace SkillHub lockfile but is missing SkillHub origin metadata. Reinstall it from SkillHub before verifying it as an installed SkillHub skill.`,
      };
    }
    const registry = resolveSkillHubBaseUrl(params.baseUrl);
    const selector: SkillHubSkillVerificationSelector = version ? "version" : tag ? "tag" : "latest";
    return {
      ok: true,
      ...requestedRef,
      baseUrl: registry,
      version,
      tag,
      resolution: {
        source: "registry",
        selector,
        registry,
        skillDir: undefined,
        installedVersion: undefined,
      },
    };
  } catch (err) {
    return { ok: false, error: formatErrorMessage(err) };
  }
}

export async function preflightSkillOwnerState(
  params: Parameters<WorkspaceSkillLifecycle["preflightSkillOwnerState"]>[0],
): Promise<SkillHubSkillInstallPreflightResult> {
  const targetDir = resolveWorkspaceSkillInstallDir(params.workspaceDir, params.requested.slug);
  if (!(await pathExists(targetDir))) {
    return { ok: true, action: "install", integrity: params.integrity };
  }
  const status = resolveSkillHubSkillStatusLinkSync({
    workspaceDir: params.workspaceDir,
    skillDir: targetDir,
    skillKey: params.requested.slug,
  });
  if (
    status?.status === "linked" &&
    status.installedVersion === params.version &&
    status.ownerHandle === params.requested.ownerHandle &&
    status.artifact?.integrity === params.integrity
  ) {
    return { ok: true, action: "reuse", integrity: params.integrity };
  }
  return {
    ok: false,
    code: "skill_version_conflict",
    error: `Skill ${params.requestedLabel}@${params.version} conflicts with the existing workspace skill at ${targetDir}.`,
  };
}

export async function resolveRequestedUpdateSlug(
  params: Parameters<WorkspaceSkillLifecycle["resolveRequestedUpdateSlug"]>[0],
): Promise<string> {
  const requested = params.requestedSlug.trim();
  const requestedRef =
    requested.startsWith("@") || requested.startsWith(SKILLHUB_SKILLS_SH_REF_PREFIX)
      ? parseRequestedSkillHubSkillRef(requested)
      : { slug: normalizeTrackedSkillSlug(requested) };
  const trackedSlug = requestedRef.slug;
  const trackedOrigin = await readSkillHubSkillOrigin(
    resolveWorkspaceSkillInstallDir(params.workspaceDir, trackedSlug),
  );
  const trackedLockEntry = params.lock.skills[trackedSlug];
  if (!trackedOrigin && !trackedLockEntry) {
    return validateRequestedSkillSlug(requestedRef.slug);
  }
  const mismatch = describeSkillHubSkillRefMismatch(requestedRef, {
    ownerHandle: trackedOrigin?.ownerHandle ?? trackedLockEntry?.ownerHandle,
    requestedReference: trackedOrigin?.requestedReference ?? trackedLockEntry?.requestedReference,
  });
  if (mismatch) {
    throw new Error(mismatch);
  }
  return trackedSlug;
}

export async function resolveTrackedUpdateTarget(
  params: Parameters<WorkspaceSkillLifecycle["resolveTrackedUpdateTarget"]>[0],
): Promise<TrackedUpdateTarget> {
  const origin = await readSkillHubSkillOrigin(
    resolveWorkspaceSkillInstallDir(params.workspaceDir, params.slug),
  );
  const lockEntry = params.lock.skills[params.slug];
  if (!origin && !lockEntry) {
    return {
      ok: false,
      slug: params.slug,
      error: `Skill "${params.slug}" is not tracked as a SkillHub install.`,
    };
  }
  const ownerHandle = origin?.ownerHandle ?? lockEntry?.ownerHandle;
  const requestedReference = origin?.requestedReference ?? lockEntry?.requestedReference;
  const trustState = origin?.trustState ?? lockEntry?.trustState;
  return {
    ok: true,
    slug: params.slug,
    ...(ownerHandle ? { ownerHandle } : {}),
    ...(requestedReference ? { requestedReference } : {}),
    ...(trustState ? { trustState } : {}),
    baseUrl: origin?.registry ?? params.baseUrl,
    previousVersion: origin?.installedVersion ?? lockEntry?.version ?? null,
  };
}

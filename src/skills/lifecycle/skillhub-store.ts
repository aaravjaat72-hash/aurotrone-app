import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { replaceFileAtomic } from "@aurotrone/fs-safe/atomic";
import { hasNonEmptyString, stableStringify } from "@aurotrone/normalization-core";
import { normalizeOptionalString as normalizeOptionalStringValue } from "@aurotrone/normalization-core/string-coerce";
import {
  getAgentWorkspaceAccess,
  WorkspaceAccessUnavailableError,
} from "../../agents/workspace-access.js";
import {
  SKILLHUB_SKILLS_SH_REF_PREFIX,
  SKILLHUB_SKILLS_SH_TRUST_STATE,
  type SkillHubSkillsShTrustState,
} from "../../infra/skillhub-skills.js";
import { sha256Hex } from "../../infra/crypto-digest.js";
import { formatErrorMessage, hasErrnoCode } from "../../infra/errors.js";
import { pathExists, statRegularFile } from "../../infra/fs-safe.js";
import {
  JsonFileReadError,
  readJson,
  readJsonIfExists,
  tryReadJson,
  writeJson,
} from "../../infra/json-files.js";
import {
  normalizeTrackedSkillSlug,
  resolveWorkspaceSkillInstallDir,
  validateRequestedSkillSlug,
} from "./install-paths.js";
import { digestSkillHubSkillTree } from "./skill-tree-digest.js";
import type {
  WorkspaceSkillLifecycle,
  SkillHubSkillDownloadedArtifactLock,
  SkillHubSkillFileLock,
  SkillHubSkillOrigin,
  SkillHubSkillLockEntry,
  SkillHubSkillsLockfile,
  SkillHubSkillRef,
} from "./workspace-types.js";

export type {
  SkillHubSkillDownloadedArtifactLock,
  SkillHubSkillFileLock,
  SkillHubSkillVerificationLock,
  SkillHubSkillsLockfile,
  SkillHubSkillRef,
} from "./workspace-types.js";

export { normalizeOptionalStringValue };

export const SKILLHUB_SKILL_ARCHIVE_ROOT_MARKERS = [
  "SKILL.md",
  "skill.md",
  "skills.md",
  "SKILL.MD",
] as const;

const DOT_DIR = ".skillhub";
const SKILLHUB_OWNER_HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,38}[a-z0-9])?$/;
const GITHUB_OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const GITHUB_REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

export type SkillHubSkillsLockfileStatusRead =
  | { kind: "found"; lock: SkillHubSkillsLockfile; path: string }
  | { kind: "missing" }
  | { kind: "malformed"; path: string; error: string };

type StrictOriginReadResult =
  | { kind: "found"; origin: SkillHubSkillOrigin; path: string }
  | { kind: "missing" }
  | { kind: "malformed"; path: string; error: string };

function normalizeSkillHubOwnerHandle(raw: string): string {
  const ownerHandle = raw.trim().toLowerCase();
  if (!SKILLHUB_OWNER_HANDLE_PATTERN.test(ownerHandle)) {
    throw new Error(`Invalid SkillHub owner handle: ${raw}`);
  }
  return ownerHandle;
}

export function parseRequestedSkillHubSkillRef(raw: string): SkillHubSkillRef {
  const value = raw.trim();
  if (value.startsWith("skills-sh/")) {
    throw new Error(`Invalid skills.sh skill reference: ${raw}`);
  }
  if (value.startsWith(SKILLHUB_SKILLS_SH_REF_PREFIX)) {
    const parts = value.slice(SKILLHUB_SKILLS_SH_REF_PREFIX.length).split("/");
    if (parts.length !== 3) {
      throw new Error(`Invalid skills.sh skill reference: ${raw}`);
    }
    const [owner, repo, slug] = parts;
    if (
      !owner ||
      !repo ||
      !slug ||
      !GITHUB_OWNER_PATTERN.test(owner) ||
      !GITHUB_REPO_PATTERN.test(repo) ||
      repo === "." ||
      repo === ".."
    ) {
      throw new Error(`Invalid skills.sh skill reference: ${raw}`);
    }
    return {
      slug: validateRequestedSkillSlug(slug),
      requestedReference: value,
      trustState: SKILLHUB_SKILLS_SH_TRUST_STATE,
    };
  }
  if (!value.startsWith("@")) {
    return { slug: validateRequestedSkillSlug(value) };
  }
  const parts = value.slice(1).split("/");
  if (parts.length !== 2) {
    throw new Error(`Invalid SkillHub skill reference: ${raw}`);
  }
  const [owner, slug] = parts;
  if (!owner || !slug) {
    throw new Error(`Invalid SkillHub skill reference: ${raw}`);
  }
  return {
    ownerHandle: normalizeSkillHubOwnerHandle(owner),
    slug: validateRequestedSkillSlug(slug),
  };
}

export function formatSkillHubSkillRef(ref: SkillHubSkillRef): string {
  return ref.ownerHandle ? `@${ref.ownerHandle}/${ref.slug}` : ref.slug;
}

export function describeSkillHubSkillRefMismatch(
  requested: SkillHubSkillRef,
  tracked: Pick<SkillHubSkillRef, "ownerHandle" | "requestedReference">,
): string | undefined {
  const { slug } = requested;
  if (requested.ownerHandle && tracked.ownerHandle !== requested.ownerHandle) {
    const trackedRef = formatSkillHubSkillRef({ slug, ownerHandle: tracked.ownerHandle });
    return `Skill "${slug}" is tracked as ${trackedRef}, not @${requested.ownerHandle}/${slug}.`;
  }
  if (requested.requestedReference && tracked.requestedReference !== requested.requestedReference) {
    return `Skill "${slug}" is not tracked from ${requested.requestedReference}.`;
  }
  return undefined;
}

export function normalizeStoredRegistry(registry: string): string {
  const trimmed = registry.trim();
  return trimmed.replace(/\/+$/, "") || trimmed;
}

export function normalizeGitHubCommitSegment(raw: unknown): string | undefined {
  const commit = normalizeOptionalStringValue(raw);
  return commit && /^[0-9a-f]{40}$/i.test(commit) ? commit : undefined;
}

export function normalizeDownloadedArtifactLock(
  raw: unknown,
): SkillHubSkillDownloadedArtifactLock | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const candidate = raw as Partial<SkillHubSkillDownloadedArtifactLock>;
  if (
    (candidate.kind === "archive" || candidate.kind === "auropack") &&
    hasNonEmptyString(candidate.sha256) &&
    hasNonEmptyString(candidate.integrity)
  ) {
    return { kind: candidate.kind, sha256: candidate.sha256, integrity: candidate.integrity };
  }
  return undefined;
}

export function normalizeSkillFileLock(raw: unknown): SkillHubSkillFileLock | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const candidate = raw as Partial<SkillHubSkillFileLock>;
  return hasNonEmptyString(candidate.path) && hasNonEmptyString(candidate.sha256)
    ? { path: candidate.path, sha256: candidate.sha256 }
    : undefined;
}

function normalizeSkillHubSkillOrigin(
  raw: Partial<SkillHubSkillOrigin> | null,
): SkillHubSkillOrigin | null {
  if (
    raw?.version !== 1 ||
    !hasNonEmptyString(raw.registry) ||
    !hasNonEmptyString(raw.slug) ||
    !hasNonEmptyString(raw.installedVersion) ||
    typeof raw.installedAt !== "number"
  ) {
    return null;
  }
  const sourceUrl = normalizeOptionalStringValue(raw.sourceUrl);
  const ownerHandleRaw = normalizeOptionalStringValue(raw.ownerHandle);
  let ownerHandle: string | undefined;
  if (ownerHandleRaw) {
    try {
      ownerHandle = normalizeSkillHubOwnerHandle(ownerHandleRaw);
    } catch {
      return null;
    }
  }
  const requestedReferenceRaw = normalizeOptionalStringValue(raw.requestedReference);
  let requestedReference: string | undefined;
  let trustState: SkillHubSkillsShTrustState | undefined;
  if (requestedReferenceRaw) {
    try {
      const parsed = parseRequestedSkillHubSkillRef(requestedReferenceRaw);
      if (!parsed.requestedReference || parsed.slug !== raw.slug) {
        return null;
      }
      requestedReference = parsed.requestedReference;
      const rawTrustState = normalizeOptionalStringValue(raw.trustState);
      if (rawTrustState !== SKILLHUB_SKILLS_SH_TRUST_STATE) {
        return null;
      }
      trustState = SKILLHUB_SKILLS_SH_TRUST_STATE;
    } catch {
      return null;
    }
  } else if (raw.trustState !== undefined) {
    return null;
  }
  const artifact = normalizeDownloadedArtifactLock(raw.artifact);
  const skillFile = normalizeSkillFileLock(raw.skillFile);
  const fileTreeSha256 = normalizeOptionalStringValue(raw.fileTreeSha256);
  return {
    version: 1,
    registry: normalizeStoredRegistry(raw.registry),
    slug: raw.slug,
    ...(ownerHandle ? { ownerHandle } : {}),
    ...(requestedReference ? { requestedReference } : {}),
    ...(trustState ? { trustState } : {}),
    installedVersion: raw.installedVersion,
    installedAt: raw.installedAt,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(artifact ? { artifact } : {}),
    ...(skillFile ? { skillFile } : {}),
    ...(fileTreeSha256 ? { fileTreeSha256 } : {}),
  };
}

function parseSkillHubSkillsLockfile(
  raw: Partial<SkillHubSkillsLockfile> | null,
): SkillHubSkillsLockfile {
  if (raw?.version !== 1 || !raw.skills || typeof raw.skills !== "object") {
    throw new Error("expected version 1 lockfile with skills");
  }
  return { version: 1, skills: raw.skills };
}

export async function readSkillHubSkillsLockfile(
  workspaceDir: Parameters<WorkspaceSkillLifecycle["readSkillHubSkillsLockfile"]>[0],
): Promise<SkillHubSkillsLockfile> {
  const candidate = path.join(workspaceDir, DOT_DIR, "lock.json");
  try {
    if (!(await statRegularFile(candidate).catch(() => undefined))?.missing) {
      return parseSkillHubSkillsLockfile(await readJson<Partial<SkillHubSkillsLockfile>>(candidate));
    }
  } catch (err) {
    if (!(err instanceof JsonFileReadError && hasErrnoCode(err.cause, "ENOENT"))) {
      throw new Error(
        `Malformed workspace SkillHub lockfile at ${candidate}: ${formatErrorMessage(err)}. Repair or restore it before retrying.`,
        { cause: err },
      );
    }
  }
  return { version: 1, skills: {} };
}

async function writeSkillHubTrackingJson(
  filePath: string,
  value: SkillHubSkillsLockfile | SkillHubSkillOrigin,
  assertCurrent?: () => void,
  onDestinationState?: () => void,
): Promise<void> {
  assertCurrent?.();
  await replaceFileAtomic({
    allowDrvfsRenameRecovery: true,
    filePath,
    content: `${JSON.stringify(value, null, 2)}\n`,
    mode: 0o600,
    dirMode: 0o777 & ~process.umask(),
    copyFallbackOnPermissionError: true,
    syncTempFile: true,
    syncParentDir: true,
    assertBeforeMutation: assertCurrent,
    onDestinationState,
  });
}

async function writeSkillHubSkillsLockfile(
  workspaceDir: string,
  lockfile: SkillHubSkillsLockfile,
  beforePersistentApply?: () => void,
): Promise<void> {
  const filePath = path.join(workspaceDir, DOT_DIR, "lock.json");
  if (beforePersistentApply) {
    await writeSkillHubTrackingJson(filePath, lockfile, beforePersistentApply);
    return;
  }
  await writeJson(filePath, lockfile, {
    trailingNewline: true,
  });
}

function readJsonIfExistsSync(
  candidate: string,
): { exists: false } | { exists: true; value: unknown } {
  try {
    return { exists: true, value: JSON.parse(fsSync.readFileSync(candidate, "utf8")) };
  } catch (err) {
    if (hasErrnoCode(err, "ENOENT")) {
      return { exists: false };
    }
    throw err;
  }
}

export function readSkillHubSkillsLockfileStatusSync(
  workspaceDir: string,
): SkillHubSkillsLockfileStatusRead {
  const candidate = path.join(workspaceDir, DOT_DIR, "lock.json");
  try {
    const read = readJsonIfExistsSync(candidate);
    if (read.exists) {
      return {
        kind: "found",
        path: candidate,
        lock: parseSkillHubSkillsLockfile(read.value as Partial<SkillHubSkillsLockfile>),
      };
    }
  } catch (err) {
    return { kind: "malformed", path: candidate, error: formatErrorMessage(err) };
  }
  return { kind: "missing" };
}

function originResult(
  raw: Partial<SkillHubSkillOrigin> | null,
  candidate: string,
): StrictOriginReadResult {
  const origin = normalizeSkillHubSkillOrigin(raw);
  return origin
    ? { kind: "found", origin, path: candidate }
    : {
        kind: "malformed",
        path: candidate,
        error: "expected version 1 origin with registry, slug, installedVersion, and installedAt",
      };
}

export async function readSkillHubSkillOrigin(skillDir: string): Promise<SkillHubSkillOrigin | null> {
  try {
    return normalizeSkillHubSkillOrigin(
      await tryReadJson<Partial<SkillHubSkillOrigin>>(path.join(skillDir, DOT_DIR, "origin.json")),
    );
  } catch {
    return null;
  }
}

export function readSkillHubSkillOriginStatusSync(skillDir: string): StrictOriginReadResult {
  const candidate = path.join(skillDir, DOT_DIR, "origin.json");
  try {
    const read = readJsonIfExistsSync(candidate);
    if (read.exists) {
      return originResult(read.value as Partial<SkillHubSkillOrigin>, candidate);
    }
  } catch (err) {
    return { kind: "malformed", path: candidate, error: formatErrorMessage(err) };
  }
  return { kind: "missing" };
}

export async function readSkillHubSkillOriginStrict(
  skillDir: string,
): Promise<StrictOriginReadResult> {
  const candidate = path.join(skillDir, DOT_DIR, "origin.json");
  try {
    const raw = await readJsonIfExists<Partial<SkillHubSkillOrigin>>(candidate);
    if (raw) {
      return originResult(raw, candidate);
    }
  } catch (err) {
    return { kind: "malformed", path: candidate, error: formatErrorMessage(err) };
  }
  return { kind: "missing" };
}

async function writeSkillHubSkillOrigin(
  skillDir: string,
  origin: SkillHubSkillOrigin,
  beforePersistentApply?: () => void,
): Promise<void> {
  const filePath = path.join(skillDir, DOT_DIR, "origin.json");
  if (beforePersistentApply) {
    await writeSkillHubTrackingJson(filePath, origin, beforePersistentApply);
    return;
  }
  await writeJson(filePath, origin, { trailingNewline: true });
}

async function readInstalledSkillFileLock(
  skillDir: string,
): Promise<SkillHubSkillFileLock | undefined> {
  for (const marker of SKILLHUB_SKILL_ARCHIVE_ROOT_MARKERS) {
    try {
      return { path: marker, sha256: sha256Hex(await fs.readFile(path.join(skillDir, marker))) };
    } catch {
      continue;
    }
  }
  return undefined;
}

export function auroHubSkillLockEntry(
  origin: SkillHubSkillOrigin,
  verification?: SkillHubSkillLockEntry["verification"],
): SkillHubSkillLockEntry {
  return {
    version: origin.installedVersion,
    registry: origin.registry,
    installedAt: origin.installedAt,
    ...(origin.ownerHandle ? { ownerHandle: origin.ownerHandle } : {}),
    ...(origin.requestedReference ? { requestedReference: origin.requestedReference } : {}),
    ...(origin.trustState ? { trustState: origin.trustState } : {}),
    ...(origin.sourceUrl ? { sourceUrl: origin.sourceUrl } : {}),
    ...(origin.artifact ? { artifact: origin.artifact } : {}),
    ...(origin.skillFile ? { skillFile: origin.skillFile } : {}),
    ...(origin.fileTreeSha256 ? { fileTreeSha256: origin.fileTreeSha256 } : {}),
    ...(verification ? { verification } : {}),
  };
}

export async function recordSkillHubSkillInstall(
  params: Parameters<WorkspaceSkillLifecycle["recordSkillHubSkillInstall"]>[0],
): Promise<void> {
  const { origin, verification } = params;
  await writeSkillHubSkillOrigin(params.skillDir, origin, params.beforePersistentApply);
  const lock = await readSkillHubSkillsLockfile(params.workspaceDir);
  lock.skills[origin.slug] = auroHubSkillLockEntry(origin, verification);
  await writeSkillHubSkillsLockfile(params.workspaceDir, lock, params.beforePersistentApply);
}

export async function replaceSkillHubSkillLockEntryExpected(params: {
  workspaceDir: string;
  slug: string;
  expected: SkillHubSkillLockEntry;
  replacement: SkillHubSkillLockEntry;
  assertCurrent?: () => void;
}): Promise<void> {
  const current = readSkillHubSkillsLockfileStatusSync(params.workspaceDir);
  if (
    current.kind !== "found" ||
    stableStringify(current.lock.skills[params.slug]) !== stableStringify(params.expected)
  ) {
    throw new Error(`Skill ${JSON.stringify(params.slug)} tracking changed during rollback.`);
  }
  const next: SkillHubSkillsLockfile = {
    ...current.lock,
    skills: { ...current.lock.skills, [params.slug]: params.replacement },
  };
  let destinationMutated = false;
  const assertBeforeMutation = () => {
    params.assertCurrent?.();
    if (destinationMutated) {
      return;
    }
    const latest = readSkillHubSkillsLockfileStatusSync(params.workspaceDir);
    if (latest.kind !== "found" || stableStringify(latest.lock) !== stableStringify(current.lock)) {
      throw new Error(`Skill ${JSON.stringify(params.slug)} tracking changed during rollback.`);
    }
  };
  await writeSkillHubTrackingJson(
    path.join(params.workspaceDir, DOT_DIR, "lock.json"),
    next,
    assertBeforeMutation,
    () => {
      destinationMutated = true;
    },
  );
}

export function resolveWorkspaceSkillHubSkills(workspaceDir: string) {
  const access = getAgentWorkspaceAccess(workspaceDir, "loadSkills");
  if (access && !access.auroHubSkills) {
    throw new WorkspaceAccessUnavailableError("Remote workspace SkillHub tracking is unavailable");
  }
  return access?.auroHubSkills;
}

export async function readTrackedSkillHubSkillSlugs(workspaceDir: string): Promise<string[]> {
  const tracking = resolveWorkspaceSkillHubSkills(workspaceDir);
  const lock = await (tracking?.readSkillHubSkillsLockfile ?? readSkillHubSkillsLockfile)(
    workspaceDir,
  );
  return Object.keys(lock.skills).toSorted();
}

export async function untrackSkillHubSkill(
  workspaceDir: string,
  slug: string,
  beforePersistentApply?: () => void,
  beforeRollback = beforePersistentApply,
  authorizeMutation?: (phase: "apply" | "rollback") => Promise<void>,
): Promise<() => Promise<void>> {
  const trackedSlug = normalizeTrackedSkillSlug(slug);
  if (authorizeMutation) {
    await authorizeMutation("apply");
  }
  const lock = await readSkillHubSkillsLockfile(workspaceDir);
  const previous = lock.skills[trackedSlug];
  if (!previous) {
    return async () => undefined;
  }
  const writeLock = (value: SkillHubSkillsLockfile, assertCurrent = beforePersistentApply) =>
    writeSkillHubTrackingJson(path.join(workspaceDir, DOT_DIR, "lock.json"), value, assertCurrent);
  delete lock.skills[trackedSlug];
  await writeLock(lock);
  return async () => {
    if (authorizeMutation) {
      await authorizeMutation("rollback");
    }
    const current = await readSkillHubSkillsLockfile(workspaceDir);
    if (current.skills[trackedSlug]) {
      throw new Error(`Skill ${JSON.stringify(trackedSlug)} was retracked during rollback.`);
    }
    current.skills[trackedSlug] = previous;
    await writeLock(current, beforeRollback);
  };
}

export async function assertSkillHubSkillInstallState(
  params: Parameters<WorkspaceSkillLifecycle["assertSkillHubSkillInstallState"]>[0],
): Promise<void> {
  const targetDir = resolveWorkspaceSkillInstallDir(params.workspaceDir, params.slug);
  if (!params.force && (await pathExists(targetDir))) {
    throw new Error(`Skill already exists at ${targetDir}. Re-run with force/update.`);
  }
  await readSkillHubSkillsLockfile(params.workspaceDir);
}

export async function readInstalledSkillHubSkillFiles(
  params: Parameters<WorkspaceSkillLifecycle["readInstalledSkillHubSkillFiles"]>[0],
): Promise<{ fileTreeSha256: string; skillFile?: SkillHubSkillFileLock }> {
  const fileTreeSha256 = await digestSkillHubSkillTree(params.skillDir);
  const skillFile = await readInstalledSkillFileLock(params.skillDir);
  return { fileTreeSha256, ...(skillFile ? { skillFile } : {}) };
}

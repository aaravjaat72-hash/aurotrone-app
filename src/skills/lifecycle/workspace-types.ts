import type { ArchiveLogger } from "../../infra/archive.js";
import type { SkillHubDownloadResult } from "../../infra/skillhub-artifacts.js";
import type {
  SkillHubSkillVerificationResponse,
  SkillHubSkillsShTrustState,
} from "../../infra/skillhub-skills.js";
import type { PackageDirInstallTransaction } from "../../infra/install-package-dir.js";
import type {
  PluginHookSkillArtifact,
  PluginHookSkillChangedEvent,
} from "../../plugins/hook-skill.types.js";
import type { SkillInstallSpec, SkillsInstallPreferences } from "../types.js";
import type { SkillInstallResult } from "./install-types.js";
import type { SkillHubSkillFileState } from "./skill-tree-digest.js";

export type SkillArchiveInstallResult =
  | { ok: true; targetDir: string; transaction?: PackageDirInstallTransaction }
  | {
      ok: false;
      error: string;
      failureKind: SkillArchiveInstallFailureKind;
      replacementBlocked?: string;
      recoveryIncomplete?: boolean;
    };

export type SkillArchiveInstallFailureKind = "invalid-request" | "unavailable";

export type SkillRootInstallFiles = {
  workspaceDir: string;
  slug: string;
  extractedRoot: string;
  mode: "install" | "update";
  timeoutMs?: number;
  logger?: ArchiveLogger;
  rootMarkers?: readonly string[];
  beforePersistentApply?: () => void;
  assertOwned?: () => void;
  expectedSkillHubState?: SkillHubSkillFileState | null;
  deferCommit?: boolean;
};

export type SkillRootApplyResult =
  | {
      ok: true;
      targetDir: string;
      mode: "install" | "update";
      before?: PluginHookSkillArtifact;
      after?: PluginHookSkillArtifact;
      transaction?: PackageDirInstallTransaction;
    }
  | Extract<SkillArchiveInstallResult, { ok: false }>;

export type SkillHubSkillDownloadedArtifactLock = {
  kind: SkillHubDownloadResult["artifact"];
  sha256: string;
  integrity: string;
};

export type SkillHubSkillFileLock = {
  path: string;
  sha256: string;
};

export type SkillHubSkillVerificationLock = {
  schema: SkillHubSkillVerificationResponse["schema"];
  ok: boolean;
  decision: SkillHubSkillVerificationResponse["decision"];
  reasons: string[];
  card?: unknown;
  artifact?: unknown;
  provenance?: unknown;
  security?: unknown;
  signature?: unknown;
};

export type SkillHubSkillLockEntry = Omit<
  SkillHubSkillOrigin,
  "version" | "slug" | "installedVersion" | "registry"
> & {
  version: string;
  registry?: string;
  verification?: SkillHubSkillVerificationLock;
};

export type SkillHubSkillOrigin = SkillHubSkillRef & {
  version: 1;
  registry: string;
  installedVersion: string;
  installedAt: number;
  sourceUrl?: string;
  artifact?: SkillHubSkillDownloadedArtifactLock;
  skillFile?: SkillHubSkillFileLock;
  fileTreeSha256?: string;
};

export type SkillHubSkillsLockfile = {
  version: 1;
  skills: Record<string, SkillHubSkillLockEntry>;
};

export type SkillHubSkillRef = {
  slug: string;
  ownerHandle?: string;
  requestedReference?: string;
  trustState?: SkillHubSkillsShTrustState;
};

export type SkillHubSkillVerificationSelector = "installed-version" | "version" | "tag" | "latest";

export type SkillHubSkillVerificationTargetResult =
  | (SkillHubSkillRef & {
      ok: true;
      baseUrl: string;
      version: string | undefined;
      tag: string | undefined;
      resolution: {
        source: "installed" | "registry";
        selector: SkillHubSkillVerificationSelector;
        registry: string;
        skillDir: string | undefined;
        installedVersion: string | undefined;
      };
    })
  | { ok: false; error: string };

export type SkillHubSkillInstallPreflightResult =
  | { ok: true; action: "install" | "reuse"; integrity: string; warning?: string }
  | { ok: false; code: string; error: string; integrity?: string; warning?: string };

export type TrackedUpdateTarget =
  | (SkillHubSkillRef & {
      ok: true;
      baseUrl?: string;
      previousVersion: string | null;
    })
  | { ok: false; slug: string; error: string };

export type SkillHubSkillUninstallPlan = SkillHubSkillFileState & {
  workspaceDir: string;
  requestedRef: string;
  version: string;
  installedAt: number;
  targetDir: string;
};

export type SkillHubSkillUninstallPlanResult =
  | { ok: true; plan: SkillHubSkillUninstallPlan }
  | {
      ok: false;
      code: "missing" | "ambiguous" | "modified";
      error: string;
    };

export type SkillSourceOrigin = {
  version: 1;
  source: "path" | "git";
  spec: string;
  slug: string;
  installedAt: number;
  git?: {
    url: string;
    ref?: string;
    commit?: string;
    resolvedAt: string;
  };
};

export type CommittedSkillChange = {
  action: PluginHookSkillChangedEvent["action"];
  source: PluginHookSkillChangedEvent["source"];
  pluginId?: string;
  workspaceDir: string;
  before?: PluginHookSkillArtifact;
  after?: PluginHookSkillArtifact;
  logger?: { warn?: (message: string) => void };
};

export type WorkspaceSkillLifecycle = {
  installSkillDependencies: (params: {
    skillKey: string;
    spec: SkillInstallSpec;
    preferences: SkillsInstallPreferences;
    timeoutMs: number;
  }) => Promise<SkillInstallResult>;
  applyExtractedSkillRoot: (
    params: SkillRootInstallFiles & {
      changes?: {
        source: PluginHookSkillChangedEvent["source"];
        sourceVersion?: string;
      };
      beforeInstall?: (
        mode: "install" | "update",
      ) => Promise<{ error: string; failureKind: SkillArchiveInstallFailureKind } | undefined>;
    },
  ) => Promise<SkillRootApplyResult>;
  recordSkillSourceInstall: (params: {
    workspaceDir: string;
    targetDir: string;
    origin: SkillSourceOrigin;
  }) => Promise<void>;
  resolveSkillHubSkillVerificationTarget: (params: {
    workspaceDir: string;
    slug: string;
    version?: string;
    tag?: string;
    baseUrl?: string;
  }) => Promise<SkillHubSkillVerificationTargetResult>;
  preflightSkillOwnerState: (params: {
    workspaceDir: string;
    requested: SkillHubSkillRef;
    requestedLabel: string;
    version: string;
    integrity: string;
  }) => Promise<SkillHubSkillInstallPreflightResult>;
  resolveRequestedUpdateSlug: (params: {
    workspaceDir: string;
    requestedSlug: string;
    lock: SkillHubSkillsLockfile;
  }) => Promise<string>;
  resolveTrackedUpdateTarget: (params: {
    workspaceDir: string;
    slug: string;
    lock: SkillHubSkillsLockfile;
    baseUrl?: string;
  }) => Promise<TrackedUpdateTarget>;
  readSkillHubSkillsLockfile: (workspaceDir: string) => Promise<SkillHubSkillsLockfile>;
  recordSkillHubSkillInstall: (params: {
    workspaceDir: string;
    skillDir: string;
    origin: SkillHubSkillOrigin;
    verification?: SkillHubSkillVerificationLock;
    beforePersistentApply?: () => void;
  }) => Promise<void>;
  assertSkillHubSkillInstallState: (params: {
    workspaceDir: string;
    slug: string;
    force?: boolean;
  }) => Promise<void>;
  readInstalledSkillHubSkillFiles: (params: {
    skillDir: string;
  }) => Promise<{ fileTreeSha256: string; skillFile?: SkillHubSkillFileLock }>;
  planSkillHubSkillUninstall: (params: {
    workspaceDir: string;
    slug: string;
    expectedVersion: string;
  }) => Promise<SkillHubSkillUninstallPlanResult>;
  guardTrackedSkillLocalState: (params: {
    workspaceDir: string;
    slug: string;
    previousVersion: string | null;
  }) => Promise<
    { ok: true; plan: SkillHubSkillUninstallPlan | undefined } | { ok: false; error: string }
  >;
  applySkillHubSkillUninstall: (
    plan: SkillHubSkillUninstallPlan,
    options: {
      beforePersistentApply?: () => void;
      beforeRollback?: () => void;
      onCommittedChange?: (params: CommittedSkillChange) => Promise<void>;
    },
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
};

export type SkillHubSkillStatusLink =
  | (Omit<SkillHubSkillOrigin, "version"> & {
      status: "linked";
      valid: true;
      originPath: string;
      lockPath: string;
    })
  | {
      status: "invalid";
      valid: false;
      reason: string;
      registry?: string;
      slug?: string;
      installedVersion?: string;
      installedAt?: number;
      originPath?: string;
      lockPath?: string;
    };

export type LocalSkillCardStatus = {
  present: true;
  path: string;
  sizeBytes: number;
};

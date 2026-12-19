import { err as resultError, ok, type Result } from "@aurotrone/normalization-core/result";
import type { AurotroneConfig } from "../../config/types.aurotrone.js";
import { downloadSkillHubSkillArchive } from "../../infra/skillhub-artifacts.js";
import type { SkillHubTrustErrorCode } from "../../infra/skillhub-install-trust.js";
import { normalizeSkillHubSha256Integrity } from "../../infra/skillhub-integrity.js";
import {
  fetchSkillHubSkillVerification,
  type SkillHubSkillVerificationResponse,
} from "../../infra/skillhub-skills.js";
import { formatErrorMessage } from "../../infra/errors.js";
import type { InstallSafetyOverrides } from "../../plugins/install-security-scan.types.js";
import { withAuroPackageLifecycleLease } from "../../state/auro-package-lifecycle-lease.js";
import {
  checkSkillHubSkillTrust,
  isDefaultOfficialSkillHubSkillSource,
  normalizeExpectedArtifactIntegrity,
  performSkillHubSkillInstall,
  resolveInstallVersion,
  type SkillHubInstallParams,
  type InstallSkillHubSkillResult,
  type Logger,
} from "./skillhub-install-core.js";
import { formatSkillHubSkillRequestError } from "./skillhub-request-error.js";
import {
  preflightSkillOwnerState,
  resolveRequestedUpdateSlug,
  resolveTrackedUpdateTarget,
  type SkillHubSkillInstallPreflightResult,
} from "./skillhub-status.js";
import {
  parseRequestedSkillHubSkillRef,
  readSkillHubSkillsLockfile,
  resolveWorkspaceSkillHubSkills,
} from "./skillhub-store.js";
import {
  guardTrackedSkillLocalState,
  type SkillHubSkillUninstallPlan,
} from "./skillhub-uninstall.js";
import { normalizeTrackedSkillSlug } from "./install-paths.js";

export { readVerifiedSkillHubSkillSourceUrl } from "./skillhub-install-core.js";
export {
  resolveSkillHubSkillVerificationTarget,
  searchSkillsFromSkillHub,
} from "./skillhub-status.js";
export { readTrackedSkillHubSkillSlugs } from "./skillhub-store.js";

export async function verifySkillWithSkillHub(
  params: Parameters<typeof fetchSkillHubSkillVerification>[0],
): Promise<Result<SkillHubSkillVerificationResponse, string>> {
  try {
    return ok(await fetchSkillHubSkillVerification(params));
  } catch (error) {
    return resultError(
      formatSkillHubSkillRequestError(error, { slug: params.slug, operation: "verify" }),
    );
  }
}

type UpdateSkillHubSkillResult =
  | {
      ok: true;
      slug: string;
      previousVersion: string | null;
      version: string;
      changed: boolean;
      targetDir: string;
      warning?: string;
    }
  | {
      ok: false;
      error: string;
      code?: SkillHubTrustErrorCode | "force_required";
      version?: string;
      warning?: string;
    };

async function installSkillHubSkillReference(
  params: SkillHubInstallParams,
  referenceKind: "requested" | "tracked",
): Promise<InstallSkillHubSkillResult> {
  try {
    const ref: ReturnType<typeof parseRequestedSkillHubSkillRef> =
      referenceKind === "tracked"
        ? { slug: normalizeTrackedSkillSlug(params.slug) }
        : parseRequestedSkillHubSkillRef(params.slug);
    if (ref.requestedReference && params.version) {
      throw new Error("--version is not supported for skills-sh references.");
    }
    return await performSkillHubSkillInstall({
      ...params,
      ...ref,
    });
  } catch (err) {
    return { ok: false, error: formatErrorMessage(err) };
  }
}

export async function preflightSkillFromSkillHub(params: {
  workspaceDir: string;
  slug: string;
  version: string;
  expectedIntegrity?: string;
  baseUrl?: string;
  logger?: Logger;
}): Promise<SkillHubSkillInstallPreflightResult> {
  try {
    const tracking = resolveWorkspaceSkillHubSkills(params.workspaceDir);
    const preflightOwnerState = tracking?.preflightSkillOwnerState ?? preflightSkillOwnerState;
    const requested = parseRequestedSkillHubSkillRef(params.slug);
    const resolved = await resolveInstallVersion({
      slug: requested.slug,
      ...(requested.ownerHandle ? { ownerHandle: requested.ownerHandle } : {}),
      version: params.version,
      baseUrl: params.baseUrl,
    });
    if (resolved.version !== params.version) {
      return {
        ok: false,
        code: "skill_version_resolution_mismatch",
        error: `Skill ${params.slug}@${params.version} resolved to ${resolved.version}.`,
      };
    }
    const trust = await checkSkillHubSkillTrust({
      workspaceDir: params.workspaceDir,
      slug: requested.slug,
      ...(requested.ownerHandle ? { ownerHandle: requested.ownerHandle } : {}),
      version: resolved.version,
      baseUrl: params.baseUrl,
      logger: params.logger,
      skipSkillHubTrustCheck: isDefaultOfficialSkillHubSkillSource({
        baseUrl: params.baseUrl,
        detail: resolved.detail,
      }),
    });
    if (!trust.ok) {
      return {
        ok: false,
        code: trust.code ?? "skill_trust_required",
        error: trust.error,
      };
    }

    const preflightOwner = async (integrity: string) => {
      const owner = await preflightOwnerState({
        workspaceDir: params.workspaceDir,
        requested,
        requestedLabel: params.slug,
        version: resolved.version,
        integrity,
      });
      return {
        ...owner,
        integrity,
        ...(trust.warning ? { warning: trust.warning } : {}),
      };
    };
    if (params.expectedIntegrity) {
      return await preflightOwner(normalizeExpectedArtifactIntegrity(params.expectedIntegrity));
    }

    const archive = await downloadSkillHubSkillArchive({
      slug: requested.slug,
      ...(requested.ownerHandle ? { ownerHandle: requested.ownerHandle } : {}),
      version: resolved.version,
      baseUrl: params.baseUrl,
    });
    try {
      const integrity = normalizeSkillHubSha256Integrity(archive.integrity);
      if (!integrity) {
        return {
          ok: false,
          code: "skill_integrity_unavailable",
          error: `Skill ${params.slug}@${params.version} did not resolve a valid artifact integrity.`,
        };
      }
      return await preflightOwner(integrity);
    } finally {
      await archive.cleanup().catch(() => undefined);
    }
  } catch (err) {
    return { ok: false, code: "skill_preflight_failed", error: formatErrorMessage(err) };
  }
}

export async function installSkillFromSkillHub(
  params: Omit<SkillHubInstallParams, "ownerHandle" | "requestedReference" | "trustState">,
): Promise<InstallSkillHubSkillResult> {
  if (params.templateManaged) {
    return await installSkillHubSkillReference(params, "requested");
  }
  return await withAuroPackageLifecycleLease(
    { kind: "skill", source: "skillhub", ref: params.slug, workspace: params.workspaceDir },
    () => installSkillHubSkillReference(params, "requested"),
  );
}

export async function updateSkillsFromSkillHub(params: {
  workspaceDir: string;
  slug?: string;
  baseUrl?: string;
  force?: boolean;
  forceInstall?: boolean;
  logger?: Logger;
  config?: AurotroneConfig;
  onInstallPolicyWarning?: InstallSafetyOverrides["onInstallPolicyWarning"];
  signal?: AbortSignal;
}): Promise<UpdateSkillHubSkillResult[]> {
  const tracking = resolveWorkspaceSkillHubSkills(params.workspaceDir);
  const lock = await (tracking?.readSkillHubSkillsLockfile ?? readSkillHubSkillsLockfile)(
    params.workspaceDir,
  );
  const slugs = params.slug
    ? [
        await (tracking?.resolveRequestedUpdateSlug ?? resolveRequestedUpdateSlug)({
          workspaceDir: params.workspaceDir,
          requestedSlug: params.slug,
          lock,
        }),
      ]
    : Object.keys(lock.skills).map((slug) => normalizeTrackedSkillSlug(slug));
  const results: UpdateSkillHubSkillResult[] = [];
  for (const slug of slugs) {
    if (params.signal?.aborted) {
      break;
    }
    const tracked = await (tracking?.resolveTrackedUpdateTarget ?? resolveTrackedUpdateTarget)({
      workspaceDir: params.workspaceDir,
      slug,
      lock,
      baseUrl: params.baseUrl,
    });
    if (!tracked.ok) {
      results.push({ ok: false, error: tracked.error });
      continue;
    }
    const install = await withAuroPackageLifecycleLease(
      { kind: "skill", source: "skillhub", ref: tracked.slug, workspace: params.workspaceDir },
      async () => {
        let localPlan: SkillHubSkillUninstallPlan | undefined;
        if (!params.force) {
          const local = await (
            tracking?.guardTrackedSkillLocalState ?? guardTrackedSkillLocalState
          )({
            workspaceDir: params.workspaceDir,
            slug: tracked.slug,
            previousVersion: tracked.previousVersion,
          });
          if (!local.ok) {
            return {
              ok: false as const,
              code: "force_required" as const,
              error: `${local.error} Updating replaces the installed skill directory.`,
            };
          }
          localPlan = local.plan;
        }
        const installed = await installSkillHubSkillReference(
          {
            workspaceDir: params.workspaceDir,
            slug: tracked.slug,
            ...(tracked.ownerHandle ? { ownerHandle: tracked.ownerHandle } : {}),
            ...(tracked.requestedReference
              ? { requestedReference: tracked.requestedReference }
              : {}),
            ...(tracked.trustState ? { trustState: tracked.trustState } : {}),
            baseUrl: tracked.baseUrl,
            force: true,
            forceInstall: params.forceInstall,
            logger: params.logger,
            config: params.config,
            onInstallPolicyWarning: params.onInstallPolicyWarning,
            ...(params.force ? {} : { expectedSkillHubState: localPlan ?? null }),
          },
          "tracked",
        );
        if (!installed.ok && installed.replacementBlocked) {
          return {
            ok: false as const,
            code: "force_required" as const,
            error: installed.replacementBlocked,
          };
        }
        return installed;
      },
    );
    results.push(
      install.ok
        ? {
            ok: true,
            slug: tracked.slug,
            previousVersion: tracked.previousVersion,
            version: install.version,
            changed: tracked.previousVersion !== install.version,
            targetDir: install.targetDir,
            ...(install.warning ? { warning: install.warning } : {}),
          }
        : install,
    );
  }
  return results;
}

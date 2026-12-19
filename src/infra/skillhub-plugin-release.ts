import type {
  SkillHubDownloadability,
  SkillHubSelectedRelease,
} from "../../packages/gateway-protocol/src/schema/skillhub-listing.js";
import type { PluginInstallTrust } from "../../packages/gateway-protocol/src/schema/plugins.js";
import {
  readSkillHubStringField,
  readSkillHubStringArrayField,
  readRequiredSkillHubStringField,
  readRequiredSkillHubNumberField,
} from "./skillhub-client.js";
import { parseSkillHubPackageSecurityResponse } from "./skillhub-packages.js";
export type SkillHubPluginSecurity = {
  status: string;
  auditUrl?: string;
  verdict?: string;
  summary?: string;
  guidance?: string;
  checkedAt?: number;
};

export async function readSkillHubPluginReleaseFacts(params: {
  value: Record<string, unknown>;
  versionRecord: Record<string, unknown> | undefined;
  packageName: string;
  version?: string;
}) {
  const { value, versionRecord } = params;
  const selectedRelease: SkillHubSelectedRelease | null = versionRecord
    ? {
        version: readRequiredSkillHubStringField(
          versionRecord,
          "version",
          "selected plugin release",
        ),
        ...(versionRecord.createdAt != null
          ? {
              createdAt: readRequiredSkillHubNumberField(
                versionRecord,
                "createdAt",
                "selected plugin release",
              ),
            }
          : {}),
        ...(versionRecord.changelog != null
          ? {
              changelog:
                readSkillHubStringField(versionRecord, "changelog", "selected plugin release") ??
                undefined,
            }
          : {}),
        tags:
          readSkillHubStringArrayField(versionRecord, "distTags", "selected plugin release") ?? [],
      }
    : null;
  if (params.version && selectedRelease?.version !== params.version) {
    throw new Error("SkillHub did not return the requested plugin release.");
  }
  const readme = readSkillHubStringField(value, "readme", "plugin detail response");
  if (readme && Buffer.byteLength(readme, "utf8") > 512 * 1024) {
    throw new Error("SkillHub plugin README exceeded 524288 bytes.");
  }
  let security: SkillHubPluginSecurity | undefined;
  let trust: PluginInstallTrust | undefined;
  let downloadability: SkillHubDownloadability = selectedRelease
    ? {
        status: "unknown",
        reason: "SkillHub does not expose artifact storage availability for this release.",
      }
    : { status: "unavailable", reason: "The listing has no selected release." };
  if (value.security != null) {
    try {
      const parsedSecurity = parseSkillHubPackageSecurityResponse(value.security);
      if (
        !selectedRelease ||
        (parsedSecurity.package?.name && parsedSecurity.package.name !== params.packageName) ||
        (parsedSecurity.release?.version &&
          parsedSecurity.release.version !== selectedRelease.version)
      ) {
        throw new Error("SkillHub security metadata does not describe the selected release.");
      }
      const { assessSkillHubTrust } = await import("./skillhub-install-trust.js");
      const disposition = assessSkillHubTrust(parsedSecurity);
      const securityTrust = parsedSecurity.trust;
      const moderationStatus =
        securityTrust.moderationState && securityTrust.moderationState !== "approved"
          ? securityTrust.moderationState
          : undefined;
      const trustStatus = securityTrust.pending
        ? "pending"
        : securityTrust.stale
          ? "stale"
          : (moderationStatus ?? securityTrust.scanStatus ?? "unknown");
      const normalizedTrustStatus = trustStatus.trim().toLowerCase();
      const status =
        disposition === "blocked"
          ? "blocked"
          : disposition !== "clean" &&
              (normalizedTrustStatus === "clean" || normalizedTrustStatus === "benign")
            ? "review"
            : trustStatus;
      security = {
        status,
        ...(parsedSecurity.verdict ? { verdict: parsedSecurity.verdict } : {}),
        auditUrl: parsedSecurity.securityAuditUrl,
        summary: parsedSecurity.overview,
      };
      trust = {
        disposition,
        reasons: parsedSecurity.trust.reasons,
        pending: parsedSecurity.trust.pending,
        stale: parsedSecurity.trust.stale,
      };
      if (parsedSecurity.trust.blockedFromDownload) {
        downloadability = {
          status: "unavailable",
          reason:
            parsedSecurity.trust.reasons.join("; ") || "SkillHub blocks downloads of this release.",
        };
      }
    } catch {}
  }

  return { selectedRelease, readme, security, trust, downloadability };
}

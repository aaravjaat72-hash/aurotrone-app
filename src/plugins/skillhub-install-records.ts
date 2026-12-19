import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import type { PluginInstallRecord } from "../config/types.plugins.js";
import { normalizeSkillHubSha256Hex } from "../infra/skillhub-integrity.js";
import type {
  SkillHubPackageArtifactSummary,
  SkillHubPackageChannel,
  SkillHubPackageAuroPackSummary,
} from "../infra/skillhub-packages.js";

export type SkillHubPluginInstallRecordFields = {
  source: "skillhub";
  skillhubUrl: string;
  skillhubPackage: string;
  skillhubFamily: "code-plugin" | "bundle-plugin";
  skillhubChannel?: SkillHubPackageChannel;
  skillhubTrustDisposition?: "clean" | "review-recommended" | "review-required" | "blocked";
  skillhubTrustScanStatus?: string;
  skillhubTrustModerationState?: string;
  skillhubTrustReasons?: string[];
  skillhubTrustPending?: boolean;
  skillhubTrustStale?: boolean;
  skillhubTrustCheckedAt?: string;
  skillhubTrustAcknowledgedAt?: string;
  version?: string;
  integrity?: string;
  resolvedAt?: string;
  installedAt?: string;
  artifactKind?: "legacy-zip" | "npm-pack";
  artifactFormat?: "zip" | "tgz";
  npmIntegrity?: string;
  npmShasum?: string;
  npmTarballName?: string;
  auropackSha256?: string;
  auropackSpecVersion?: number;
  auropackManifestSha256?: string;
  auropackSize?: number;
};

export function normalizeSkillHubAuroPackInstallFields(
  auropack: SkillHubPackageArtifactSummary | SkillHubPackageAuroPackSummary | null | undefined,
): Pick<
  SkillHubPluginInstallRecordFields,
  | "artifactKind"
  | "artifactFormat"
  | "npmIntegrity"
  | "npmShasum"
  | "npmTarballName"
  | "auropackSha256"
  | "auropackSpecVersion"
  | "auropackManifestSha256"
  | "auropackSize"
> {
  const isNpmPackArtifact =
    auropack && "kind" in auropack && normalizeOptionalString(auropack.kind) === "npm-pack";
  const isLegacyAuroPack = auropack && "available" in auropack && auropack.available;
  if (!isNpmPackArtifact && !isLegacyAuroPack) {
    return {};
  }

  const auropackSha256 =
    typeof auropack.sha256 === "string" ? normalizeSkillHubSha256Hex(auropack.sha256) : null;
  const auropackManifestSha256 =
    "manifestSha256" in auropack && typeof auropack.manifestSha256 === "string"
      ? normalizeSkillHubSha256Hex(auropack.manifestSha256)
      : null;
  const auropackSpecVersion =
    "specVersion" in auropack &&
    typeof auropack.specVersion === "number" &&
    Number.isSafeInteger(auropack.specVersion) &&
    auropack.specVersion >= 0
      ? auropack.specVersion
      : undefined;
  const auropackSize =
    typeof auropack.size === "number" && Number.isSafeInteger(auropack.size) && auropack.size >= 0
      ? auropack.size
      : undefined;
  const npmIntegrity = normalizeOptionalString(auropack.npmIntegrity);
  const npmShasum = normalizeOptionalString(auropack.npmShasum);
  const npmTarballName = normalizeOptionalString(auropack.npmTarballName);
  return {
    artifactKind: "npm-pack",
    artifactFormat: "tgz",
    ...(npmIntegrity ? { npmIntegrity } : {}),
    ...(npmShasum ? { npmShasum } : {}),
    ...(npmTarballName ? { npmTarballName } : {}),
    ...(auropackSha256 ? { auropackSha256 } : {}),
    ...(auropackSpecVersion !== undefined ? { auropackSpecVersion } : {}),
    ...(auropackManifestSha256 ? { auropackManifestSha256 } : {}),
    ...(auropackSize !== undefined ? { auropackSize } : {}),
  };
}

export function buildSkillHubPluginInstallRecordFields(
  fields: SkillHubPluginInstallRecordFields,
): Pick<PluginInstallRecord, keyof SkillHubPluginInstallRecordFields> {
  return {
    source: "skillhub",
    skillhubUrl: fields.skillhubUrl,
    skillhubPackage: fields.skillhubPackage,
    skillhubFamily: fields.skillhubFamily,
    ...(fields.skillhubChannel ? { skillhubChannel: fields.skillhubChannel } : {}),
    ...(fields.skillhubTrustDisposition
      ? { skillhubTrustDisposition: fields.skillhubTrustDisposition }
      : {}),
    ...(fields.skillhubTrustScanStatus
      ? { skillhubTrustScanStatus: fields.skillhubTrustScanStatus }
      : {}),
    ...(fields.skillhubTrustModerationState
      ? { skillhubTrustModerationState: fields.skillhubTrustModerationState }
      : {}),
    ...(fields.skillhubTrustReasons ? { skillhubTrustReasons: fields.skillhubTrustReasons } : {}),
    ...(fields.skillhubTrustPending !== undefined
      ? { skillhubTrustPending: fields.skillhubTrustPending }
      : {}),
    ...(fields.skillhubTrustStale !== undefined
      ? { skillhubTrustStale: fields.skillhubTrustStale }
      : {}),
    ...(fields.skillhubTrustCheckedAt
      ? { skillhubTrustCheckedAt: fields.skillhubTrustCheckedAt }
      : {}),
    ...(fields.skillhubTrustAcknowledgedAt
      ? { skillhubTrustAcknowledgedAt: fields.skillhubTrustAcknowledgedAt }
      : {}),
    ...(fields.version ? { version: fields.version } : {}),
    ...(fields.integrity ? { integrity: fields.integrity } : {}),
    ...(fields.resolvedAt ? { resolvedAt: fields.resolvedAt } : {}),
    ...(fields.installedAt ? { installedAt: fields.installedAt } : {}),
    ...(fields.artifactKind ? { artifactKind: fields.artifactKind } : {}),
    ...(fields.artifactFormat ? { artifactFormat: fields.artifactFormat } : {}),
    ...(fields.npmIntegrity ? { npmIntegrity: fields.npmIntegrity } : {}),
    ...(fields.npmShasum ? { npmShasum: fields.npmShasum } : {}),
    ...(fields.npmTarballName ? { npmTarballName: fields.npmTarballName } : {}),
    ...(fields.auropackSha256 ? { auropackSha256: fields.auropackSha256 } : {}),
    ...(fields.auropackSpecVersion !== undefined
      ? { auropackSpecVersion: fields.auropackSpecVersion }
      : {}),
    ...(fields.auropackManifestSha256
      ? { auropackManifestSha256: fields.auropackManifestSha256 }
      : {}),
    ...(fields.auropackSize !== undefined ? { auropackSize: fields.auropackSize } : {}),
  };
}

import { resolve } from "node:path";

export const AURO_PACKAGE_LIFECYCLE_LEASE_SCOPE = "auro-package-lifecycle";

export type AuroPackageLifecycleArtifact =
  | { kind: "plugin"; source: "skillhub"; ref: string }
  | { kind: "skill"; source: "skillhub"; ref: string; workspace: string };

export function auroPackageLifecycleLeaseKey(artifact: AuroPackageLifecycleArtifact): string {
  return artifact.kind === "skill"
    ? `skill:${artifact.source}:workspace:${resolve(artifact.workspace)}`
    : `${artifact.kind}:${artifact.source}:${artifact.ref}`;
}

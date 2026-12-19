import { isDefaultSkillHubBaseUrl } from "../infra/skillhub-client.js";
import type { SkillHubPackageDetail } from "../infra/skillhub-packages.js";

type SkillHubPackage = NonNullable<SkillHubPackageDetail["package"]>;

export function isDefaultOfficialSkillHubPackage(params: {
  baseUrl?: string;
  pkg: SkillHubPackage;
}): boolean {
  return (
    isDefaultSkillHubBaseUrl(params.baseUrl) &&
    (params.pkg.channel === "official" || params.pkg.isOfficial)
  );
}

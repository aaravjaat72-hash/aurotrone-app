import {
  SKILLHUB_SKILLS_SH_TRUST_LABEL,
  type SkillHubSkillVerificationResponse,
} from "../infra/skillhub-skills.js";
import {
  readVerifiedSkillHubSkillSourceUrl,
  type resolveSkillHubSkillVerificationTarget,
} from "../skills/lifecycle/skillhub.js";

export function buildSkillVerificationOutput(
  result: SkillHubSkillVerificationResponse,
  target: Extract<Awaited<ReturnType<typeof resolveSkillHubSkillVerificationTarget>>, { ok: true }>,
): Record<string, unknown> {
  const verifiedSourceUrl = readVerifiedSkillHubSkillSourceUrl(result.provenance);
  return {
    ...result,
    aurotrone: {
      resolution: {
        source: target.resolution.source,
        selector: target.resolution.selector,
        registry: target.resolution.registry,
        installedVersion: target.resolution.installedVersion,
        ...(target.requestedReference ? { reference: target.requestedReference } : {}),
      },
      ...(target.trustState
        ? {
            trust: {
              state: target.trustState,
              label: SKILLHUB_SKILLS_SH_TRUST_LABEL,
            },
          }
        : {}),
      ...(verifiedSourceUrl ? { verifiedSourceUrl } : {}),
    },
  };
}

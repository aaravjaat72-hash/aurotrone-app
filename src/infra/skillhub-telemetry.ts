import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import {
  createSkillHubError,
  isSkillHubTelemetryDisabled,
  resolveSkillHubAuthToken,
  resolveSkillHubBaseUrl,
  withSkillHubResponse,
  type SkillHubFetchOptions,
} from "./skillhub-client.js";

export async function reportSkillHubInstallTelemetry(
  params: SkillHubFetchOptions,
  buildEvent: () => Record<string, unknown> | undefined,
): Promise<void> {
  const baseUrl = resolveSkillHubBaseUrl(params.baseUrl);
  const token = normalizeOptionalString(params.token) ?? (await resolveSkillHubAuthToken(baseUrl));
  if (!token || isSkillHubTelemetryDisabled()) {
    return;
  }
  const json = buildEvent();
  if (!json) {
    return;
  }
  await withSkillHubResponse(
    {
      ...params,
      baseUrl,
      path: "/api/cli/telemetry/install",
      method: "POST",
      token,
      json,
    },
    async ({ response, url, hasToken }) => {
      if (!response.ok) {
        throw await createSkillHubError(response, url, hasToken, params.timeoutMs);
      }
    },
  );
}

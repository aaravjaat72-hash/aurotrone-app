import { isHttpUrl } from "@aurotrone/net-policy/url-protocol";
import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";

export function normalizeHttpWebhookUrl(value: unknown): string | null {
  const trimmed = normalizeOptionalString(value);
  if (!trimmed) {
    return null;
  }
  const parsed = URL.parse(trimmed);
  return parsed && isHttpUrl(parsed) && !parsed.username && !parsed.password ? trimmed : null;
}

const AUROUTER_DEFAULT_BASE_URL = "https://aurorouter.github.com/aaravjaat72-hash/aurotrone-app";

export function normalizeAuroRouterRootUrl(baseUrl: string | undefined): string {
  const normalized = (baseUrl?.trim() || AUROUTER_DEFAULT_BASE_URL).replace(/\/+$/, "");
  return normalized.endsWith("/v1") ? normalized.slice(0, -3) : normalized;
}

export function normalizeAuroRouterApiBaseUrl(baseUrl: string | undefined): string {
  return `${normalizeAuroRouterRootUrl(baseUrl)}/v1`;
}

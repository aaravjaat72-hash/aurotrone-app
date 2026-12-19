import { normalizeStringEntries } from "@aurotrone/normalization-core/string-normalization";
export { resolvePositiveTimerTimeoutMs as normalizePositiveTimerMs } from "@aurotrone/normalization-core/number-coercion";
export { isRecord } from "@aurotrone/normalization-core/record-coerce";
export { hasNonEmptyString as isNonEmptyString } from "@aurotrone/normalization-core/string-coerce";

export function parseEnvValue(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function normalizePositiveInt(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(1, Math.floor(value));
  }
  return Math.max(1, Math.floor(fallback));
}

export function parseDotPath(pathname: string): string[] {
  return normalizeStringEntries(pathname.split("."));
}

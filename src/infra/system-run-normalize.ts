export { normalizeNullableString as normalizeNonEmptyString } from "@aurotrone/normalization-core/string-coerce";
export { readNonBlankString } from "@aurotrone/normalization-core/string-coerce";

export function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

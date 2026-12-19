import { normalizeNullableString } from "@aurotrone/normalization-core/string-coerce";

export function resolveBaseHashParam(params: unknown): string | null {
  return normalizeNullableString((params as { baseHash?: unknown })?.baseHash);
}

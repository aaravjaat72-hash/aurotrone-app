import { asOptionalRecord } from "@aurotrone/normalization-core/record-coerce";
import { normalizeNullableString } from "@aurotrone/normalization-core/string-coerce";

export function readMessageIdempotencyKey(message: unknown): string | null {
  return normalizeNullableString(asOptionalRecord(message)?.idempotencyKey);
}

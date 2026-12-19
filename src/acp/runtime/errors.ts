import { ACPX_STALE_HANDLE, configureAcpErrorRedactor } from "@aurotrone/acp-core";
import { isRecord } from "@aurotrone/normalization-core/record-coerce";
import { redactToolPayloadText } from "../../logging/redact.js";

configureAcpErrorRedactor(redactToolPayloadText);

export * from "@aurotrone/acp-core/runtime/errors";
export * from "@aurotrone/acp-core/runtime/error-text";

export function hasRuntimeDetailCode(error: unknown, code: string): boolean {
  let current = error;
  for (let depth = 0; depth < 8 && isRecord(current); depth++) {
    if (current.detailCode === code) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

export function isStaleRuntimeHandle(error: unknown) {
  return hasRuntimeDetailCode(error, ACPX_STALE_HANDLE);
}

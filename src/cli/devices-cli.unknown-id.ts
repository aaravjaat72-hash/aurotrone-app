import { coerceErrorMessage as normalizeErrorMessage } from "@aurotrone/normalization-core/error-coercion";
import { normalizeLowercaseStringOrEmpty } from "@aurotrone/normalization-core/string-coerce";

export function isUnknownRequestIdError(
  error: unknown,
  field: "requestId" | "deviceId" = "requestId",
): boolean {
  const gatewayError = typeof error === "object" && error !== null ? error : undefined;
  const gatewayCode =
    gatewayError && "gatewayCode" in gatewayError ? gatewayError.gatewayCode : undefined;
  if (gatewayCode !== undefined && gatewayCode !== "INVALID_REQUEST") {
    return false;
  }
  const rawMessage = gatewayError && "message" in gatewayError ? gatewayError.message : undefined;
  const message = typeof rawMessage === "string" ? rawMessage : normalizeErrorMessage(error);
  return normalizeLowercaseStringOrEmpty(message).includes(`unknown ${field.toLowerCase()}`);
}

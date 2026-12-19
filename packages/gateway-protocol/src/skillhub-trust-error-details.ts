import { readNonBlankString } from "@aurotrone/normalization-core/string-coerce";
import { ErrorCodes } from "./gateway-error-codes.js";
import { asProtocolRecord, isProtocolRecord } from "./protocol-value-normalization.js";

export const SKILLHUB_RISK_ACKNOWLEDGEMENT_REQUIRED = "SKILLHUB_RISK_ACKNOWLEDGEMENT_REQUIRED";

export const SkillHubTrustErrorCodes = {
  SECURITY_UNAVAILABLE: "skillhub_security_unavailable",
  DOWNLOAD_BLOCKED: "skillhub_download_blocked",
} as const;

type SkillHubTrustErrorCode = (typeof SkillHubTrustErrorCodes)[keyof typeof SkillHubTrustErrorCodes];

export type SkillHubTrustErrorDetails = {
  skillhubTrustCode?: SkillHubTrustErrorCode;
  version?: string;
  warning?: string;
};

export function isSkillHubTrustErrorCode(value: unknown): value is SkillHubTrustErrorCode {
  return (
    value === SkillHubTrustErrorCodes.SECURITY_UNAVAILABLE ||
    value === SkillHubTrustErrorCodes.DOWNLOAD_BLOCKED
  );
}

export function buildSkillHubTrustErrorDetails(params: {
  code?: SkillHubTrustErrorCode;
  version?: string;
  warning?: string;
}): SkillHubTrustErrorDetails | undefined {
  if (!params.code && !params.version && !params.warning) {
    return undefined;
  }
  return {
    ...(params.code ? { skillhubTrustCode: params.code } : {}),
    ...(params.version ? { version: params.version } : {}),
    ...(params.warning ? { warning: params.warning } : {}),
  };
}

export function readSkillHubTrustErrorDetails(
  details: unknown,
): SkillHubTrustErrorDetails | undefined {
  if (!isProtocolRecord(details)) {
    return undefined;
  }
  return buildSkillHubTrustErrorDetails({
    code: isSkillHubTrustErrorCode(details.skillhubTrustCode) ? details.skillhubTrustCode : undefined,
    version: readNonBlankString(details.version),
    warning: readNonBlankString(details.warning),
  });
}

export type SkillHubRiskAcknowledgementRequiredErrorDetails = {
  code: typeof SKILLHUB_RISK_ACKNOWLEDGEMENT_REQUIRED;
  warning: string;
};

export function readSkillHubRiskAcknowledgementRequiredError(
  error: unknown,
): SkillHubRiskAcknowledgementRequiredErrorDetails | null {
  const record = asProtocolRecord(error);
  const details = asProtocolRecord(record?.details);
  const warning = typeof details?.warning === "string" ? details.warning.trim() : "";
  return record?.code === ErrorCodes.INVALID_REQUEST &&
    details?.code === SKILLHUB_RISK_ACKNOWLEDGEMENT_REQUIRED &&
    warning
    ? { code: SKILLHUB_RISK_ACKNOWLEDGEMENT_REQUIRED, warning }
    : null;
}

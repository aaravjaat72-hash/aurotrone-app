export const SKILLHUB_INSTALL_ERROR_CODE = {
  INVALID_SPEC: "invalid_spec",
  PACKAGE_NOT_FOUND: "package_not_found",
  VERSION_NOT_FOUND: "version_not_found",
  NO_INSTALLABLE_VERSION: "no_installable_version",
  SKILL_PACKAGE: "skill_package",
  UNSUPPORTED_FAMILY: "unsupported_family",
  PRIVATE_PACKAGE: "private_package",
  INCOMPATIBLE_PLUGIN_API: "incompatible_plugin_api",
  INVALID_GATEWAY_VERSION: "invalid_gateway_version",
  UNKNOWN_GATEWAY_VERSION: "unknown_gateway_version",
  INCOMPATIBLE_GATEWAY: "incompatible_gateway",
  ARTIFACT_UNAVAILABLE: "artifact_unavailable",
  MISSING_ARCHIVE_INTEGRITY: "missing_archive_integrity",
  ARTIFACT_DOWNLOAD_UNAVAILABLE: "artifact_download_unavailable",
  ARCHIVE_INTEGRITY_MISMATCH: "archive_integrity_mismatch",
  SKILLHUB_SECURITY_UNAVAILABLE: "skillhub_security_unavailable",
  SKILLHUB_DOWNLOAD_BLOCKED: "skillhub_download_blocked",
} as const;

export type SkillHubInstallErrorCode =
  (typeof SKILLHUB_INSTALL_ERROR_CODE)[keyof typeof SKILLHUB_INSTALL_ERROR_CODE];

export type SkillHubInstallFailure = {
  ok: false;
  error: string;
  code?: SkillHubInstallErrorCode;
  warning?: string;
  version?: string;
};

export function buildSkillHubInstallFailure(
  error: string,
  code?: SkillHubInstallErrorCode,
  warning?: string,
  version?: string,
): SkillHubInstallFailure {
  return {
    ok: false,
    error,
    ...(code ? { code } : {}),
    ...(warning ? { warning } : {}),
    ...(version ? { version } : {}),
  };
}

export function isUnavailableSkillHubTarget(result: { ok: false; code?: string }): boolean {
  return (
    result.code === SKILLHUB_INSTALL_ERROR_CODE.PACKAGE_NOT_FOUND ||
    result.code === SKILLHUB_INSTALL_ERROR_CODE.VERSION_NOT_FOUND
  );
}

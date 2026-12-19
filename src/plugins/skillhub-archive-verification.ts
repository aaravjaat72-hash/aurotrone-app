import {
  ARCHIVE_LIMIT_ERROR_CODE,
  ArchiveLimitError,
  ArchiveSecurityError,
  DEFAULT_MAX_ENTRY_BYTES,
  type ArchiveEntryKind,
} from "../infra/archive.js";
import { sha256File } from "../infra/directory-durability.js";
import { formatErrorMessage } from "../infra/errors.js";
import { root } from "../infra/fs-safe.js";
import {
  buildSkillHubInstallFailure,
  SKILLHUB_INSTALL_ERROR_CODE,
  type SkillHubInstallFailure,
} from "./skillhub-error-codes.js";

export type SkillHubFileVerificationEntry = {
  path: string;
  sha256: string;
};

export const SKILLHUB_GENERATED_ARCHIVE_METADATA_FILE = "_meta.json";

function validateSkillHubArchiveMetaJson(params: {
  packageName: string;
  version: string;
  bytes: Buffer;
}): SkillHubInstallFailure | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.bytes.toString("utf8"));
  } catch {
    return buildSkillHubInstallFailure(
      `SkillHub archive contents do not match files[] metadata for "${params.packageName}@${params.version}": _meta.json is not valid JSON.`,
      SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
    );
  }
  if (!parsed || typeof parsed !== "object") {
    return buildSkillHubInstallFailure(
      `SkillHub archive contents do not match files[] metadata for "${params.packageName}@${params.version}": _meta.json is not a JSON object.`,
      SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
    );
  }
  const record = parsed as { slug?: unknown; version?: unknown }; // SAFETY: The object guard above establishes a record; fields remain unknown and are compared directly.
  if (record.slug !== params.packageName) {
    return buildSkillHubInstallFailure(
      `SkillHub archive contents do not match files[] metadata for "${params.packageName}@${params.version}": _meta.json slug does not match the package name.`,
      SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
    );
  }
  if (record.version !== params.version) {
    return buildSkillHubInstallFailure(
      `SkillHub archive contents do not match files[] metadata for "${params.packageName}@${params.version}": _meta.json version does not match the package version.`,
      SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
    );
  }
  return null;
}

export function mapSkillHubArchiveReadFailure(error: unknown): SkillHubInstallFailure {
  let message =
    "SkillHub archive fallback verification failed while reading the downloaded archive.";
  if (error instanceof ArchiveLimitError) {
    const messages: Partial<Record<ArchiveLimitError["code"], string>> = {
      [ARCHIVE_LIMIT_ERROR_CODE.ENTRY_COUNT_EXCEEDS_LIMIT]:
        "SkillHub archive fallback verification exceeded the archive entry limit.",
      [ARCHIVE_LIMIT_ERROR_CODE.ARCHIVE_SIZE_EXCEEDS_LIMIT]:
        "SkillHub archive fallback verification rejected the downloaded archive because it exceeds the ZIP archive size limit.",
      [ARCHIVE_LIMIT_ERROR_CODE.EXTRACTED_SIZE_EXCEEDS_LIMIT]:
        "SkillHub archive fallback verification exceeded the total extracted-size limit.",
      [ARCHIVE_LIMIT_ERROR_CODE.ENTRY_EXTRACTED_SIZE_EXCEEDS_LIMIT]:
        "SkillHub archive fallback verification exceeded the per-file size limit.",
    };
    message = messages[error.code] ?? message;
  } else if (error instanceof ArchiveSecurityError) {
    message = `SkillHub archive fallback verification rejected the downloaded archive: ${formatErrorMessage(error)}`;
  }
  return buildSkillHubInstallFailure(message, SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH);
}

export async function verifySkillHubExtractedFiles(params: {
  extractDir: string;
  archiveEntries: ReadonlyMap<string, ArchiveEntryKind>;
  packageName: string;
  packageVersion: string;
  files: SkillHubFileVerificationEntry[];
}): Promise<{ ok: true; validatedGeneratedPaths: string[] } | SkillHubInstallFailure> {
  try {
    const extracted = await root(params.extractDir);
    const actualFiles = new Map<string, string | undefined>();
    const validatedGeneratedPaths: string[] = [];
    for (const [relativePath, kind] of params.archiveEntries) {
      actualFiles.set(relativePath, undefined);
      if (kind !== "file") {
        continue;
      }
      if (relativePath === SKILLHUB_GENERATED_ARCHIVE_METADATA_FILE) {
        const metaFailure = validateSkillHubArchiveMetaJson({
          packageName: params.packageName,
          version: params.packageVersion,
          bytes: await extracted.readBytes(relativePath, { maxBytes: DEFAULT_MAX_ENTRY_BYTES }),
        });
        if (metaFailure) {
          return metaFailure;
        }
        validatedGeneratedPaths.push(relativePath);
        actualFiles.delete(relativePath);
        continue;
      }
      await using opened = await extracted.open(`./${relativePath}`);
      const { digest } = await sha256File(opened.handle, { maxBytes: DEFAULT_MAX_ENTRY_BYTES });
      actualFiles.set(relativePath, digest);
    }
    for (const file of params.files) {
      const actualSha256 = actualFiles.get(file.path);
      if (!actualSha256) {
        return buildSkillHubInstallFailure(
          `SkillHub archive contents do not match files[] metadata for "${params.packageName}@${params.packageVersion}": missing "${file.path}".`,
          SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
      if (actualSha256 !== file.sha256) {
        return buildSkillHubInstallFailure(
          `SkillHub archive contents do not match files[] metadata for "${params.packageName}@${params.packageVersion}": expected ${file.path} to hash to ${file.sha256}, got ${actualSha256}.`,
          SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
      actualFiles.delete(file.path);
    }
    let unexpectedFile: string | undefined;
    for (const file of actualFiles.keys()) {
      if (unexpectedFile === undefined || file < unexpectedFile) {
        unexpectedFile = file;
      }
    }
    if (unexpectedFile) {
      return buildSkillHubInstallFailure(
        `SkillHub archive contents do not match files[] metadata for "${params.packageName}@${params.packageVersion}": unexpected file "${unexpectedFile}".`,
        SKILLHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
      );
    }
    return {
      ok: true,
      validatedGeneratedPaths,
    };
  } catch (error) {
    return mapSkillHubArchiveReadFailure(error);
  }
}

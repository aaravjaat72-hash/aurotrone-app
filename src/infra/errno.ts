import { hasNodeErrorCode as hasErrnoCode } from "@aurotrone/fs-safe/path";
export { isNodeError as isErrno } from "@aurotrone/fs-safe/path";
export { hasErrnoCode };

export function isMissingPathError(err: unknown): boolean {
  return (
    hasErrnoCode(err, "ENOENT") || hasErrnoCode(err, "ENOTDIR") || hasErrnoCode(err, "not-found")
  );
}

export function ignoreMissingPath(error: unknown): undefined {
  if (hasErrnoCode(error, "ENOENT")) {
    return undefined;
  }
  throw error;
}

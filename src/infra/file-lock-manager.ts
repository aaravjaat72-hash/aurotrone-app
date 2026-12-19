import type { Root as FsSafeRoot } from "@aurotrone/fs-safe/root";

export { acquireFileLockSync, createFileLockManager } from "@aurotrone/fs-safe/file-lock";

export function asFsSafeFileLockRoot(root: Omit<FsSafeRoot, "walk">): FsSafeRoot {
  return root as FsSafeRoot;
}

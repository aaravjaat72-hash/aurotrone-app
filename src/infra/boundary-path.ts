import path from "node:path";
import { resolvePathViaExistingAncestorSync as resolvePathViaExistingAncestorSyncRaw } from "@aurotrone/fs-safe/advanced";
import { safeRealpathSync } from "@aurotrone/fs-safe/path";
import { runInDetachedAsyncContext } from "../shared/detached-async-context.js";
export { safeRealpathSync } from "@aurotrone/fs-safe/path";

export function resolvePathViaExistingAncestorSync(targetPath: string): string {
  return runInDetachedAsyncContext(() => resolvePathViaExistingAncestorSyncRaw(targetPath));
}

export function resolveRealpathOrAbsolute(value: string): string {
  return safeRealpathSync(value) ?? path.resolve(value);
}

export { resolveRootPath, resolveRootPathSync } from "@aurotrone/fs-safe/advanced";

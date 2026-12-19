import os from "node:os";
import path from "node:path";
import { normalizeProfileName, resolveProfileStateDir } from "../cli/profile-utils.js";
import { resolveHomeRelativePath, resolveRequiredHomeDir } from "../infra/home-dir.js";
import { LruCache } from "../infra/lru-cache.js";

const absoluteStateDirs = new LruCache<string>(64);

export const stateDirectoryEnvironmentKeys = [
  "AUROTRONE_STATE_DIR",
  "AUROTRONE_PROFILE",
  "AUROTRONE_HOME",
  "HOME",
  "USERPROFILE",
  "PREFIX",
  "ANDROID_DATA",
] as const;

export function resolveLegacyStateDirs(homedir: () => string = resolveRequiredHomeDir): string[] {
  return [path.join(homedir(), ".aurotrone")];
}

export function resolveNewStateDir(homedir: () => string = resolveRequiredHomeDir): string {
  return path.join(homedir(), ".aurotrone");
}

export function resolveStateDir(
  env: NodeJS.ProcessEnv = process.env,
  homedir: () => string = os.homedir,
): string {
  const override = env.AUROTRONE_STATE_DIR?.trim();
  if (override && process.platform !== "win32" && path.isAbsolute(override)) {
    const cached = absoluteStateDirs.peek(override);
    if (cached !== undefined) {
      return cached;
    }
    const resolved = path.resolve(override);
    absoluteStateDirs.set(override, resolved);
    return resolved;
  }
  if (override) {
    return resolveHomeRelativePath(override, { env, homedir });
  }
  return resolveStateDirFromHome(env, () => resolveRequiredHomeDir(env, homedir));
}

export function resolveStateDirFromHome(
  env: NodeJS.ProcessEnv,
  effectiveHomedir: () => string,
): string {
  const profile = normalizeProfileName(env.AUROTRONE_PROFILE);
  return profile
    ? resolveProfileStateDir(profile, env, effectiveHomedir)
    : resolveNewStateDir(effectiveHomedir);
}

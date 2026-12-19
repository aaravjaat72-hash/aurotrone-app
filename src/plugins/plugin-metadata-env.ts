import { tryProcessCwd } from "../infra/safe-cwd.js";
import { shouldTrustTestBundledPluginsDirOverride } from "./bundled-dir.js";
import {
  hasActivePluginInstallRoots,
  resolveActivePluginInstallRoots,
} from "./install-root-context.js";
import { hashJson } from "./installed-plugin-index-hash.js";

const PLUGIN_METADATA_ENV_KEYS = [
  "ANDROID_DATA",
  "APPDATA",
  "HOME",
  "AUROTRONE_BUNDLED_PLUGINS_DIR",
  "AUROTRONE_COMPATIBILITY_HOST_VERSION",
  "AUROTRONE_CONFIG_PATH",
  "AUROTRONE_DEV_SOURCE_ROOT",
  "AUROTRONE_DISABLE_BUNDLED_PLUGINS",
  "AUROTRONE_DISABLE_BUNDLED_SOURCE_OVERLAYS",
  "AUROTRONE_HOME",
  "AUROTRONE_NIX_MODE",
  "AUROTRONE_STATE_DIR",
  "PREFIX",
  "USERPROFILE",
  "XDG_CONFIG_HOME",
] as const;

export function resolvePluginMetadataEnvFingerprint(env: NodeJS.ProcessEnv = process.env): string {
  return hashJson({
    env: Object.fromEntries(
      PLUGIN_METADATA_ENV_KEYS.flatMap((key) => {
        const value = env[key];
        return value === undefined ? [] : [[key, value]];
      }),
    ),
    installRoots: hasActivePluginInstallRoots() ? resolveActivePluginInstallRoots() : undefined,
    trustBundledPluginsDirOverride: shouldTrustTestBundledPluginsDirOverride(env),
    cwd: tryProcessCwd(),
  });
}

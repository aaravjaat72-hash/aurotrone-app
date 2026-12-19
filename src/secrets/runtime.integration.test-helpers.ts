import { vi } from "vitest";
import { clearRuntimeConfigSnapshot } from "../config/config.js";
import { clearPluginLoaderCache } from "../plugins/loader.test-fixtures.js";
import { captureEnv } from "../test-utils/env.js";
import type { SecretsRuntimeEnvSnapshot } from "./runtime-openai-file-fixture.test-helper.js";

export {
  asConfig,
  EMPTY_LOADABLE_PLUGIN_ORIGINS,
  loadAuthStoreWithProfiles,
} from "./runtime-openai-file-fixture.test-helper.js";
export type { SecretsRuntimeEnvSnapshot } from "./runtime-openai-file-fixture.test-helper.js";
import { clearSecretsRuntimeSnapshot } from "./runtime.js";

export const SECRETS_RUNTIME_INTEGRATION_TIMEOUT_MS = 300_000;

export function beginSecretsRuntimeIsolationForTest(): SecretsRuntimeEnvSnapshot {
  const envSnapshot = captureEnv([
    "AUROTRONE_BUNDLED_PLUGINS_DIR",
    "AUROTRONE_DISABLE_BUNDLED_PLUGINS",
    "AUROTRONE_VERSION",
  ]);
  delete process.env.AUROTRONE_BUNDLED_PLUGINS_DIR;
  delete process.env.AUROTRONE_VERSION;
  return envSnapshot;
}

export function endSecretsRuntimeIsolationForTest(envSnapshot: SecretsRuntimeEnvSnapshot) {
  vi.restoreAllMocks();
  envSnapshot.restore();
  clearSecretsRuntimeSnapshot();
  clearRuntimeConfigSnapshot();
  clearPluginLoaderCache();
}

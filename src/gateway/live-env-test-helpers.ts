import { deleteTestEnvValue, setTestEnvValue } from "../test-utils/env.js";
import { GATEWAY_STARTUP_MUTATED_ENV_KEYS } from "./test-helpers.env.js";

const COMMON_LIVE_ENV_NAMES = [
  ...GATEWAY_STARTUP_MUTATED_ENV_KEYS,
  "AUROTRONE_AGENT_RUNTIME",
  "AUROTRONE_CONFIG_PATH",
  "AUROTRONE_GATEWAY_TOKEN",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "AUROTRONE_SKIP_BROWSER_CONTROL_SERVER",
  "AUROTRONE_SKIP_CANVAS_HOST",
  "AUROTRONE_SKIP_CHANNELS",
  "AUROTRONE_SKIP_CRON",
  "AUROTRONE_SKIP_GMAIL_WATCHER",
  "AUROTRONE_STATE_DIR",
] as const;

export type LiveEnvSnapshot = Record<string, string | undefined>;

export function snapshotLiveEnv(extraNames: readonly string[] = []): LiveEnvSnapshot {
  const snapshot: LiveEnvSnapshot = {};
  for (const name of [...COMMON_LIVE_ENV_NAMES, ...extraNames]) {
    snapshot[name] = process.env[name];
  }
  return snapshot;
}

export function restoreLiveEnv(snapshot: LiveEnvSnapshot): void {
  for (const [name, value] of Object.entries(snapshot)) {
    if (value === undefined) {
      deleteTestEnvValue(name);
    } else {
      setTestEnvValue(name, value);
    }
  }
}

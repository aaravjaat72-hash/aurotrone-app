import path from "node:path";
import { setTestEnvValue } from "../test-utils/env.js";
import { GATEWAY_STARTUP_MUTATED_ENV_KEYS } from "./test-helpers.env.js";

const MANUAL_GATEWAY_BACKGROUND_ENV_KEYS = [
  "AUROTRONE_SKIP_BROWSER_CONTROL_SERVER",
  "AUROTRONE_SKIP_GMAIL_WATCHER",
  "AUROTRONE_SKIP_CANVAS_HOST",
  "AUROTRONE_SKIP_CHANNELS",
  "AUROTRONE_SKIP_PROVIDERS",
  "AUROTRONE_SKIP_CRON",
  "AUROTRONE_DISABLE_BUNDLED_PLUGINS",
  "AUROTRONE_BUNDLED_PLUGINS_DIR",
] as const;

export const MANUAL_GATEWAY_ENV_KEYS = [
  ...GATEWAY_STARTUP_MUTATED_ENV_KEYS,
  ...MANUAL_GATEWAY_BACKGROUND_ENV_KEYS,
] as const;

export function configureManualGatewayBackgroundEnv(tempHome: string): void {
  setTestEnvValue("AUROTRONE_SKIP_BROWSER_CONTROL_SERVER", "1");
  setTestEnvValue("AUROTRONE_SKIP_GMAIL_WATCHER", "1");
  setTestEnvValue("AUROTRONE_SKIP_CANVAS_HOST", "1");
  setTestEnvValue("AUROTRONE_SKIP_CHANNELS", "1");
  setTestEnvValue("AUROTRONE_SKIP_PROVIDERS", "1");
  setTestEnvValue("AUROTRONE_SKIP_CRON", "1");
  setTestEnvValue("AUROTRONE_DISABLE_BUNDLED_PLUGINS", "1");
  setTestEnvValue("AUROTRONE_BUNDLED_PLUGINS_DIR", path.join(tempHome, "no-plugins"));
}

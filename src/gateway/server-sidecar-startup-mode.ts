import { isTruthyEnvValue } from "../infra/env.js";

export type GatewaySidecarStartupMode = "start" | "defer";

export function isChannelStartupSuppressedByEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    isTruthyEnvValue(env.AUROTRONE_SKIP_CHANNELS) || isTruthyEnvValue(env.AUROTRONE_SKIP_PROVIDERS)
  );
}

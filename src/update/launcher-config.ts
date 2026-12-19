import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyCliProfileEnv, parseCliProfileArgs } from "../cli/profile.js";
import { isNamedProfile, resolveConfigPath, resolveStateDir } from "../config/paths.js";
import { resolveRequiredHomeDir } from "../infra/home-dir.js";

const SELECTOR =
  /\b(?:AUROTRONE_(?:CONFIG_PATH|STATE_DIR|PROFILE|HOME)|HOME|USERPROFILE)\b|\$include/;

export function resolveLauncherConfig(): { config: string; stateDir: string } | undefined {
  const profile = parseCliProfileArgs(process.argv);
  const env = { ...process.env };
  if (
    !profile.ok ||
    !(
      profile.profile ||
      isNamedProfile(env) ||
      env.AUROTRONE_STATE_DIR?.trim() ||
      env.AUROTRONE_CONFIG_PATH?.trim()
    )
  ) {
    return undefined;
  }
  if (profile.profile) {
    applyCliProfileEnv({ profile: profile.profile, env });
  }
  const selection = { config: resolveConfigPath(env), stateDir: resolveStateDir(env) };
  for (const file of [
    selection.config,
    path.join(selection.stateDir, ".env"),
    path.join(path.dirname(selection.config), ".env"),
    path.join(resolveRequiredHomeDir(env, os.homedir), ".config", "aurotrone", "gateway.env"),
  ]) {
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    if (SELECTOR.test(text)) {
      return undefined;
    }
  }
  return selection;
}

import { theme } from "../../packages/terminal-core/src/theme.js";
import {
  formatNonSkillHubInstallWarning,
  NON_SKILLHUB_INSTALL_FORCE_FLAG,
  type NonSkillHubInstallSourceClass,
} from "../plugins/install-provenance.js";
import type { RuntimeEnv } from "../runtime.js";
import { promptYesNo } from "./prompt.js";

export {
  NON_SKILLHUB_INSTALL_FORCE_FLAG,
  type NonSkillHubInstallSourceClass,
} from "../plugins/install-provenance.js";

export async function confirmNonSkillHubInstall(params: {
  acknowledged?: boolean;
  runtime: RuntimeEnv;
  sourceClass: NonSkillHubInstallSourceClass;
  spec: string;
}): Promise<boolean> {
  const warning = formatNonSkillHubInstallWarning({
    sourceClass: params.sourceClass,
    spec: params.spec,
  });
  if (params.acknowledged || (process.stdin.isTTY && process.stdout.isTTY)) {
    params.runtime.log(theme.warn(warning));
    return params.acknowledged || (await promptYesNo("Install this non-SkillHub plugin source?"));
  }
  params.runtime.error(
    `${warning}\nInstall cancelled; rerun with ${NON_SKILLHUB_INSTALL_FORCE_FLAG} after reviewing the source.`,
  );
  return false;
}

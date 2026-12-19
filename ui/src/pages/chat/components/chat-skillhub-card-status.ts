import type { SkillHubRecommendation } from "../../../../../src/shared/skillhub-recommendations.js";
import type { PluginInstallRequest, PluginsInspectResult } from "../../../lib/plugins/index.ts";

export type CardPresentation = Pick<
  SkillHubRecommendation,
  "id" | "kind" | "name" | "description" | "iconUrl"
> & {
  registry?: string;
  pluginId?: string;
  author?: string;
  official: boolean;
  inspection?: PluginsInspectResult;
};
export type CardStatus = CardPresentation & {
  installed: boolean;
  canInstall: boolean;
  preview?: true;
  install?: PluginInstallRequest;
  restricted: boolean;
  disabled: boolean;
  connection?: "connected" | "sign-in";
};

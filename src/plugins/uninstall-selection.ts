import { err as resultError, ok, type Result } from "@aurotrone/normalization-core/result";
import type { AurotroneConfig } from "../config/types.aurotrone.js";
import { parseSkillHubPluginSpec } from "../infra/skillhub-spec.js";
import type { PluginRecord } from "./registry.js";

export function resolvePluginUninstallId<
  TPlugin extends Pick<PluginRecord, "id" | "name">,
>(params: {
  rawId: string;
  config: AurotroneConfig;
  plugins: TPlugin[];
}): Result<{ pluginId: string; plugin?: TPlugin }, string> {
  const rawId = params.rawId.trim();
  const pluginConfig = params.config.plugins;
  const installs = pluginConfig?.installs ?? {};
  const resolveInstalledPlugin = (pluginId: string) => {
    const plugin = params.plugins.find((entry) => entry.id === pluginId);
    return plugin ? { pluginId, plugin } : { pluginId };
  };
  const exactPlugin = params.plugins.find((entry) => entry.id === rawId);
  if (exactPlugin) {
    return ok({ pluginId: exactPlugin.id, plugin: exactPlugin });
  }
  if (
    Object.hasOwn(installs, rawId) ||
    Object.hasOwn(pluginConfig?.entries ?? {}, rawId) ||
    pluginConfig?.allow?.includes(rawId) ||
    pluginConfig?.deny?.includes(rawId) ||
    pluginConfig?.slots?.memory === rawId ||
    pluginConfig?.slots?.contextEngine === rawId
  ) {
    return ok(resolveInstalledPlugin(rawId));
  }

  const matchingPluginIds = new Set(
    params.plugins.filter((plugin) => plugin.name === rawId).map((plugin) => plugin.id),
  );
  for (const [pluginId, install] of Object.entries(installs)) {
    if (
      install.spec === rawId ||
      install.resolvedSpec === rawId ||
      install.resolvedName === rawId ||
      install.marketplacePlugin === rawId
    ) {
      matchingPluginIds.add(pluginId);
    }
  }

  const requestedSkillHub = parseSkillHubPluginSpec(rawId);
  if (requestedSkillHub) {
    for (const [pluginId, install] of Object.entries(installs)) {
      const installedSkillHubName =
        install.skillhubPackage ??
        parseSkillHubPluginSpec(install.spec ?? "")?.name ??
        parseSkillHubPluginSpec(install.resolvedSpec ?? "")?.name;
      if (installedSkillHubName === requestedSkillHub.name) {
        matchingPluginIds.add(pluginId);
      }
    }
  }

  if (matchingPluginIds.size > 1) {
    const matches = [...matchingPluginIds].toSorted().join(", ");
    return resultError(
      `Plugin uninstall target "${rawId}" is ambiguous; matches: ${matches}. Use an exact plugin id.`,
    );
  }
  const [matchedPluginId] = matchingPluginIds;
  return ok(resolveInstalledPlugin(matchedPluginId ?? rawId));
}

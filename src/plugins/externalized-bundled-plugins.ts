import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import { normalizeUniqueTrimmedStringList } from "@aurotrone/normalization-core/string-normalization";

export type ExternalizedBundledPluginBridge = {
  bundledPluginId: string;
  pluginId?: string;
  npmSpec?: string;
  expectedIntegrity?: string;
  skillhubSpec?: string;
  skillhubUrl?: string;
  enabledByDefault?: boolean;
  legacyPluginIds?: readonly string[];
  channelIds?: readonly string[];
  preferOver?: readonly string[];
};

export function getExternalizedBundledPluginNpmSpec(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return normalizeOptionalString(bridge.npmSpec) ?? "";
}

export function getExternalizedBundledPluginSkillHubSpec(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return normalizeOptionalString(bridge.skillhubSpec) ?? "";
}

export function getExternalizedBundledPluginTargetId(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return (
    normalizeOptionalString(bridge.pluginId) ??
    normalizeOptionalString(bridge.bundledPluginId) ??
    ""
  );
}

export function getExternalizedBundledPluginLookupIds(
  bridge: ExternalizedBundledPluginBridge,
): readonly string[] {
  return normalizeUniqueTrimmedStringList([
    bridge.bundledPluginId,
    bridge.pluginId,
    ...(bridge.legacyPluginIds ?? []),
    ...(bridge.channelIds ?? []),
  ]);
}

export function getExternalizedBundledPluginLegacyPathSuffix(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return ["extensions", bridge.bundledPluginId].join("/");
}

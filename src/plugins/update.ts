export type { PluginUpdateIntegrityDriftParams, PluginUpdateOutcome } from "./update-source.js";

export {
  createOperatorManagedPluginUpdateOutcome,
  isPluginInstallRecordUpdateSource,
  pluginInstallRecordMayMigrateConfigId,
} from "./update-source.js";
export { isSkillHubTrustSkippedOutcome } from "./update-attempt.js";
export { updateNpmInstalledPlugins } from "./update-installed.js";
export { syncPluginsForUpdateChannel } from "./update-channel.js";

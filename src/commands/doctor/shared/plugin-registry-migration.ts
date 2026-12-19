import fs from "node:fs";
import {
  copyPluginInstallRecordMap,
  setPluginInstallRecordMapEntry,
} from "../../../config/plugin-install-record-map.js";
import type { PluginInstallRecord } from "../../../config/types.plugins.js";
import { inspectPersistedInstalledPluginIndexInstallRecordsSync } from "../../../plugins/installed-plugin-index-record-state.js";
import {
  readPersistedInstalledPluginIndexSync,
  resolveInstalledPluginIndexStorePath,
  type InstalledPluginIndexStoreOptions,
} from "../../../plugins/installed-plugin-index-store.js";
import {
  isTrustedOfficialPluginInstallRecord,
  resolveTrustedOfficialSkillHubPackageName,
  resolveTrustedSourceLinkedOfficialSkillHubInstall,
} from "../../../plugins/official-external-install-records.js";

export function migrateOfficialPluginInstallProvenance(
  records: Record<string, PluginInstallRecord>,
): Record<string, PluginInstallRecord> {
  const migrated = copyPluginInstallRecordMap(records);
  for (const [pluginId, record] of Object.entries(records)) {
    if (
      record.source !== "skillhub" ||
      record.skillhubUrl !== undefined ||
      record.skillhubChannel !== undefined ||
      record.sourcePath !== undefined ||
      !resolveTrustedSourceLinkedOfficialSkillHubInstall({ pluginId, record })
    ) {
      continue;
    }
    const normalized: PluginInstallRecord = {
      ...record,
      skillhubUrl: "https://skillhub.ai",
      skillhubChannel: "official",
    };
    const packageName = resolveTrustedOfficialSkillHubPackageName(normalized);
    if (isTrustedOfficialPluginInstallRecord({ pluginId, packageName, record: normalized })) {
      setPluginInstallRecordMapEntry(migrated, pluginId, normalized);
    }
  }
  return migrated;
}

class InvalidPluginInstallRecordStateError extends Error {}

export function preflightPluginRegistryDoctorMigration(
  params: InstalledPluginIndexStoreOptions = {},
) {
  const filePath = resolveInstalledPluginIndexStorePath(params);
  const persistedState = inspectPersistedInstalledPluginIndexInstallRecordsSync(params);
  if (persistedState.status === "invalid") {
    throw new InvalidPluginInstallRecordStateError(
      `Persisted plugin install records are invalid at ${filePath}. Stop the Gateway, back up this database, delete only the config_machine_state row with state_key='plugins.installedIndex' using SQLite tooling, then rerun \`aurotrone doctor --fix\` to rebuild it.`,
    );
  }
  if (fs.existsSync(filePath)) {
    const currentRegistry = readPersistedInstalledPluginIndexSync(params);
    if (currentRegistry) {
      return {
        action: "skip-existing" as const,
        filePath,
        current: currentRegistry,
      };
    }
    if (persistedState.status !== "missing") {
      return { action: "migrate" as const, filePath };
    }
  }
  return { action: "initialize" as const, filePath };
}

export function readPluginRegistryDoctorMigration(
  params: InstalledPluginIndexStoreOptions = {},
  onInvalid?: (message: string) => void,
) {
  try {
    return preflightPluginRegistryDoctorMigration(params);
  } catch (error) {
    if (!(error instanceof InvalidPluginInstallRecordStateError)) {
      throw error;
    }
    onInvalid?.(error.message);
    return undefined;
  }
}

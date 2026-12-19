import type { PluginInstallRecord } from "../config/types.plugins.js";
import { normalizeSkillHubSha256Integrity } from "../infra/skillhub-integrity.js";
import { parseSkillHubPluginSpec } from "../infra/skillhub-spec.js";
import { parseRegistryNpmSpec } from "../infra/npm-registry-spec.js";
import {
  getOfficialExternalPluginCatalogEntry,
  getOfficialExternalPluginCatalogEntryForPackage,
  resolveOfficialExternalPluginId,
  resolveOfficialExternalPluginInstall,
  resolveOfficialExternalPluginLegacyIds,
  resolveOfficialExternalPluginLegacyNpmPackageNames,
  type OfficialExternalPluginCatalogEntry,
} from "./official-external-plugin-catalog.js";

function resolveNpmSpecPackageName(spec: string | undefined): string | undefined {
  return spec ? parseRegistryNpmSpec(spec)?.name : undefined;
}

function resolveSkillHubSpecPackageName(spec: string | undefined): string | undefined {
  return spec ? parseSkillHubPluginSpec(spec)?.name : undefined;
}

function resolveExactNpmPackageName(value: string): string | undefined {
  const packageName = resolveNpmSpecPackageName(value);
  return packageName && value.trim() === packageName ? packageName : undefined;
}

function resolveRecordedPackageNames(
  fields: ReadonlyArray<readonly [string | undefined, (value: string) => string | undefined]>,
): string[] | undefined {
  const packageNames = fields.flatMap(([value, resolvePackageName]) =>
    value === undefined ? [] : [resolvePackageName(value)],
  );
  return packageNames.every((name): name is string => Boolean(name)) ? packageNames : undefined;
}

function resolveUnanimousRecordedNpmPackageName(record: PluginInstallRecord): string | undefined {
  if (record.source !== "npm") {
    return undefined;
  }
  const packageNames = resolveRecordedPackageNames([
    [record.spec, resolveNpmSpecPackageName],
    [record.resolvedName, resolveExactNpmPackageName],
    [record.resolvedSpec, resolveNpmSpecPackageName],
  ]);
  return packageNames && new Set(packageNames).size === 1 ? packageNames[0] : undefined;
}

function hasTrustedOfficialNpmProvenance(record: PluginInstallRecord): boolean {
  return (
    record.source === "npm" && record.artifactKind === undefined && record.sourcePath === undefined
  );
}

function resolveRecordedSkillHubPackageNames(record: PluginInstallRecord): string[] | undefined {
  return resolveRecordedPackageNames([
    [record.skillhubPackage, resolveExactNpmPackageName],
    [record.spec, resolveSkillHubSpecPackageName],
    [
      record.resolvedSpec,
      (spec) => resolveSkillHubSpecPackageName(spec) ?? resolveNpmSpecPackageName(spec),
    ],
    [record.resolvedName, resolveExactNpmPackageName],
  ]);
}

function isOfficialSkillHubInstallRecord(record: PluginInstallRecord): boolean {
  if (record.source !== "skillhub" || record.skillhubChannel !== "official") {
    return false;
  }
  return (record.skillhubUrl ?? "").trim().replace(/\/+$/, "") === "https://skillhub.ai";
}

export function resolveTrustedOfficialSkillHubPackageName(
  record: PluginInstallRecord,
): string | undefined {
  if (!isOfficialSkillHubInstallRecord(record)) {
    return undefined;
  }
  const packageNames = resolveRecordedSkillHubPackageNames(record);
  return packageNames && new Set(packageNames).size === 1 ? packageNames[0] : undefined;
}

export function isThirdPartyNpmInstallRecord(
  pluginId: string,
  packageName: string | undefined,
  record: PluginInstallRecord,
): boolean {
  return Boolean(
    packageName &&
    !getOfficialExternalPluginCatalogEntry(pluginId) &&
    !getOfficialExternalPluginCatalogEntryForPackage(packageName) &&
    hasTrustedOfficialNpmProvenance(record) &&
    resolveUnanimousRecordedNpmPackageName(record) === packageName &&
    (record.skillhubPackage === undefined ||
      resolveExactNpmPackageName(record.skillhubPackage) === packageName),
  );
}

export function isTrustedOfficialPluginInstallRecord(params: {
  pluginId: string;
  packageName?: string;
  record: PluginInstallRecord;
}): boolean {
  const packageName = params.packageName?.trim();
  const entry = packageName
    ? getOfficialExternalPluginCatalogEntryForPackage(packageName)
    : undefined;
  if (
    !entry ||
    (resolveOfficialExternalPluginId(entry) !== params.pluginId &&
      !resolveOfficialExternalPluginLegacyIds(entry).includes(params.pluginId))
  ) {
    return false;
  }
  const install = resolveOfficialExternalPluginInstall(entry);
  const record = params.record;
  if (record.source === "npm") {
    return (
      hasTrustedOfficialNpmProvenance(record) &&
      resolveNpmSpecPackageName(install?.npmSpec) === packageName &&
      resolveUnanimousRecordedNpmPackageName(record) === packageName &&
      (record.skillhubPackage === undefined ||
        resolveExactNpmPackageName(record.skillhubPackage) === packageName)
    );
  }
  return (
    Boolean(install?.skillhubSpec || install?.npmSpec) &&
    (record.skillhubPackage !== undefined || record.spec !== undefined) &&
    resolveTrustedOfficialSkillHubPackageName(record) === packageName
  );
}

function hasTrustedSkillHubSourceAuthority(
  record: PluginInstallRecord,
  officialSkillHubSpec: string | undefined,
  officialExpectedIntegrity: string | undefined,
): boolean {
  if (record.skillhubUrl !== undefined || record.skillhubChannel !== undefined) {
    return isOfficialSkillHubInstallRecord(record);
  }
  if (officialExpectedIntegrity) {
    const expectedIntegrity = normalizeSkillHubSha256Integrity(officialExpectedIntegrity);
    const recordedIntegrity = record.integrity
      ? normalizeSkillHubSha256Integrity(record.integrity)
      : null;
    if (!expectedIntegrity || recordedIntegrity !== expectedIntegrity) {
      return false;
    }
  }
  return Boolean(
    officialSkillHubSpec &&
    record.spec &&
    resolveSkillHubSpecPackageName(record.spec) ===
      resolveSkillHubSpecPackageName(officialSkillHubSpec),
  );
}

type TrustedSourceLinkedOfficialNpmInstall = {
  expectedIntegrity?: string;
  npmSpec: string;
  pluginId: string;
  replacementPluginId?: string;
  replaceNpmPackage?: true;
};

function resolveOfficialNpmInstallIdentity(params: {
  requestPluginId: string;
  entry: OfficialExternalPluginCatalogEntry;
  expectedIntegrity?: string;
  npmSpec: string;
  replaceNpmPackage?: true;
}): TrustedSourceLinkedOfficialNpmInstall {
  const pluginId = resolveOfficialExternalPluginId(params.entry) ?? params.requestPluginId;
  return {
    ...(params.expectedIntegrity ? { expectedIntegrity: params.expectedIntegrity } : {}),
    npmSpec: params.npmSpec,
    pluginId,
    ...(pluginId !== params.requestPluginId ? { replacementPluginId: pluginId } : {}),
    ...(params.replaceNpmPackage ? { replaceNpmPackage: true as const } : {}),
  };
}

export function isOfficialCatalogLookupPluginIdReplacement(params: {
  expectedPluginId: string;
  expectedReplacementPluginId: string;
}): boolean {
  if (params.expectedPluginId === params.expectedReplacementPluginId) {
    return false;
  }
  const entry = getOfficialExternalPluginCatalogEntry(params.expectedPluginId);
  return Boolean(
    entry && resolveOfficialExternalPluginId(entry) === params.expectedReplacementPluginId,
  );
}

export function isTrustedOfficialCatalogLookupDuplicate(params: {
  pluginId: string;
  replacementPluginId: string;
  replacementRecord: PluginInstallRecord | undefined;
}): boolean {
  if (
    !params.replacementRecord ||
    !isOfficialCatalogLookupPluginIdReplacement({
      expectedPluginId: params.pluginId,
      expectedReplacementPluginId: params.replacementPluginId,
    })
  ) {
    return false;
  }
  const canonicalEntry = getOfficialExternalPluginCatalogEntry(params.replacementPluginId);
  const officialPackageName = resolveNpmSpecPackageName(
    canonicalEntry ? resolveOfficialExternalPluginInstall(canonicalEntry)?.npmSpec : undefined,
  );
  return Boolean(
    officialPackageName &&
    isTrustedOfficialPluginInstallRecord({
      pluginId: params.replacementPluginId,
      packageName: officialPackageName,
      record: params.replacementRecord,
    }),
  );
}

export function resolveTrustedSourceLinkedOfficialNpmInstall(params: {
  pluginId: string;
  record: PluginInstallRecord;
}): TrustedSourceLinkedOfficialNpmInstall | undefined {
  if (!hasTrustedOfficialNpmProvenance(params.record)) {
    return undefined;
  }
  const canonicalEntry = getOfficialExternalPluginCatalogEntry(params.pluginId);
  if (canonicalEntry) {
    const officialInstall = resolveOfficialExternalPluginInstall(canonicalEntry);
    const officialSpec = officialInstall?.npmSpec;
    const packageName = resolveNpmSpecPackageName(officialSpec);
    const recordedPackageNames = [
      params.record.resolvedName,
      resolveNpmSpecPackageName(params.record.spec),
      resolveNpmSpecPackageName(params.record.resolvedSpec),
    ].filter((value): value is string => Boolean(value));
    if (officialSpec && packageName && recordedPackageNames.includes(packageName)) {
      return resolveOfficialNpmInstallIdentity({
        requestPluginId: params.pluginId,
        entry: canonicalEntry,
        expectedIntegrity: officialInstall.expectedIntegrity,
        npmSpec: officialSpec,
      });
    }
    const recordedPackageName = resolveUnanimousRecordedNpmPackageName(params.record);
    if (
      officialSpec &&
      recordedPackageName &&
      resolveOfficialExternalPluginLegacyNpmPackageNames(canonicalEntry).includes(
        recordedPackageName,
      )
    ) {
      return resolveOfficialNpmInstallIdentity({
        requestPluginId: params.pluginId,
        entry: canonicalEntry,
        expectedIntegrity: officialInstall.expectedIntegrity,
        npmSpec: officialSpec,
        replaceNpmPackage: true,
      });
    }
  }

  const packageName = resolveUnanimousRecordedNpmPackageName(params.record);
  const entry = packageName
    ? getOfficialExternalPluginCatalogEntryForPackage(packageName)
    : undefined;
  if (!entry) {
    return undefined;
  }
  const officialInstall = resolveOfficialExternalPluginInstall(entry);
  const officialSpec = officialInstall?.npmSpec;
  const officialPackageName = resolveNpmSpecPackageName(officialSpec);
  const canonicalPluginId = resolveOfficialExternalPluginId(entry);
  if (
    !packageName ||
    !officialSpec ||
    officialPackageName !== packageName ||
    !canonicalPluginId ||
    params.pluginId === canonicalPluginId ||
    !resolveOfficialExternalPluginLegacyIds(entry).includes(params.pluginId)
  ) {
    return undefined;
  }
  return resolveOfficialNpmInstallIdentity({
    requestPluginId: params.pluginId,
    entry,
    expectedIntegrity: officialInstall.expectedIntegrity,
    npmSpec: officialSpec,
  });
}

export function resolveTrustedSourceLinkedOfficialSkillHubInstall(params: {
  pluginId: string;
  record: PluginInstallRecord;
}): { skillhubSpec?: string; npmSpec?: string; expectedIntegrity?: string } | undefined {
  if (params.record.source !== "skillhub") {
    return undefined;
  }
  const entry = getOfficialExternalPluginCatalogEntry(params.pluginId);
  if (!entry) {
    return undefined;
  }
  const install = resolveOfficialExternalPluginInstall(entry);
  const officialSkillHubSpec = install?.skillhubSpec;
  const officialNpmSpec = install?.npmSpec;
  if (!officialSkillHubSpec && !officialNpmSpec) {
    return undefined;
  }
  const officialNames = [
    resolveSkillHubSpecPackageName(officialSkillHubSpec),
    resolveNpmSpecPackageName(officialNpmSpec),
    entry.name,
  ].filter((value): value is string => Boolean(value));
  if (officialNames.length === 0) {
    return undefined;
  }
  if (params.record.skillhubPackage === undefined && params.record.spec === undefined) {
    return undefined;
  }
  const recordedPackageNames = resolveRecordedSkillHubPackageNames(params.record);
  if (
    !hasTrustedSkillHubSourceAuthority(
      params.record,
      officialSkillHubSpec,
      install?.expectedIntegrity,
    ) ||
    !recordedPackageNames ||
    recordedPackageNames.length === 0 ||
    !recordedPackageNames.every((name) => officialNames.includes(name))
  ) {
    return undefined;
  }
  return {
    ...(officialSkillHubSpec ? { skillhubSpec: officialSkillHubSpec } : {}),
    ...(officialNpmSpec ? { npmSpec: officialNpmSpec } : {}),
    ...(officialNpmSpec && install?.expectedIntegrity
      ? { expectedIntegrity: install.expectedIntegrity }
      : {}),
  };
}

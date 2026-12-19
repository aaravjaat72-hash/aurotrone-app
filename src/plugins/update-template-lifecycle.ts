import { parseSkillHubPluginSpec } from "../infra/skillhub-spec.js";
import { formatErrorMessage } from "../infra/errors.js";
import { withAuroPackageLifecycleLease } from "../state/auro-package-lifecycle-lease.js";

type SkillHubInstallRecord = {
  source?: string;
  skillhubPackage?: string;
  spec?: string;
  resolvedSpec?: string;
};

export function resolveRecordedSkillHubPackage(record: SkillHubInstallRecord): string | undefined {
  if (record.source !== "skillhub") {
    return undefined;
  }
  return (
    record.skillhubPackage ??
    parseSkillHubPluginSpec(record.spec ?? "")?.name ??
    parseSkillHubPluginSpec(record.resolvedSpec ?? "")?.name
  );
}

export async function runPluginUpdateWithSkillHubLease<T>(params: {
  pluginId: string;
  skillhubPackage?: string;
  dryRun: boolean;
  beforePersistentEffect?: () => void;
  run: () => Promise<T>;
}): Promise<T | { kind: "exception"; message: string; error: unknown }> {
  try {
    if (!params.skillhubPackage || params.dryRun) {
      return await params.run();
    }
    return await withAuroPackageLifecycleLease(
      { kind: "plugin", source: "skillhub", ref: params.skillhubPackage },
      async () => {
        params.beforePersistentEffect?.();
        return await params.run();
      },
    );
  } catch (error) {
    return {
      kind: "exception",
      message: `Failed to ${params.dryRun ? "check" : "update"} ${params.pluginId}: ${formatErrorMessage(error)}`,
      error,
    };
  }
}

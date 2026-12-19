import path from "node:path";
import { stableStringify } from "@aurotrone/normalization-core";
import type { PackageDirInstallTransaction } from "../../infra/install-package-dir.js";
import { resolveSkillHubSkillStatusLinkSync } from "./skillhub-status.js";
import {
  readSkillHubSkillsLockfile,
  replaceSkillHubSkillLockEntryExpected,
} from "./skillhub-store.js";
import { planSkillHubSkillUninstall } from "./skillhub-uninstall.js";
import type { SkillHubSkillLockEntry } from "./workspace-types.js";

export async function rollbackDeferredSkillInstall(params: {
  workspaceDir: string;
  slug: string;
  version: string;
  integrity: string;
  previous: SkillHubSkillLockEntry;
  installed?: SkillHubSkillLockEntry;
  transaction: PackageDirInstallTransaction;
  verifyInstalled: boolean;
  assertCurrent?: () => void;
}): Promise<void> {
  if (!params.assertCurrent) {
    throw new Error("Deferred skill rollback requires a live owner guard.");
  }
  params.assertCurrent();
  const current = (await readSkillHubSkillsLockfile(params.workspaceDir)).skills[params.slug];
  const hasInstalledEntry =
    params.installed && stableStringify(current) === stableStringify(params.installed);
  if (!hasInstalledEntry && stableStringify(current) !== stableStringify(params.previous)) {
    throw new Error(`Skill ${JSON.stringify(params.slug)} tracking changed during rollback.`);
  }
  if (params.verifyInstalled) {
    if (!hasInstalledEntry) {
      throw new Error(`Skill ${JSON.stringify(params.slug)} tracking changed during rollback.`);
    }
    const targetDir = path.join(params.workspaceDir, "skills", params.slug);
    const link = resolveSkillHubSkillStatusLinkSync({
      workspaceDir: params.workspaceDir,
      skillDir: targetDir,
      skillKey: params.slug,
    });
    const planned = await planSkillHubSkillUninstall({
      workspaceDir: params.workspaceDir,
      slug: params.slug,
      expectedVersion: params.version,
    });
    if (!link?.valid || link.artifact?.integrity !== params.integrity || !planned.ok) {
      throw new Error(`Skill ${JSON.stringify(params.slug)} changed after its Template upgrade.`);
    }
  }
  await params.transaction.rollback(params.assertCurrent);
  if (hasInstalledEntry && params.installed) {
    await replaceSkillHubSkillLockEntryExpected({
      workspaceDir: params.workspaceDir,
      slug: params.slug,
      expected: params.installed,
      replacement: params.previous,
      assertCurrent: params.assertCurrent,
    });
  }
}

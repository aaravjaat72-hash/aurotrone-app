import fs from "node:fs/promises";
import path from "node:path";
import { writeJson } from "../../infra/json-files.js";
import { untrackSkillHubSkill } from "./skillhub-store.js";
import type { WorkspaceSkillLifecycle } from "./workspace-types.js";

export type { SkillSourceOrigin } from "./workspace-types.js";

export async function recordSkillSourceInstall(
  params: Parameters<WorkspaceSkillLifecycle["recordSkillSourceInstall"]>[0],
): Promise<void> {
  await Promise.all([
    fs.rm(path.join(params.targetDir, ".skillhub"), { recursive: true, force: true }),
    fs.rm(path.join(params.targetDir, ".aurodhub"), { recursive: true, force: true }),
  ]);
  await writeJson(path.join(params.targetDir, ".aurotrone", "source-origin.json"), params.origin, {
    trailingNewline: true,
  });
  await untrackSkillHubSkill(params.workspaceDir, params.origin.slug);
}

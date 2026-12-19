import { isRecord as isJsonObject } from "@aurotrone/normalization-core/record-coerce";
import { SkillHubSourceError } from "./skillhub-source-artifact.js";

export function parseTemplateManifestSummary(value: unknown): {
  id: string;
  name?: string;
  description?: string;
} {
  if (!isJsonObject(value) || value.schemaVersion !== 1) {
    throw new SkillHubSourceError(
      "skillhub_manifest_summary_missing",
      "SkillHub did not return a validated Template summary.",
    );
  }
  const { agent, workspace, packages } = value;
  const isCount = (count: unknown): count is number =>
    typeof count === "number" && Number.isSafeInteger(count) && count >= 0;
  if (
    !isJsonObject(agent) ||
    typeof agent.id !== "string" ||
    !agent.id ||
    (agent.name !== undefined && typeof agent.name !== "string") ||
    (agent.description !== undefined && typeof agent.description !== "string") ||
    !isJsonObject(workspace) ||
    !Array.isArray(workspace.bootstrapFiles) ||
    !workspace.bootstrapFiles.every((file) => typeof file === "string") ||
    !isCount(workspace.fileCount) ||
    !isJsonObject(packages) ||
    !isCount(packages.skillCount) ||
    !isCount(packages.pluginCount) ||
    !isCount(value.mcpServerCount) ||
    !isCount(value.cronJobCount)
  ) {
    throw new SkillHubSourceError(
      "skillhub_manifest_summary_missing",
      "SkillHub did not return a validated Template summary.",
    );
  }
  return {
    id: agent.id,
    ...(agent.name !== undefined ? { name: agent.name } : {}),
    ...(agent.description !== undefined ? { description: agent.description } : {}),
  };
}

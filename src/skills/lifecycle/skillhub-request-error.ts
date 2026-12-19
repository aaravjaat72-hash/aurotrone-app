import { formatCliCommand } from "../../cli/command-format.js";
import { SkillHubRequestError } from "../../infra/skillhub-client.js";
import { formatErrorMessage } from "../../infra/errors.js";

export function formatSkillHubSkillRequestError(
  error: unknown,
  params: { slug: string; operation: "install" | "verify" },
): string {
  if (!(error instanceof SkillHubRequestError)) {
    return formatErrorMessage(error);
  }
  const skillPath = `/api/v1/skills/${encodeURIComponent(params.slug)}`;
  if (
    error.status === 404 &&
    (error.requestPath.endsWith(skillPath) ||
      error.requestPath.endsWith(`${skillPath}/install`) ||
      error.requestPath.endsWith(`${skillPath}/verify`))
  ) {
    return `Skill "${params.slug}" not found on SkillHub. Run \`${formatCliCommand(`aurotrone skills search ${params.slug}`)}\` to find the right skill reference.`;
  }
  const action = params.operation === "install" ? "installing" : "verifying";
  if (error.status === 401) {
    return `SkillHub authentication failed while ${action} skill "${params.slug}". Authenticate with SkillHub and try again.`;
  }
  if (error.status === 403) {
    return `SkillHub denied access while ${action} skill "${params.slug}". Check your SkillHub access and try again.`;
  }
  if (error.status === 429) {
    return `SkillHub rate limit reached while ${action} skill "${params.slug}". Wait and try again later.`;
  }
  if (error.status >= 500) {
    return `SkillHub is temporarily unavailable while ${action} skill "${params.slug}". Try again later.`;
  }
  return `SkillHub could not ${params.operation} skill "${params.slug}". Check the skill reference and try again.`;
}

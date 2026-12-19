import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import type { Command } from "commander";
import { sanitizeForLog } from "../../packages/terminal-core/src/ansi.js";
import {
  SKILLHUB_SKILLS_SH_REF_PREFIX,
  SKILLHUB_SKILLS_SH_TRUST_LABEL,
  SKILLHUB_SKILLS_SH_TRUST_STATE,
} from "../infra/skillhub-skills.js";
import { defaultRuntime } from "../runtime.js";
import { getAsyncWorkSignal } from "../shared/async-work-scope.js";
import { searchSkillsFromSkillHub } from "../skills/lifecycle/skillhub.js";
import { runCommandWithRuntime } from "./cli-utils.js";
import { parseStrictPositiveIntOption } from "./program/helpers.js";
import { formatVersionLabel } from "./version-format.js";

function formatSkillHubSearchText(value: string): string {
  return sanitizeForLog(value.replace(/\s+/gu, " ")).trim();
}

export function registerSkillsSearchCli(skills: Command): void {
  skills
    .command("search")
    .description("Search SkillHub skills")
    .argument("[query...]", "Optional search query")
    .option("--limit <n>", "Max results", (value) => parseStrictPositiveIntOption(value, "--limit"))
    .option("--json", "Output as JSON", false)
    .action(async (queryParts: string[], opts: { limit?: number; json?: boolean }) => {
      await runCommandWithRuntime(defaultRuntime, async () => {
        const signal = getAsyncWorkSignal();
        if (signal?.aborted) {
          return;
        }
        let results: Awaited<ReturnType<typeof searchSkillsFromSkillHub>>;
        try {
          results = await searchSkillsFromSkillHub({
            query: normalizeOptionalString(queryParts.join(" ")),
            limit: opts.limit,
            signal,
          });
        } catch (error) {
          if (signal?.aborted) {
            return;
          }
          throw error;
        }
        if (signal?.aborted) {
          return;
        }
        if (opts.json || skills.opts<{ json?: boolean }>().json) {
          defaultRuntime.writeJson({ results });
          return;
        }
        if (results.length === 0) {
          defaultRuntime.log("No SkillHub skills found.");
          return;
        }
        for (const entry of results) {
          const installRef = normalizeOptionalString(entry.installRef);
          const skillRef = formatSkillHubSearchText(installRef ?? entry.slug);
          const isExternalSource =
            installRef?.startsWith(SKILLHUB_SKILLS_SH_REF_PREFIX) === true &&
            entry.trustState === SKILLHUB_SKILLS_SH_TRUST_STATE;
          const version = entry.version
            ? ` ${formatVersionLabel(formatSkillHubSearchText(entry.version))}`
            : "";
          const summary = entry.summary ? `  ${formatSkillHubSearchText(entry.summary)}` : "";
          const displayName = formatSkillHubSearchText(entry.displayName);
          const trust = isExternalSource ? `  ${SKILLHUB_SKILLS_SH_TRUST_LABEL}` : "";
          defaultRuntime.log(`${skillRef}${version}  ${displayName}${summary}${trust}`);
        }
      });
    });
}

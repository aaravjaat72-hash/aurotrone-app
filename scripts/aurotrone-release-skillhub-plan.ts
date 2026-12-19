#!/usr/bin/env -S node --import tsx
import { pathToFileURL } from "node:url";
import {
  buildAurotroneReleaseSkillHubPlan,
  parseAurotroneReleaseSkillHubPlanArgs,
} from "./lib/aurotrone-release-skillhub-plan.ts";

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = parseAurotroneReleaseSkillHubPlanArgs(process.argv.slice(2));
  const plan = await buildAurotroneReleaseSkillHubPlan(args);
  console.log(JSON.stringify(plan, null, 2));
}

#!/usr/bin/env -S node --import tsx

import { pathToFileURL } from "node:url";
import {
  assertPluginReleaseDependencyFreshness,
  collectSkillHubPublishablePluginPackages,
  collectSkillHubVersionGateErrors,
  assertPluginReleaseVersionFloors,
  parsePluginReleaseArgs,
  resolveSelectedSkillHubPublishablePluginPackages,
} from "./lib/plugin-skillhub-release.ts";
import type { NpmLatestVersionResolver } from "./lib/plugin-npm-release.ts";

export async function runPluginSkillHubReleaseCheck(
  argv: string[],
  options: {
    rootDir?: string;
    resolveLatestVersion?: NpmLatestVersionResolver;
  } = {},
) {
  const { selection, selectionMode, baseRef, headRef } = parsePluginReleaseArgs(argv);
  const rootDir = options.rootDir ?? ".";
  const publishable = collectSkillHubPublishablePluginPackages(rootDir, {
    packageNames:
      selectionMode === "all-publishable" || selection.length === 0 ? undefined : selection,
  });
  const gitRange = baseRef && headRef ? { baseRef, headRef } : undefined;
  const selected = resolveSelectedSkillHubPublishablePluginPackages({
    plugins: publishable,
    selection,
    selectionMode,
    gitRange,
    rootDir,
  });

  if (selectionMode !== undefined || selection.length > 0) {
    assertPluginReleaseVersionFloors(selected, "plugin-skillhub-release-check");
  }
  assertPluginReleaseDependencyFreshness(
    selected,
    "plugin-skillhub-release-check",
    options.resolveLatestVersion,
  );

  if (gitRange) {
    const errors = collectSkillHubVersionGateErrors({
      plugins: publishable,
      gitRange,
      rootDir,
    });
    if (errors.length > 0) {
      throw new Error(
        `plugin-skillhub-release-check: version bumps required before SkillHub publish:\n${errors
          .map((error) => `  - ${error}`)
          .join("\n")}`,
      );
    }
  }

  console.log("plugin-skillhub-release-check: publishable plugin metadata looks OK.");
  if (gitRange && selected.length === 0) {
    console.log(
      `  - no publishable plugin package changes detected between ${gitRange.baseRef} and ${gitRange.headRef}`,
    );
  }
  for (const plugin of selected) {
    console.log(
      `  - ${plugin.packageName}@${plugin.version} (${plugin.channel}, ${plugin.extensionId})`,
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await runPluginSkillHubReleaseCheck(process.argv.slice(2));
}

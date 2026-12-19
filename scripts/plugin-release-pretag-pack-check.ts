#!/usr/bin/env -S node --import tsx

import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { hasUnjoinedWork, runManagedCommand } from "./lib/managed-child-process.mts";
import { collectSkillHubPublishablePluginPackages } from "./lib/plugin-skillhub-release.ts";
import { collectPublishablePluginPackages } from "./lib/plugin-npm-release.ts";

const DEFAULT_SKILLHUB_CLI_PACKAGE = "skillhub@0.27.0";
const PLUGIN_RELEASE_PRETAG_COMMAND_TIMEOUT_MS = 10 * 60_000;

type PluginReleasePretagPackTarget = {
  packageDir: string;
  packageName: string;
  packSkillHub: boolean;
  packNpm: boolean;
};

export function pluginReleasePretagExitCode(error: unknown): number {
  if (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "number" &&
    Number.isInteger(error.code) &&
    error.code >= 0 &&
    error.code <= 255
  ) {
    return error.code;
  }
  return 1;
}

function collectPluginReleasePretagPackTargets(
  rootDir = resolve("."),
): PluginReleasePretagPackTarget[] {
  const targets = new Map<string, PluginReleasePretagPackTarget>();

  for (const plugin of collectPublishablePluginPackages(rootDir)) {
    targets.set(plugin.packageDir, {
      packageDir: plugin.packageDir,
      packageName: plugin.packageName,
      packSkillHub: false,
      packNpm: true,
    });
  }
  for (const plugin of collectSkillHubPublishablePluginPackages(rootDir)) {
    const existing = targets.get(plugin.packageDir);
    targets.set(plugin.packageDir, {
      packageDir: plugin.packageDir,
      packageName: plugin.packageName,
      packSkillHub: true,
      packNpm: existing?.packNpm ?? false,
    });
  }

  return [...targets.values()].toSorted((left, right) =>
    left.packageName.localeCompare(right.packageName),
  );
}

async function runCommand(
  command: string,
  args: string[],
  params: {
    commandLabel: string;
    cwd: string;
    env?: NodeJS.ProcessEnv;
    quietStdout?: boolean;
    stage: string;
    timeoutMs: number;
  },
): Promise<void> {
  let status: number;
  try {
    status = await runManagedCommand({
      args,
      bin: command,
      cwd: params.cwd,
      env: params.env,
      shell: false,
      requireProcessTreeExit: process.platform !== "win32",
      stdio: params.quietStdout ? ["inherit", "ignore", "inherit"] : "inherit",
      timeoutMs: params.timeoutMs,
    });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ETIMEDOUT")) {
      throw error;
    }
    throw Object.assign(
      new Error(`${params.stage} timed out after ${params.timeoutMs}ms: ${params.commandLabel}`),
      { code: "ETIMEDOUT" as const },
    );
  }
  if (status !== 0) {
    throw Object.assign(
      new Error(`${params.stage} failed with exit code ${status}: ${params.commandLabel}`),
      { code: status },
    );
  }
}

export async function runPluginReleasePretagPackCheck(
  rootDir = resolve("."),
  options: { timeoutMs?: number } = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? PLUGIN_RELEASE_PRETAG_COMMAND_TIMEOUT_MS;
  const targets = collectPluginReleasePretagPackTargets(rootDir);
  const tempRoot = mkdtempSync(join(tmpdir(), "aurotrone-plugin-pretag-pack-"));
  const wrapperDir = join(tempRoot, "bin");
  mkdirSync(wrapperDir);
  const auroHubWrapper = join(wrapperDir, "skillhub");
  writeFileSync(
    auroHubWrapper,
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      'exec npm exec --yes --package "${SKILLHUB_CLI_PACKAGE}" -- skillhub "$@"',
      "",
    ].join("\n"),
  );
  chmodSync(auroHubWrapper, 0o755);

  let unjoinedWork = false;
  try {
    const packEnv = {
      ...process.env,
      SKILLHUB_CLI_PACKAGE: process.env.SKILLHUB_CLI_PACKAGE?.trim() || DEFAULT_SKILLHUB_CLI_PACKAGE,
      PATH: `${wrapperDir}${delimiter}${process.env.PATH ?? ""}`,
    };
    const prebuiltPackEnv = {
      ...packEnv,
      AUROTRONE_PLUGIN_NPM_RUNTIME_BUILD: "0",
    };
    for (const [index, target] of targets.entries()) {
      console.log(`plugin runtime build: ${target.packageName}`);
      await runCommand(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/check-plugin-npm-runtime-builds.mts",
          "--package",
          target.packageDir,
        ],
        {
          commandLabel: `node --import tsx scripts/check-plugin-npm-runtime-builds.mts --package ${target.packageDir}`,
          cwd: rootDir,
          stage: `plugin runtime build for ${target.packageName}`,
          timeoutMs,
        },
      );
      if (target.packNpm) {
        console.log(`npm pack: ${target.packageName}`);
        await runCommand(
          "bash",
          ["scripts/plugin-npm-publish.sh", "--pack-dry-run", target.packageDir],
          {
            commandLabel: `bash scripts/plugin-npm-publish.sh --pack-dry-run ${target.packageDir}`,
            cwd: rootDir,
            env: prebuiltPackEnv,
            quietStdout: true,
            stage: `npm pack for ${target.packageName}`,
            timeoutMs,
          },
        );
      }
      if (target.packSkillHub) {
        const outputDir = join(tempRoot, `skillhub-${index}`);
        console.log(`SkillHub pack: ${target.packageName}`);
        await runCommand(
          "bash",
          ["scripts/plugin-skillhub-publish.sh", "--pack", target.packageDir],
          {
            commandLabel: `bash scripts/plugin-skillhub-publish.sh --pack ${target.packageDir}`,
            cwd: rootDir,
            env: {
              ...prebuiltPackEnv,
              AUROTRONE_SKILLHUB_PACK_OUTPUT_DIR: outputDir,
            },
            quietStdout: true,
            stage: `SkillHub pack for ${target.packageName}`,
            timeoutMs,
          },
        );
      }
    }
  } catch (error) {
    unjoinedWork = hasUnjoinedWork(error);
    throw error;
  } finally {
    if (!unjoinedWork) {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }

  console.log(`plugin-release-pretag-pack-check: packed ${targets.length} publishable plugins.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await runPluginReleasePretagPackCheck();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = pluginReleasePretagExitCode(error);
  }
}

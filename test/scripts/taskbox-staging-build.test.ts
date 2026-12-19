import fs from "node:fs";
import path from "node:path";
import type { InlineConfig } from "tsdown";
import { expect, it } from "vitest";
import { collectPackageDistImportErrors } from "../../scripts/lib/package-dist-imports.mjs";
import buildConfigs from "../../tsdown.config.ts";
import { createScriptTestHarness } from "./test-helpers.js";
import { withFixtureBuild } from "./tsdown-build.test-support.js";

const { createTempDir } = createScriptTestHarness();

it("ships a complete Taskbox staging import closure for worker bootstrap", async () => {
  const selected = buildConfigs.find(
    (config) =>
      config.entry && typeof config.entry === "object" && "taskbox-wrapper" in config.entry,
  );
  if (!selected) {
    throw new Error("Missing Taskbox wrapper build config");
  }
  const outDir = fs.realpathSync(createTempDir("taskbox-staging-build-"));
  const buildOptions: InlineConfig = {
    ...selected,
    entry: Object.fromEntries(
      Object.entries(selected.entry!).filter(([name]) => name.startsWith("taskbox-")),
    ),
    outDir,
    dts: false,
    sourcemap: false,
  };
  await withFixtureBuild(buildOptions, (bundles) => {
    const chunks = bundles.flatMap((bundle) => bundle.chunks);
    const files = chunks.map((chunk) => `dist/${chunk.fileName}`);
    expect(files).toContain("dist/taskbox-wrapper.js");
    expect(files).toContain("dist/taskbox-staging-writer-owner.js");
    expect(
      collectPackageDistImportErrors({
        files,
        readText: (file) => fs.readFileSync(path.join(outDir, file.slice(5)), "utf8"),
      }),
    ).toEqual([]);
  });
});

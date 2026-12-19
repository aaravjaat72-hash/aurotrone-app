#!/usr/bin/env node
import { runTsxCliShim } from "./lib/tsx-cli-shim.mjs";

await runTsxCliShim(import.meta.url, {
  implementation: "./taskbox-wrapper.mts",
  detached: process.platform !== "win32",
  terminationOwner: "implementation",
  toolingDependencies: "taskbox",
  failureTool: "taskbox",
});

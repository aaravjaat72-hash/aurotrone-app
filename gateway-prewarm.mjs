import { flushCompileCache } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveAurotroneCliRespawn } from "./cli-invocation.mjs";
import {
  enableAurotroneCompileCache,
  resolveAurotroneCompileCacheDirectory,
  resolveAurotroneCompileCacheRespawnEnv,
} from "./node-compile-cache.mjs";

const directory = resolveAurotroneCompileCacheDirectory({
  installRoot: fileURLToPath(new URL(".", import.meta.url)),
  prewarm: true,
});
const respawnEnv = resolveAurotroneCompileCacheRespawnEnv({ directory });
if (respawnEnv) {
  const { runRespawnedChild } = await import("./node-runtime-recovery.mjs");
  await runRespawnedChild(
    resolveAurotroneCliRespawn({
      entryPath: fileURLToPath(import.meta.url),
      execArgv: [],
      args: [],
      env: respawnEnv,
    }),
  );
} else if (directory) {
  enableAurotroneCompileCache({ directory });
  // Import only: do not start a Gateway or read its configuration/state.
  await import("./dist/gateway-prewarm.js");
  flushCompileCache();
}

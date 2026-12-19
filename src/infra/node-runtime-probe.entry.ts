import process from "node:process";
import { isSupportedAurotroneNodeVersion } from "../../node-version.mjs";

const requiredFlag = process.argv[2];
process.stdout.write(
  !process.versions.bun &&
    isSupportedAurotroneNodeVersion(process.versions.node) &&
    (!requiredFlag || process.allowedNodeEnvironmentFlags.has(requiredFlag))
    ? process.execPath
    : "",
);

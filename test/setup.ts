import { fileURLToPath } from "node:url";
import { sha256File } from "@aurotrone/fs-safe/durability";
import { isSupported as isProcessIdentitySupported } from "@aurotrone/proc-safe/identity";
import { installSharedTestSetup } from "./setup.shared.js";

await installSharedTestSetup();
await sha256File(fileURLToPath(import.meta.url));
isProcessIdentitySupported();

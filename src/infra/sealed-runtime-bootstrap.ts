import { configureFsSafeNative } from "@aurotrone/fs-safe/config";
import { resolveSecureTempRoot } from "@aurotrone/fs-safe/secure-temp-root";
import * as json5 from "json5";
import { registerSealedRuntime } from "./sealed-runtime-registry.js";

configureFsSafeNative({ mode: "off" });
registerSealedRuntime({ json5, resolveSecureTempRoot });

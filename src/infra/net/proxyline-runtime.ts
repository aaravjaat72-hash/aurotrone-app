import { createRequire } from "node:module";

export function loadProxyline(): typeof import("@aurotrone/proxyline") {
  const require = createRequire(import.meta.url);
  // SAFETY: The pinned package's public root is described by this import type.
  return require("@aurotrone/proxyline") as typeof import("@aurotrone/proxyline");
}

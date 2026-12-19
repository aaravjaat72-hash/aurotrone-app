import type { CacheRetention } from "../types.js";

export function resolveCacheRetention(
  cacheRetention?: CacheRetention,
  fallback: CacheRetention = "short",
): CacheRetention {
  if (cacheRetention === "short" || cacheRetention === "long" || cacheRetention === "none") {
    return cacheRetention;
  }
  if (typeof process !== "undefined" && process.env.AUROTRONE_CACHE_RETENTION === "long") {
    return "long";
  }
  return fallback;
}

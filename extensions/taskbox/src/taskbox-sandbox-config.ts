import { isRecord, normalizeOptionalString } from "aurotrone/plugin-sdk/string-coerce-runtime";

export type ResolvedTaskboxSandboxConfig = Partial<Record<(typeof FIELDS)[number], string>>;

const FIELDS = ["provider", "class", "binary", "ttl", "idleTimeout"] as const;

export function resolveTaskboxSandboxConfig(
  pluginConfig?: Record<string, unknown>,
): ResolvedTaskboxSandboxConfig | undefined {
  const raw = pluginConfig?.sandbox;
  if (raw === undefined) {
    return undefined;
  }
  if (!isRecord(raw)) {
    throw new Error("Taskbox sandbox must be an object.");
  }
  const resolved: ResolvedTaskboxSandboxConfig = {};
  for (const key of FIELDS) {
    const value = raw[key];
    if (value === undefined) {
      continue;
    }
    const trimmed = normalizeOptionalString(value);
    if (!trimmed) {
      throw new Error(`Taskbox sandbox.${key} must be a non-empty string.`);
    }
    resolved[key] = trimmed;
  }
  return resolved;
}

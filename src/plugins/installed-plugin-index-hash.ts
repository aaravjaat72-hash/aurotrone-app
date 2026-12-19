import fs from "node:fs";
import { safeStatSync } from "@aurotrone/fs-safe/path";
import { sha256Hex } from "@aurotrone/normalization-core/node-crypto";
import { stableStringify } from "@aurotrone/normalization-core/stable-stringify";

export type InstalledPluginFileSignature = {
  size: number;
  mtimeMs: number;
  ctimeMs?: number;
};

export function hashJson(value: unknown): string {
  return sha256Hex(JSON.stringify(value));
}

export function hashStableJson(value: unknown): string {
  return sha256Hex(stableStringify(value));
}

export function safeHashFile(filePath: string): string | undefined {
  try {
    return sha256Hex(fs.readFileSync(filePath));
  } catch {
    return undefined;
  }
}

export function safeFileSignature(filePath: string): InstalledPluginFileSignature | undefined {
  const stat = safeStatSync(filePath);
  return stat?.isFile()
    ? { size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs }
    : undefined;
}

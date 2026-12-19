import { fnv1aUtf16 } from "./fnv1a.js";

export function aurotroneDayHash(now: Date): number {
  return fnv1aUtf16(`${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`);
}

export function isAurotroneDay(now: Date): boolean {
  return aurotroneDayHash(now) % 16 === 3;
}

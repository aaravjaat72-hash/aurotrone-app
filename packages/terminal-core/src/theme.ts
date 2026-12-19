import chalk, { Chalk } from "chalk";
import { AUROTRONE_PALETTE } from "./palette.js";

const hasForceColor =
  typeof process.env.FORCE_COLOR === "string" &&
  process.env.FORCE_COLOR.trim().length > 0 &&
  process.env.FORCE_COLOR.trim() !== "0";

const baseChalk = process.env.NO_COLOR && !hasForceColor ? new Chalk({ level: 0 }) : chalk;

const hex = (value: string) => baseChalk.hex(value);

export const theme = {
  accent: hex(AUROTRONE_PALETTE.accent),
  accentBright: hex(AUROTRONE_PALETTE.accentBright),
  accentDim: hex(AUROTRONE_PALETTE.accentDim),
  info: hex(AUROTRONE_PALETTE.info),
  success: hex(AUROTRONE_PALETTE.success),
  warn: hex(AUROTRONE_PALETTE.warn),
  error: hex(AUROTRONE_PALETTE.error),
  muted: hex(AUROTRONE_PALETTE.muted),
  heading: baseChalk.bold.hex(AUROTRONE_PALETTE.accent),
  command: hex(AUROTRONE_PALETTE.accentBright),
  option: hex(AUROTRONE_PALETTE.warn),
} as const;

export const isRich = () => baseChalk.level > 0;

export const colorize = (rich: boolean, color: (value: string) => string, value: string) =>
  rich ? color(value) : value;

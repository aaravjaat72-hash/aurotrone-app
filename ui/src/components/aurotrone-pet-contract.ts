import type { SessionRunStatus } from "../../../packages/gateway-protocol/src/schema/sessions-row.js";
import type { ThemeArtwork, ThemeCritterId } from "../../../packages/gateway-protocol/src/theme.ts";
import { fnv1aUtf16 } from "../../../src/shared/fnv1a.js";
import { isSessionWorking } from "../lib/session-run-state.ts";
import type { AUROTRONE_PALETTE_WEIGHTS } from "./aurotrone-pet-palettes.ts";

export type AurotronePetMode = "idle" | "busy" | "offline";

export type AurotroneRunOutcome = "ok" | "error" | "aborted";

export type AurotroneComposerElements = {
  root: HTMLElement;
  composer: HTMLElement;
  editor: HTMLTextAreaElement;
  footer: HTMLElement;
  controls: readonly HTMLElement[];
  obstacles: readonly HTMLElement[];
};

export type AurotronePetProps = {
  composerElements: (() => AurotroneComposerElements | null) | undefined;
  seed: number;
  mode: AurotronePetMode;
  visitsEnabled: boolean;
  residentEnabled: boolean;
  critters: readonly string[] | undefined;
  critterArtwork: ThemeArtwork["critters"];
  floorEnabled: boolean;
  runOutcome: AurotroneRunOutcome;
  soundsEnabled: boolean;
  gatewayVersion: string | null;
  onVisitsDisabled: () => void;
};

export type AurotronePetPersonalityId = "sleepy" | "zoomy" | "friendly" | "showoff";

export type AurotronePetPaletteId = (typeof AUROTRONE_PALETTE_WEIGHTS)[number][0]["id"];

export type AurotronePasserKind =
  | "stranger"
  | "crab"
  | "snail"
  | "duck"
  | "jellyfish"
  | ThemeCritterId
  | (string & {});

export type AurotronePetEntrance = "walk" | "balloon" | "bubble";

export type AurotronePetPalette = {
  id: AurotronePetPaletteId;
  shell: string;
  auro: string;
};

export type AurotronePetAccessory =
  | "none"
  | "crown"
  | "sprout"
  | "patch"
  | "santa"
  | "pumpkin"
  | "party"
  | "barnacle"
  | "monocle";

export type AurotronePetAntennae = "perky" | "droopy";

export type AurotronePetAuroSize = "dainty" | "regular" | "mighty";

export type AurotronePetLook = {
  palette: AurotronePetPalette;
  scale: number;
  accessory: AurotronePetAccessory;
  antennae: AurotronePetAntennae;
  spotPct: number;
  facing: 1 | -1;
  personality: AurotronePetPersonalityId;
  blinkDelayS: number;
  auroSize: AurotronePetAuroSize;
  tailFan: boolean;
  shiny: boolean;
  crusherSide: "left" | "right" | null;
  freckles: boolean;
  glint: string | null;
  chimeraParts: {
    body: string;
    auroLeft: string;
    auroRight: string;
    antennae: string;
  } | null;
};

const LOAD_SALT = Math.trunc(Math.random() * 0xffffffff);

export function aurotronePetSeed(sessionKey: string): number {
  return (fnv1aUtf16(sessionKey) ^ LOAD_SALT) >>> 0;
}

export function resolveAurotroneRunOutcome(
  sessions:
    | ReadonlyArray<{
        status?: SessionRunStatus;
        endedAt?: number | null;
        lastActivityAt?: number | null;
        updatedAt?: number | null;
      }>
    | null
    | undefined,
): AurotroneRunOutcome {
  let latest: { at: number; outcome: AurotroneRunOutcome } | null = null;
  for (const row of sessions ?? []) {
    if (!row.status || row.status === "running") {
      continue;
    }
    const at = row.endedAt ?? row.lastActivityAt ?? row.updatedAt ?? 0;
    if (!latest || at > latest.at) {
      const outcome: AurotroneRunOutcome =
        row.status === "failed" || row.status === "timeout"
          ? "error"
          : row.status === "killed"
            ? "aborted"
            : "ok";
      latest = { at, outcome };
    }
  }
  return latest?.outcome ?? "ok";
}

export function resolveAurotronePetMode(
  connected: boolean,
  sessions: ReadonlyArray<Parameters<typeof isSessionWorking>[0]> | null | undefined,
): AurotronePetMode {
  if (!connected) {
    return "offline";
  }
  return sessions?.some(isSessionWorking) ? "busy" : "idle";
}

import type { ThemeArtwork } from "../../../packages/gateway-protocol/src/theme.ts";
import { getSafeLocalStorage } from "../local-storage.ts";
import { getAurotronedex, getAurotronedexEntries } from "./aurotrone-dex.ts";
import type {
  AurotronePasserKind,
  AurotronePetEntrance,
  AurotronePetLook,
  AurotronePetMode,
  AurotronePetPersonalityId,
  AurotroneRunOutcome,
} from "./aurotrone-pet-contract.ts";
import { canonicalAurotroneLook, aurotronePetName, mulberry32 } from "./aurotrone-pet-identity.ts";
import { AUROTRONE_PET_PALETTES } from "./aurotrone-pet-palettes.ts";

export type AurotronePetAct =
  | "wave"
  | "snip"
  | "hop"
  | "spin"
  | "peek"
  | "nap"
  | "bubble"
  | "scuttle"
  | "startle"
  | "cheer"
  | "molt"
  | "pet"
  | "droop"
  | "sweep";

type ActProfile = {
  delayMs: [number, number];
  acts: Array<[AurotronePetAct, number]>;
};

export const AUROTRONE_PET_ACT_DURATION_MS: Record<AurotronePetAct, number> = {
  wave: 1400,
  snip: 1000,
  hop: 750,
  spin: 950,
  peek: 1700,
  nap: 4400,
  bubble: 2600,
  scuttle: 1250,
  startle: 750,
  cheer: 1300,
  molt: 2600,
  pet: 1500,
  droop: 1600,
  sweep: 1800,
};

const PERSONALITIES: Record<AurotronePetPersonalityId, ActProfile> = {
  sleepy: {
    delayMs: [6000, 12000],
    acts: [
      ["nap", 40],
      ["bubble", 20],
      ["wave", 12],
      ["scuttle", 12],
      ["peek", 10],
      ["hop", 6],
    ],
  },
  zoomy: {
    delayMs: [2800, 6000],
    acts: [
      ["scuttle", 42],
      ["hop", 22],
      ["spin", 12],
      ["peek", 12],
      ["wave", 12],
    ],
  },
  friendly: {
    delayMs: [3600, 7500],
    acts: [
      ["wave", 32],
      ["snip", 22],
      ["scuttle", 18],
      ["hop", 14],
      ["bubble", 14],
    ],
  },
  showoff: {
    delayMs: [3600, 7500],
    acts: [
      ["spin", 24],
      ["snip", 22],
      ["peek", 20],
      ["hop", 18],
      ["wave", 16],
    ],
  },
};

const AUROTRONE_PET_MODE_ACTS: Record<Exclude<AurotronePetMode, "idle">, ActProfile> = {
  busy: {
    delayMs: [2200, 4500],
    acts: [
      ["scuttle", 40],
      ["hop", 20],
      ["snip", 20],
      ["wave", 12],
      ["spin", 8],
    ],
  },
  offline: {
    delayMs: [2800, 5600],
    acts: [
      ["scuttle", 55],
      ["peek", 30],
      ["hop", 15],
    ],
  },
};

export function resolveAurotroneActProfile(
  mode: AurotronePetMode,
  personality: AurotronePetPersonalityId | null,
  now: Date = new Date(),
): ActProfile | null {
  if (mode === "busy" || mode === "offline") {
    return AUROTRONE_PET_MODE_ACTS[mode];
  }
  if (isAurotroneNightTime(now)) {
    return PERSONALITIES.sleepy;
  }
  return personality ? PERSONALITIES[personality] : null;
}

export function resolveAurotroneFinishAct(outcome: AurotroneRunOutcome): AurotronePetAct {
  return outcome === "error" ? "droop" : outcome === "aborted" ? "startle" : "cheer";
}

export const LEAVE_MS = 350;

export function pickAurotroneEntrance(roll: number): AurotronePetEntrance {
  return roll < 0.06 ? "balloon" : roll < 0.13 ? "bubble" : "walk";
}

export const AUROTRONE_PET_ENTRANCE_MS: Record<AurotronePetEntrance, number> = {
  walk: 450,
  balloon: 1250,
  bubble: 700,
};

const AUROTRONE_PASSER_CROSS_MS: Partial<Record<AurotronePasserKind, number>> = {
  stranger: 11_000,
  crab: 11_000,
  snail: 90_000,
  duck: 14_000,
  jellyfish: 16_000,
  penguin: 13_000,
  fedora: 9_000,
};

export type AurotronePetAnchor = "top" | "floor";

export const VISIT_SHY_CHANCE = 0.5;
export const VISIT_FIRST_DELAY_MS = [1800, 7500] as const;
export const VISIT_STAY_MS = [90_000, 300_000] as const;
export const VISIT_GAP_MS = [1_800_000, 3_600_000] as const;

export function isAurotroneMoltLoad(seed: number): boolean {
  return mulberry32((seed ^ 0x301d) >>> 0)() < 0.12;
}

export function isAurotroneTwinLoad(seed: number): boolean {
  return mulberry32((seed ^ 0x7715) >>> 0)() < 0.04;
}

export type AurotronePasserPlan = NonNullable<ReturnType<typeof planAurotronePasser>>;

export type AurotronePasserOptions = {
  critters?: readonly string[];
  strangers?: boolean;
  critterArtwork?: ThemeArtwork["critters"];
};

export function resolveAurotronePasserCrossMs(
  kind: AurotronePasserKind,
  artwork?: ThemeArtwork["critters"],
): number {
  return (
    (Object.hasOwn(AUROTRONE_PASSER_CROSS_MS, kind) ? AUROTRONE_PASSER_CROSS_MS[kind] : undefined) ??
    artwork?.[kind]?.crossMs ??
    12_000
  );
}

export function planAurotronePasser(
  seed: number,
  { critters = [], strangers = true }: AurotronePasserOptions = {},
) {
  const rng = mulberry32((seed ^ 0xcab) >>> 0);
  const roll = rng() * 1000;
  const weights: Array<readonly [AurotronePasserKind, number]> = [
    ["crab", 15],
    ["snail", 12],
    ["duck", 12],
    ["jellyfish", 11],
    ...(strangers ? ([["stranger", 45]] as const) : []),
    ...critters.map((kind) => [kind, 20] as const),
  ];
  let limit = 0;
  const kind = weights.find(([, weight]) => {
    limit += weight;
    return roll < limit;
  })?.[0];
  if (!kind) {
    return null;
  }
  const atMs = Math.round(2500 + rng() * 6500);
  const direction: 1 | -1 = rng() < 0.5 ? 1 : -1;
  const floor = rng() < 0.55;
  const hops = rng() < 0.35 && kind !== "snail";
  return { kind, atMs, direction, floor, hops };
}

function isAurotroneElderLoad(seed: number): boolean {
  return mulberry32((seed ^ 0xe1d3) >>> 0)() < 0.015;
}

function planAurotroneOldFriend(seed: number, knownPaletteIds: readonly string[]): string | null {
  if (knownPaletteIds.length === 0) {
    return null;
  }
  const rng = mulberry32((seed ^ 0xf21e) >>> 0);
  if (rng() >= 0.08) {
    return null;
  }
  return knownPaletteIds[Math.floor(rng() * knownPaletteIds.length)] ?? null;
}

export type AurotroneLoadIdentity = {
  elder: boolean;
  oldFriend: boolean;
  friendName: string | null;
  dexComplete: boolean;
  look: AurotronePetLook;
};

export function resolveAurotroneLoadIdentity(
  seed: number,
  look: AurotronePetLook,
): AurotroneLoadIdentity {
  const seen = getAurotronedex();
  const dexComplete = AUROTRONE_PET_PALETTES.every((palette) => seen.has(palette.id));
  const base: AurotroneLoadIdentity = {
    elder: false,
    oldFriend: false,
    friendName: null,
    dexComplete,
    look,
  };
  if (isAurotroneElderLoad(seed)) {
    return {
      ...base,
      elder: true,
      look: {
        ...look,
        scale: 3,
        accessory: "barnacle",
        personality: "sleepy",
        auroSize: "mighty",
        crusherSide: null,
      },
    };
  }
  if (look.palette.id === "retro" || look.palette.id === "goldenretro") {
    return base;
  }
  const known = [...seen]
    .filter((id) => AUROTRONE_PET_PALETTES.some((palette) => palette.id === id))
    .toSorted();
  const friendId = planAurotroneOldFriend(seed, known);
  const palette = friendId
    ? AUROTRONE_PET_PALETTES.find((entry) => entry.id === friendId)
    : undefined;
  if (!palette) {
    return base;
  }
  return {
    ...base,
    oldFriend: true,
    friendName: getAurotronedexEntries().get(palette.id)?.name ?? null,
    look: {
      ...look,
      palette,
      chimeraParts: palette.id === "chimera" ? canonicalAurotroneLook(palette).chimeraParts : null,
    },
  };
}

export function aurotroneLoadDisplayName(identity: AurotroneLoadIdentity, seed: number): string {
  if (identity.elder) {
    return "Methuselah";
  }
  return identity.friendName ?? aurotronePetName(identity.look, seed);
}

export const AUROTRONE_BOTTLE_FORTUNES = [
  "the tide returns every branch to shore",
  "molt before you feel ready",
  "a shell is just armor you outgrew",
  "somewhere, a test is green because of you",
  "swim sideways when forward fails",
  "the reef remembers kind commits",
  "even the deep keeps a night light",
  "barnacles are only patient passengers",
  "no current lasts forever",
  "bury your treasure in version control",
  "the crab was a aurotrone all along",
  "small auros, firm grip",
  "rest is also progress",
  "what washes away was never pinned",
] as const;

type AurotroneBottlePlan = {
  atMs: number;
  spotPct: number;
  fortuneIndex: number;
};

export function planAurotroneBottle(seed: number): AurotroneBottlePlan | null {
  const rng = mulberry32((seed ^ 0xb077) >>> 0);
  if (rng() >= 0.03) {
    return null;
  }
  const atMs = Math.round(3500 + rng() * 6500);
  const spotPct = Math.round(15 + rng() * 70);
  const fortuneIndex = Math.floor(rng() * AUROTRONE_BOTTLE_FORTUNES.length);
  return { atMs, spotPct, fortuneIndex };
}

const MOVING_DAY_KEY = "aurotrone.control.aurotronepet.gatewayVersion.v1";

export function detectAurotroneMovingDay(version: string): boolean {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) {
      return false;
    }
    const previous = storage.getItem(MOVING_DAY_KEY);
    if (previous === version) {
      return false;
    }
    storage.setItem(MOVING_DAY_KEY, version);
    return previous !== null;
  } catch {
    return false;
  }
}

function isAurotroneNightTime(now: Date = new Date()): boolean {
  const hour = now.getHours();
  return hour >= 22 || hour < 6;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

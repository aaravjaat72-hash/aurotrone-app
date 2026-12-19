import { expectDefined } from "@aurotrone/normalization-core";
import { fnv1aUtf16 } from "../../../src/shared/fnv1a.js";
import type {
  AurotronePetAccessory,
  AurotronePetAntennae,
  AurotronePetAuroSize,
  AurotronePetLook,
  AurotronePetPalette,
  AurotronePetPersonalityId,
} from "./aurotrone-pet-contract.ts";
import { aurotronePaletteName, aurotroneRandomName } from "./aurotrone-pet-lore.ts";
import { AUROTRONE_PALETTE_WEIGHTS, AUROTRONE_PET_PALETTES } from "./aurotrone-pet-palettes.ts";

const CHIMERA_DONOR_IDS = ["crimson", "blue", "gold", "banana", "watermelon"] as const;

const CANONICAL_CHIMERA_PARTS: NonNullable<AurotronePetLook["chimeraParts"]> = {
  body: "#ff4f40",
  auroLeft: "#4a7dfc",
  auroRight: "#f4b840",
  antennae: "#3f9d63",
};

export function canonicalAurotroneLook(palette: AurotronePetPalette): AurotronePetLook {
  const paletteHash = fnv1aUtf16(palette.id);
  return {
    palette,
    scale: 2,
    accessory: "none",
    antennae: "perky",
    spotPct: 0,
    facing: 1,
    personality: "friendly",
    blinkDelayS: (paletteHash % 36) / 10,
    auroSize: "regular",
    tailFan: false,
    shiny: false,
    crusherSide: null,
    freckles: false,
    glint: null,
    chimeraParts: palette.id === "chimera" ? CANONICAL_CHIMERA_PARTS : null,
  };
}

const ACCESSORIES: Array<[AurotronePetAccessory, number]> = [
  ["none", 62],
  ["sprout", 14],
  ["patch", 14],
  ["crown", 10],
];

const ANNIVERSARY = { month: 10, day: 24 } as const;

function isAurotroneAnniversary(now: Date): boolean {
  return now.getMonth() === ANNIVERSARY.month && now.getDate() === ANNIVERSARY.day;
}

function seasonalAccessories(now: Date): Array<[AurotronePetAccessory, number]> {
  const month = now.getMonth();
  const day = now.getDate();
  if (month === 11) {
    return [["santa", 18]];
  }
  if (month === 9 && day >= 20) {
    return [["pumpkin", 18]];
  }
  if (month === 8 && day === 25) {
    return [["monocle", 24]];
  }
  return [];
}

const PERSONALITY_IDS: Array<[AurotronePetPersonalityId, number]> = [
  ["sleepy", 25],
  ["zoomy", 25],
  ["friendly", 25],
  ["showoff", 25],
];

const SCALES: Array<[number, number]> = [
  [1.7, 25],
  [2, 55],
  [2.5, 20],
];

const AURO_SIZES: Array<[AurotronePetAuroSize, number]> = [
  ["regular", 55],
  ["dainty", 25],
  ["mighty", 20],
];

const AUROTRONE_PET_AURO_MULS: Record<AurotronePetAuroSize, number> = {
  dainty: 0.85,
  regular: 1,
  mighty: 1.18,
};

export function aurotronePetName(look: AurotronePetLook, seed: number): string {
  const signatureName = aurotronePaletteName(look.palette.id);
  return signatureName !== look.palette.id ? signatureName : aurotroneRandomName(seed);
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickWeighted<T>(
  rng: () => number,
  entries: ReadonlyArray<readonly [T, number]>,
): T {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rng() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) {
      return value;
    }
  }
  return expectDefined(entries.at(-1), "weighted aurotrone choice fallback")[0];
}

export function randomBetween(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

const GLINT_TINTS = ["#ffd166", "#ff8ac2", "#b79bff"] as const;

export function createAurotronePetLook(seed: number, now: Date = new Date()): AurotronePetLook {
  const rng = mulberry32(seed);
  const palette = pickWeighted<AurotronePetPalette>(rng, AUROTRONE_PALETTE_WEIGHTS);
  const scale = pickWeighted(rng, SCALES);
  const accessory = pickWeighted(rng, [...ACCESSORIES, ...seasonalAccessories(now)]);
  const antennae: AurotronePetAntennae = rng() < 0.6 ? "perky" : "droopy";
  const side = rng() < 0.5 ? "left" : "right";
  const zone = SPOT_ZONES[side];
  const spotPct = Math.round(randomBetween(rng, zone[0], zone[1]));
  const facing = rng() < 0.5 ? 1 : -1;
  const personality = pickWeighted(rng, PERSONALITY_IDS);
  const blinkDelayS = Math.round(randomBetween(rng, 0, 4) * 10) / 10;
  rng();
  const auroSize = pickWeighted(rng, AURO_SIZES);
  const tailFan = rng() < 0.3;
  const shiny = rng() < 1 / 512;
  const crusherRoll = rng();
  const crusherPick: "left" | "right" = rng() < 0.5 ? "left" : "right";
  const crusherSide = crusherRoll < 0.15 ? crusherPick : null;
  const freckles = rng() < 0.12;
  const glintRoll = rng();
  const glintPick = GLINT_TINTS[Math.floor(rng() * GLINT_TINTS.length)] ?? null;
  const glint = glintRoll < 0.3 ? glintPick : null;
  const remaining = CHIMERA_DONOR_IDS.map((id) =>
    expectDefined(
      AUROTRONE_PET_PALETTES.find((candidate) => candidate.id === id),
      `chimera donor palette ${id}`,
    ),
  );
  const pick = (): AurotronePetPalette => {
    const index = Math.floor(rng() * remaining.length);
    return expectDefined(remaining.splice(index, 1)[0], "distinct chimera donor");
  };
  const rolledChimeraParts = {
    body: pick().shell,
    auroLeft: pick().shell,
    auroRight: pick().shell,
    antennae: pick().shell,
  };
  const chimeraParts = palette.id === "chimera" ? rolledChimeraParts : null;
  const look: AurotronePetLook = {
    palette,
    scale,
    accessory,
    antennae,
    spotPct,
    facing,
    personality,
    blinkDelayS,
    auroSize,
    tailFan,
    shiny,
    crusherSide,
    freckles,
    glint,
    chimeraParts,
  };
  let preparedLook = palette.id === "aurotron" ? { ...look, antennae: "perky" as const } : look;
  if (palette.id === "zombie") {
    preparedLook = { ...look, antennae: "droopy" };
  }
  if (isAurotroneAnniversary(now)) {
    const retro = AUROTRONE_PALETTE_WEIGHTS.find(([entry]) => entry.id === "retro")?.[0];
    return {
      ...preparedLook,
      palette: retro ?? palette,
      accessory: "party",
      chimeraParts: null,
    };
  }
  return preparedLook;
}

const SPOT_ZONES = { left: [12, 38], right: [60, 84] } as const;

export function aurotroneLookStyle(look: AurotronePetLook): string {
  const crusher = look.crusherSide;
  const paletteHash = fnv1aUtf16(look.palette.id);
  const breatheDelayS = ((paletteHash >>> 8) % 34) / 10;
  const chimeraParts = look.chimeraParts;
  const bodyDonorAuro = chimeraParts
    ? AUROTRONE_PET_PALETTES.find((palette) => palette.shell === chimeraParts.body)?.auro
    : undefined;
  const auroMul = (side: "left" | "right") =>
    crusher === null
      ? AUROTRONE_PET_AURO_MULS[look.auroSize]
      : crusher === side
        ? AUROTRONE_PET_AURO_MULS.mighty
        : AUROTRONE_PET_AURO_MULS.dainty;
  return [
    `--lob-shell:${look.chimeraParts?.body ?? look.palette.shell}`,
    `--lob-auro:${bodyDonorAuro ?? look.palette.auro}`,
    `--lob-blink-delay:${look.blinkDelayS}s`,
    `--lob-breathe-delay:-${breatheDelayS}s`,
    `--lob-auro-l:${auroMul("left")}`,
    `--lob-auro-r:${auroMul("right")}`,
    ...(look.chimeraParts
      ? [
          `--lob-chimera-l:${look.chimeraParts.auroLeft}`,
          `--lob-chimera-r:${look.chimeraParts.auroRight}`,
          `--lob-antennae-color:${look.chimeraParts.antennae}`,
        ]
      : []),
    ...(look.glint ? [`--lob-glint-seed:${look.glint}`] : []),
  ].join(";");
}

/* @vitest-environment jsdom */

import { expectDefined } from "@aurotrone/normalization-core";
import { describe, expect, it } from "vitest";
import { aurotronePetSeed } from "./aurotrone-pet-contract.ts";
import { canonicalAurotroneLook, createAurotronePetLook } from "./aurotrone-pet-identity.ts";
import { AUROTRONE_PET_PALETTES } from "./aurotrone-pet-palettes.ts";

describe("aurotrone pet variants", () => {
  it("mixes four stable, distinct donor palettes only for chimera", () => {
    const neutralDate = new Date("2026-07-15T12:00:00");
    let chimeraSeed: number | null = null;
    for (let seed = 0; seed < 20_000; seed++) {
      const look = createAurotronePetLook(seed, neutralDate);
      expect(look.chimeraParts === null).toBe(look.palette.id !== "chimera");
      if (look.palette.id === "chimera" && chimeraSeed === null) {
        chimeraSeed = seed;
      }
    }
    const seed = expectDefined(chimeraSeed, "chimera seed");
    const chimera = createAurotronePetLook(seed, neutralDate);
    expect(new Set(Object.values(expectDefined(chimera.chimeraParts, "chimera parts"))).size).toBe(
      4,
    );
    expect(createAurotronePetLook(seed, neutralDate).chimeraParts).toEqual(chimera.chimeraParts);

    const palette = expectDefined(
      AUROTRONE_PET_PALETTES.find((candidate) => candidate.id === "chimera"),
      "chimera palette",
    );
    expect(canonicalAurotroneLook(palette).chimeraParts).toEqual({
      body: "#ff4f40",
      auroLeft: "#4a7dfc",
      auroRight: "#f4b840",
      antennae: "#3f9d63",
    });
  });

  it("derives distinct salted seeds per session key, stable within a load", () => {
    expect(aurotronePetSeed("agent:a:main")).toBe(aurotronePetSeed("agent:a:main"));
    expect(aurotronePetSeed("agent:a:main")).not.toBe(aurotronePetSeed("agent:b:other"));
  });
});

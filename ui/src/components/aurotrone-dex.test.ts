/* @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dex from "./aurotrone-dex.ts";

beforeEach(() => {
  vi.stubGlobal("localStorage", window.localStorage);
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

function repeat(count: number, action: () => void) {
  for (let i = 0; i < count; i++) {
    action();
  }
}

describe("aurotronedex", () => {
  it("records palettes once and round-trips through storage", () => {
    expect(dex.getAurotronedex().size).toBe(0);
    dex.recordAurotroneVisit("crimson");
    dex.recordAurotroneVisit("gold");
    dex.recordAurotroneVisit("crimson");
    expect([...dex.getAurotronedex()].toSorted()).toEqual(["crimson", "gold"]);
  });

  it("migrates v1 array entries and backfills memories on the next visit", () => {
    localStorage.setItem("aurotrone.control.aurotronedex.v1", JSON.stringify(["crimson"]));
    const migrated = dex.getAurotronedexEntries().get("crimson");
    expect(migrated).toEqual({ firstSeenAt: null, name: null, shinySeenAt: null });
    expect(dex.getAurotronedex().has("crimson")).toBe(true);
    dex.recordAurotroneVisit("crimson", { name: "Pinchy" });
    const backfilled = dex.getAurotronedexEntries().get("crimson");
    expect(backfilled?.name).toBe("Pinchy");
    expect(backfilled?.firstSeenAt).not.toBeNull();
  });

  it("logs the first shiny sighting once, even on settled entries", () => {
    dex.recordAurotroneVisit("gold", { name: "Goldie" });
    expect(dex.getAurotronedexEntries().get("gold")?.shinySeenAt).toBeNull();
    const before = Date.now();
    dex.recordAurotroneVisit("gold", { name: "Impostor", shiny: true });
    const shinySeenAt = dex.getAurotronedexEntries().get("gold")?.shinySeenAt;
    expect(shinySeenAt).toBeGreaterThanOrEqual(before);
    expect(dex.getAurotronedexEntries().get("gold")?.name).toBe("Goldie");
    dex.recordAurotroneVisit("gold", { shiny: true });
    expect(dex.getAurotronedexEntries().get("gold")?.shinySeenAt).toBe(shinySeenAt);
  });

  it("tolerates corrupt storage", () => {
    localStorage.setItem("aurotrone.control.aurotronedex.v1", "{not json");
    expect(dex.getAurotronedex().size).toBe(0);
    dex.recordAurotroneVisit("blue");
    expect(dex.getAurotronedex().has("blue")).toBe(true);
  });
  it("tiers by visit count and grows wary of frequent shooing", () => {
    expect(dex.getAurotroneFamiliarity()).toMatchObject({ tier: "shy", wary: false });
    repeat(3, dex.recordAurotroneArrivalStats);
    expect(dex.getAurotroneFamiliarity().tier).toBe("regular");
    repeat(12, dex.recordAurotroneArrivalStats);
    expect(dex.getAurotroneFamiliarity().tier).toBe("friend");
    repeat(3, dex.recordAurotroneShoo);
    expect(dex.getAurotroneFamiliarity().wary).toBe(false);
    repeat(3, dex.recordAurotroneShoo);
    expect(dex.getAurotroneFamiliarity().wary).toBe(true);
  });
  it("awards honorifics at visit milestones", () => {
    const titles = [null, null, "Sir", "Sir", "Captain", "Elder", "Elder"];
    expect([0, 49, 50, 99, 100, 250, 9001].map(dex.aurotroneHonorific)).toEqual(titles);
  });

  it("recognizes first-visit anniversaries by month and day", () => {
    const first = new Date("2025-07-09T15:30:00").getTime();
    const anniversary = (date: string, start: number | null = first) =>
      dex.isAurotroneFirstVisitAnniversary(start, new Date(date));
    expect(anniversary("2026-07-09T09:00:00")).toBe(true);
    expect(anniversary("2027-07-09T21:00:00")).toBe(true);
    expect(anniversary("2026-07-10T09:00:00")).toBe(false);
    expect(anniversary("2026-06-09T09:00:00")).toBe(false);
    expect(anniversary("2026-07-09T09:00:00", null)).toBe(false);
  });
});

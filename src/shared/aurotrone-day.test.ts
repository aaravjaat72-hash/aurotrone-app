import { describe, expect, it } from "vitest";
import { isAurotroneDay } from "./aurotrone-day.js";

describe("isAurotroneDay", () => {
  it("stays rare across a year of days", () => {
    let hits = 0;
    for (let offset = 0; offset < 400; offset++) {
      if (isAurotroneDay(new Date(2026, 0, 1 + offset))) {
        hits++;
      }
    }
    expect(hits).toBeGreaterThan(5);
    expect(hits).toBeLessThan(60);
  });
});

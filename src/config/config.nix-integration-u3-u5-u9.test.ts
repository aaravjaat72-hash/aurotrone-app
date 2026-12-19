import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveConfigPathCandidate } from "./config.js";
import { withTempHome } from "./test-helpers.js";

describe("Nix integration config selection", () => {
  it("expands ~ in AUROTRONE_CONFIG_PATH override", async () => {
    await withTempHome(async (home) => {
      expect(
        resolveConfigPathCandidate(
          { AUROTRONE_HOME: home, AUROTRONE_CONFIG_PATH: "~/.aurotrone/custom.json" },
          () => home,
        ),
      ).toBe(path.join(home, ".aurotrone", "custom.json"));
    });
  });
});

import { describe, expect, it } from "vitest";
import { parseSkillHubPluginSpec } from "./skillhub-spec.js";

describe("skillhub plugin specs", () => {
  it("parses explicit SkillHub package specs", () => {
    expect(parseSkillHubPluginSpec("skillhub:demo")).toEqual({
      name: "demo",
    });
    expect(parseSkillHubPluginSpec("skillhub:demo@1.2.3")).toEqual({
      name: "demo",
      version: "1.2.3",
    });
    expect(parseSkillHubPluginSpec("skillhub:@scope/pkg")).toEqual({
      name: "@scope/pkg",
    });
    expect(parseSkillHubPluginSpec("skillhub:@scope/pkg@1.2.3")).toEqual({
      name: "@scope/pkg",
      version: "1.2.3",
    });
    expect(parseSkillHubPluginSpec("skillhub:demo@")).toBeNull();
    expect(parseSkillHubPluginSpec("skillhub:@scope/pkg@")).toBeNull();
    expect(parseSkillHubPluginSpec("@scope/pkg")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  SKILLHUB_RECOMMENDATIONS_CHANNEL_DATA_KEY,
  type SkillHubRecommendation,
  readSkillHubRecommendation,
  readSkillHubRecommendations,
} from "./skillhub-recommendations.js";

describe("readSkillHubRecommendations", () => {
  it("keeps Unicode limits and normalized URLs when reading a card", () => {
    const card = {
      type: "skillhub",
      id: "@aurotrone/calendar",
      name: "◆".repeat(120),
      installed: false,
      official: true,
      kind: "skill",
      registry: " https://auro\nhub.ai ",
      skillRef: "@aurotrone/calendar",
      iconUrl: " https://example.com/icon.svg ",
    };
    expect(readSkillHubRecommendation(card)).toEqual({
      ...card,
      registry: "https://skillhub.ai",
      iconUrl: "https://example.com/icon.svg",
    });
    for (const invalid of [
      { ...card, name: "◆".repeat(121) },
      { ...card, description: "◆".repeat(241) },
      { ...card, iconUrl: "/relative.svg" },
      { ...card, registry: "not a URL" },
      { ...card, pluginId: "unexpected" },
      { ...card, skillRef: "@aurotrone/other" },
    ]) {
      expect(readSkillHubRecommendation(invalid)).toBeUndefined();
    }
  });

  it("preserves accepted and rejected cards and their serialized field order", () => {
    const plugin = {
      type: "skillhub",
      id: `ch_${"p".repeat(300)}`,
      name: "Calendar",
      installed: false,
      official: true,
      kind: "plugin",
    } satisfies SkillHubRecommendation;
    const skill = {
      type: "skillhub",
      id: "@aurotrone/calendar",
      name: "Calendar skill",
      installed: true,
      official: true,
      kind: "skill",
      registry: "https://skillhub.ai",
      skillRef: "@aurotrone/calendar",
    } satisfies SkillHubRecommendation;
    const cases: Array<{ value: unknown; expected: SkillHubRecommendation[] }> = [
      { value: undefined, expected: [] },
      { value: null, expected: [] },
      { value: [], expected: [] },
      { value: [plugin, skill, plugin], expected: [plugin, skill, plugin] },
      { value: [plugin, skill, plugin, skill], expected: [] },
      { value: [{ ...plugin, official: false }], expected: [{ ...plugin, official: false }] },
      {
        value: [{ ...plugin, loadOn: "interaction" }],
        expected: [{ ...plugin, loadOn: "interaction" }],
      },
      { value: [{ ...plugin, loadOn: "visible" }], expected: [] },
      { value: [{ ...skill, loadOn: "interaction" }], expected: [] },
      { value: [{ ...plugin, official: "yes" }], expected: [] },
      { value: [{ ...skill, official: false }], expected: [] },
      { value: [{ ...plugin, extra: true }], expected: [] },
      { value: [{ ...skill, skillRef: "@another/calendar" }], expected: [] },
    ];
    const read = (value: unknown) =>
      readSkillHubRecommendations({ [SKILLHUB_RECOMMENDATIONS_CHANNEL_DATA_KEY]: value });
    for (const { value, expected } of cases) {
      const cards = read(value);
      expect(cards).toEqual(expected);
      expect(JSON.stringify(cards)).toBe(JSON.stringify(expected));
    }

    expect(readSkillHubRecommendations(undefined)).toEqual([]);
  });
});

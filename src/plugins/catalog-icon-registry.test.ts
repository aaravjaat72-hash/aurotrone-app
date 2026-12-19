import { describe, expect, it } from "vitest";
import {
  registerSkillHubCatalogIconUrls,
  resolveSkillHubCatalogIconUrl,
} from "./catalog-icon-registry.js";

describe("SkillHub catalog icon registry", () => {
  it("only resolves exact HTTPS URLs learned from catalog responses", () => {
    registerSkillHubCatalogIconUrls([
      "https://cdn.example.com/icon.svg",
      "http://cdn.example.com/insecure.svg",
    ]);

    expect(resolveSkillHubCatalogIconUrl("https://cdn.example.com/icon.svg")).toBe(
      "https://cdn.example.com/icon.svg",
    );
    expect(resolveSkillHubCatalogIconUrl("https://cdn.example.com/other.svg")).toBeUndefined();
    expect(resolveSkillHubCatalogIconUrl("http://cdn.example.com/insecure.svg")).toBeUndefined();
    for (const invalid of [
      "https://[invalid/icon.svg",
      "https://user:password@cdn.example.com/icon.svg",
      "https://cdn.example.com/icon.svg#fragment",
      `${" ".repeat(2048)}https://cdn.example.com/icon.svg`,
    ]) {
      registerSkillHubCatalogIconUrls([invalid]);
      expect(resolveSkillHubCatalogIconUrl(invalid)).toBeUndefined();
    }
  });

  it("retains the latest 1024 registered URLs without promoting reads", () => {
    const iconUrl = (index: number) => `https://cdn.example.com/retained-icon-${index}.svg`;
    registerSkillHubCatalogIconUrls(Array.from({ length: 1024 }, (_, index) => iconUrl(index)));
    registerSkillHubCatalogIconUrls([iconUrl(0)]);
    expect(resolveSkillHubCatalogIconUrl(iconUrl(1))).toBe(iconUrl(1));

    registerSkillHubCatalogIconUrls([iconUrl(1024)]);

    expect(resolveSkillHubCatalogIconUrl(iconUrl(1))).toBeUndefined();
    expect(resolveSkillHubCatalogIconUrl(iconUrl(0))).toBe(iconUrl(0));
    expect(resolveSkillHubCatalogIconUrl(iconUrl(2))).toBe(iconUrl(2));
  });
});

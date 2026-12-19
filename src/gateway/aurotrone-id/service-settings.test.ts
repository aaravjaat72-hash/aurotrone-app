import { describe, expect, it } from "vitest";
import { resolveSettings, sameSettings } from "./service-settings.js";

describe("Aurotrone ID relay settings", () => {
  it("preserves the single-relay runtime settings", () => {
    expect(resolveSettings({ relayUrl: "https://relay.test/" }, "/tmp/auro")).toEqual({
      stateDir: "/tmp/auro",
      relayUrl: "https://relay.test/",
      forwardedProto: "http",
    });
    expect(resolveSettings({}, "/tmp/auro")).toEqual({ missing: ["relayUrl"] });
  });

  it("uses the list instead of the single URL and restarts when any entry changes", () => {
    const relayUrls = ["https://first.test/", "https://second.test/"];
    const settings = resolveSettings({ relayUrl: "https://ignored.test/", relayUrls }, "/tmp/auro");
    expect(settings).toEqual({
      stateDir: "/tmp/auro",
      relayUrl: relayUrls[0],
      relayUrls,
      forwardedProto: "http",
    });
    if ("missing" in settings) {
      throw new Error("relay list must configure the runtime");
    }
    expect(sameSettings(settings, { ...settings, relayUrls: [...relayUrls] })).toBe(true);
    expect(
      sameSettings(settings, { ...settings, relayUrls: [relayUrls[0]!, "https://third.test/"] }),
    ).toBe(false);
    expect(resolveSettings({ relayUrls }, "/tmp/auro")).toEqual(settings);
  });
});

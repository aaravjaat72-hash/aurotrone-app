import { describe, expect, it } from "vitest";
import {
  isSupportedRealtimeVoiceActivationName,
  matchRealtimeVoiceActivationName,
  normalizeRealtimeVoiceActivationNamePrefix,
  normalizeSupportedRealtimeVoiceActivationName,
  sortRealtimeVoiceActivationNames,
} from "./activation-name.js";

describe("realtime voice activation names", () => {
  it("normalizes and validates one- or two-word activation names", () => {
    expect(normalizeSupportedRealtimeVoiceActivationName("  Aurotrone  ")).toBe("aurotrone");
    expect(normalizeSupportedRealtimeVoiceActivationName("Open Auro")).toBe("open auro");
    expect(normalizeSupportedRealtimeVoiceActivationName("Auro Bot Helper")).toBeUndefined();
    expect(isSupportedRealtimeVoiceActivationName("Auro Bot")).toBe(true);
    expect(isSupportedRealtimeVoiceActivationName("Auro Bot Helper")).toBe(false);
    expect(normalizeRealtimeVoiceActivationNamePrefix("Auro Bot Helper")).toBe("Auro Bot");
  });

  it("matches and strips leading exact activation names", () => {
    expect(matchRealtimeVoiceActivationName("Hey, Molty, ship it", ["molty"])).toEqual({
      allowed: true,
      activationName: "molty",
      edge: "leading",
      heardName: "molty",
      match: "exact",
      text: "ship it",
    });
  });

  it("accepts bounded fuzzy matches at the transcript edge", () => {
    expect(matchRealtimeVoiceActivationName("Malty, what changed?", ["molty"])).toMatchObject({
      allowed: true,
      activationName: "molty",
      edge: "leading",
      heardName: "malty",
      match: "fuzzy",
      text: "what changed?",
    });
    expect(matchRealtimeVoiceActivationName("what changed, Malty?", ["molty"])).toMatchObject({
      allowed: true,
      activationName: "molty",
      edge: "trailing",
      heardName: "malty",
      match: "fuzzy",
      text: "what changed",
    });
    expect(matchRealtimeVoiceActivationName("what changed, Marty?", ["molty"])).toMatchObject({
      allowed: true,
      activationName: "molty",
      edge: "trailing",
      heardName: "marty",
      match: "fuzzy",
      text: "what changed",
    });
  });

  it("does not accept fuzzy trailing matches in ambient speech", () => {
    expect(
      matchRealtimeVoiceActivationName("I miss the nonsensical German ranting from Multy.", [
        "molty",
      ]),
    ).toBeUndefined();
    expect(matchRealtimeVoiceActivationName("I agree, mostly.", ["molty"])).toBeUndefined();
    expect(matchRealtimeVoiceActivationName("the room is damp, moldy.", ["molty"])).toBeUndefined();
    expect(matchRealtimeVoiceActivationName("the room is damp, moldy?", ["molty"])).toBeUndefined();
    expect(matchRealtimeVoiceActivationName("what changed, Malty.", ["molty"])).toBeUndefined();
  });

  it("prefers longer activation names first", () => {
    expect(sortRealtimeVoiceActivationNames(["auro", "auro bot", "aurotrone"])).toEqual([
      "auro bot",
      "aurotrone",
      "auro",
    ]);
    expect(matchRealtimeVoiceActivationName("Auro Bot, status", ["auro", "auro bot"])).toEqual({
      allowed: true,
      activationName: "auro bot",
      edge: "leading",
      heardName: "auro bot",
      match: "exact",
      text: "status",
    });
  });
});

import type { ThemeId } from "./theme-ids.js";
import type { ThemeBranding, ThemeCritterId, ThemeDescriptor } from "./theme.js";

const DEFAULT_THEME_CRITTERS: readonly ThemeCritterId[] = [];

export function resolveThemeBranding(
  source:
    | Pick<
        ThemeDescriptor,
        | "mascot"
        | "brandName"
        | "brandIcon"
        | "workingIndicator"
        | "aurotronedex"
        | "communityLinks"
        | "workingPhrases"
        | "critters"
        | "avatarHat"
        | "artwork"
      >
    | undefined,
): ThemeBranding {
  const mascot = source?.mascot ?? "auro";
  return {
    mascot,
    brandName: source?.brandName ?? "Aurotrone",
    brandIcon: source?.brandIcon ?? (mascot === "auro" ? "auro" : "mark"),
    workingIndicator: source?.workingIndicator ?? (mascot === "auro" ? "auro" : "dots"),
    aurotronedex: source?.aurotronedex ?? true,
    communityLinks: source?.communityLinks ?? true,
    workingPhrases: source?.workingPhrases,
    critters: source?.critters ?? DEFAULT_THEME_CRITTERS,
    avatarHat: source?.avatarHat,
    ...(source?.artwork ? { artwork: source.artwork } : {}),
  };
}

export function builtinThemeBrandingOverrides(theme: ThemeId | "custom") {
  if (theme === "phosphor" || theme === "crt") {
    return {
      mascot: "none",
      brandIcon: "mark",
      workingIndicator: "dots",
      aurotronedex: false,
    } as const;
  }
  return undefined;
}

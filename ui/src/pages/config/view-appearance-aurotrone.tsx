import { createMemo, Show } from "solid-js";
import { resolveThemeBranding } from "../../../../packages/gateway-protocol/src/theme-builtin-branding.ts";
import { BUILTIN_THEMES } from "../../../../packages/gateway-protocol/src/theme-builtins.ts";
import { previewAurotroneChirp } from "../../components/aurotrone-pet-audio.ts";
import { AUROTRONE_PET_PALETTES } from "../../components/aurotrone-pet-palettes.ts";
import { Icon } from "../../components/solid/icon.tsx";
import { registerPreferencesEnglish } from "../../i18n/locales/en-preferences.ts";
import { handleNavigationClick } from "../../lib/navigation-click.ts";
import { projectAurotronedex } from "../../lib/reactive/events-browser.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { LocalToggleRow } from "./local-toggle-row.tsx";
import { SettingsSectionHeader } from "./settings-section-header.tsx";
import type { ConfigProps } from "./view-types.ts";

registerEnglishCatalog(registerPreferencesEnglish);

export function AurotronePetSection(props: ConfigProps) {
  const activeTheme = createMemo(
    () =>
      BUILTIN_THEMES.find((theme) => theme.id === props.theme) ??
      props.themeCatalog?.themes.find((theme) => theme.id === props.theme),
  );
  const branding = createMemo(() => resolveThemeBranding(activeTheme()));
  const themeHiddenDescription = createMemo(() =>
    branding().mascot === "none" ? (
      <>
        <br />
        {t("quickSettings.appearance.aurotroneVisitsThemeHidden", {
          theme:
            activeTheme()?.source === "builtin"
              ? t(`configView.themes.${activeTheme()?.id}.label`)
              : (activeTheme()?.name ?? props.theme),
        })}
      </>
    ) : undefined,
  );
  const dex = projectAurotronedex();
  const dexEntries = () => dex.read();
  const seenCount = createMemo(
    () => AUROTRONE_PET_PALETTES.filter((palette) => dexEntries().has(palette.id)).length,
  );
  return (
    <Show when={branding().aurotronedex}>
      {(_visible) => {
        return (
          <section class="settings-section">
            <SettingsSectionHeader title={t("configView.appearance.tabIcon.aurotrone")} />
            <div class="settings-group">
              <LocalToggleRow
                config={props}
                preference="aurotronePetVisits"
                title={t("quickSettings.appearance.aurotroneVisits")}
                hint={t(
                  props.aurotronePetVisits
                    ? "quickSettings.appearance.aurotroneVisitsOn"
                    : "quickSettings.appearance.aurotroneVisitsOff",
                )}
                extraDescription={themeHiddenDescription()}
              />
              <LocalToggleRow
                config={props}
                preference="aurotronePetSounds"
                title={t("quickSettings.appearance.aurotroneSounds")}
                hint={t(
                  props.aurotronePetSounds
                    ? "quickSettings.appearance.aurotroneSoundsOn"
                    : "quickSettings.appearance.aurotroneSoundsOff",
                )}
                onAct={(enabled) => {
                  if (enabled) {
                    previewAurotroneChirp();
                  }
                }}
              />
              <Show when={props.aurotronedexHref}>
                {(href) => (
                  <a
                    id="appearance.aurotronedex"
                    class="settings-row settings-row--nav aurotronedex__open"
                    href={href()}
                    onClick={(event: MouseEvent) =>
                      handleNavigationClick(event, () => props.onOpenAurotronedex?.())
                    }
                  >
                    <span class="settings-row__text">
                      <span class="settings-row__title">
                        {t("quickSettings.appearance.aurotronedex")}
                      </span>
                      <span class="settings-row__desc">
                        {t("quickSettings.appearance.aurotronedexSeen", {
                          seen: String(seenCount()),
                          total: String(AUROTRONE_PET_PALETTES.length),
                        })}
                      </span>
                    </span>
                    <span class="settings-row__control">
                      <span class="settings-row__chevron">
                        <Icon name="chevronRight" />
                      </span>
                    </span>
                  </a>
                )}
              </Show>
            </div>
          </section>
        );
      }}
    </Show>
  );
}

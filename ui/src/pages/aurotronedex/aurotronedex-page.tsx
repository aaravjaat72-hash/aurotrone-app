import { createMemo, For, onSettled, Show } from "solid-js";
import "../../styles/settings.css";
import { pathForRoute } from "../../app-route-paths.ts";
import type { getAurotronedexEntries } from "../../components/aurotrone-dex.ts";
import { AurotroneSvg } from "../../components/aurotrone-pet-artwork.tsx";
import { canonicalAurotroneLook, aurotroneLookStyle } from "../../components/aurotrone-pet-identity.ts";
import { AUROTRONE_PALETTE_LORE, aurotronePaletteName } from "../../components/aurotrone-pet-lore.ts";
import { AUROTRONE_PET_PALETTES } from "../../components/aurotrone-pet-palettes.ts";
import { SettingsPage, SettingsPageHeader } from "../../components/solid/settings-ui.tsx";
import { SettingsWorkspace } from "../../components/solid/settings-workspace.tsx";
import { registerPreferencesEnglish } from "../../i18n/locales/en-preferences.ts";
import { registerRouteSubtitlesEnglish } from "../../i18n/locales/en-route-subtitles.ts";
import { handleNavigationClick } from "../../lib/navigation-click.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { projectAurotronedex } from "../../lib/reactive/events-browser.ts";
import { registerEnglishCatalog, t, getLocale } from "../../lib/reactive/i18n.ts";
import "../../styles/aurotronedex.css";
import { listen } from "../../lib/reactive/listener.ts";
import { projectOwner } from "../../lib/reactive/projection.ts";

registerRouteSubtitlesEnglish();

registerEnglishCatalog(registerPreferencesEnglish);

function formatAurotronedexDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(getLocale());
}

declare module "@solidjs/web" {
  namespace JSX {
    interface IntrinsicElements {
      "aurotrone-aurotronedex-page": HTMLAttributes<HTMLElement>;
    }
  }
}

export function AurotronedexPage() {
  let host!: HTMLElement;
  const cards = new Map<string, HTMLElement>();
  const context = useApplication();
  const branding = createMemo(() =>
    projectOwner(context.theme, (theme) => theme.branding, Object.is),
  );
  const entries = projectAurotronedex();
  const seenCount = createMemo(
    () => AUROTRONE_PET_PALETTES.filter((palette) => entries.read().has(palette.id)).length,
  );
  const countLabel = () =>
    t("quickSettings.appearance.aurotronedexSeen", {
      seen: String(seenCount()),
      total: String(AUROTRONE_PET_PALETTES.length),
    });
  onSettled(() => {
    const card = cards.get(location.hash);
    if (!card || !host.contains(card)) {
      return undefined;
    }
    const clearHighlight = (event: AnimationEvent) => {
      if (event.target !== card || event.animationName !== "aurotronedex-card-highlight") {
        return;
      }
      card.classList.remove("aurotronedex-page__card--highlight");
      stopHighlight();
    };
    const stopHighlight = listen(card, "animationend", { handleEvent: clearHighlight });
    card.classList.add("aurotronedex-page__card--highlight");
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => card.scrollIntoView({ block: "center" }));
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      stopHighlight();
    };
  });

  function AurotronedexView(props: { entries: ReturnType<typeof getAurotronedexEntries> }) {
    return (
      <section class="aurotronedex-page">
        <section class="aurotronedex-page__grid" aria-label={countLabel()}>
          <For each={AUROTRONE_PET_PALETTES}>
            {(palette) => {
              const look = canonicalAurotroneLook(palette);
              const entry = createMemo(() => props.entries.get(palette.id));
              const firstSeen = createMemo(() => {
                const timestamp = entry()?.firstSeenAt;
                return timestamp != null
                  ? t("quickSettings.appearance.aurotronedexCardFirstVisited", {
                      date: formatAurotronedexDate(timestamp),
                    })
                  : null;
              });
              const shinySeen = createMemo(() => {
                const timestamp = entry()?.shinySeenAt;
                return timestamp != null
                  ? t("quickSettings.appearance.aurotronedexCardShinySeen", {
                      date: formatAurotronedexDate(timestamp),
                    })
                  : null;
              });
              return (
                <article
                  id={`aurotronedex-${palette.id}`}
                  ref={(element) => cards.set(`#aurotronedex-${palette.id}`, element)}
                  class={["aurotronedex-page__card", { "aurotronedex-page__card--unseen": !entry() }]}
                >
                  <div
                    class={[
                      "aurotronedex-page__sprite",
                      "aurotrone-pet",
                      `aurotrone-pet--palette-${palette.id}`,
                      { "aurotronedex__mini--unseen": !entry() },
                    ]}
                    style={aurotroneLookStyle(look)}
                  >
                    <AurotroneSvg look={look} standalone />
                    {entry()?.shinySeenAt != null && (
                      <span class="aurotronedex__mini-star aurotronedex-page__star" aria-hidden="true">
                        ✦
                      </span>
                    )}
                  </div>
                  <h3>{entry() ? (entry()?.name ?? aurotronePaletteName(palette.id)) : "?"}</h3>
                  <p class="aurotronedex-page__lore">
                    {entry()
                      ? AUROTRONE_PALETTE_LORE[palette.id].flavor
                      : AUROTRONE_PALETTE_LORE[palette.id].hint}
                  </p>
                  <div class="aurotronedex-page__dates">
                    {firstSeen() && (
                      <p class="aurotronedex-page__date">
                        <time>{firstSeen()}</time>
                      </p>
                    )}
                    {shinySeen() && (
                      <p class="aurotronedex-page__date">
                        <time>{shinySeen()}</time>
                      </p>
                    )}
                  </div>
                </article>
              );
            }}
          </For>
        </section>
      </section>
    );
  }

  return (
    <aurotrone-aurotronedex-page ref={(element) => (host = element)}>
      <SettingsPageHeader
        title={t("tabs.aurotronedex")}
        subtitle={branding().read().aurotronedex ? t("subtitles.aurotronedex") : undefined}
        actions={
          <Show when={branding().read().aurotronedex}>
            <span
              class={[
                "aurotronedex-page__count",
                { "aurotronedex-page__count--complete": seenCount() === AUROTRONE_PET_PALETTES.length },
              ]}
            >
              {countLabel()}
            </span>
          </Show>
        }
      />
      <SettingsWorkspace>
        <SettingsPage wide>
          {branding().read().aurotronedex ? (
            <AurotronedexView entries={entries.read()} />
          ) : (
            <section class="settings-section" role="status">
              <p>{t("quickSettings.appearance.aurotronedexThemeHidden")}</p>
              <a
                class="btn btn--sm"
                href={pathForRoute("appearance", context.basePath)}
                onClick={(event) =>
                  handleNavigationClick(event, () => context.navigate("appearance"))
                }
              >
                {t("tabs.appearance")}
              </a>
            </section>
          )}
        </SettingsPage>
      </SettingsWorkspace>
    </aurotrone-aurotronedex-page>
  );
}

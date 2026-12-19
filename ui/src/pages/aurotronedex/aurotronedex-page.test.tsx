/* @vitest-environment jsdom */
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveThemeBranding } from "../../../../packages/gateway-protocol/src/theme.ts";
import type { ApplicationContext, ApplicationTheme } from "../../app/context.ts";
import { getAurotronedexEntries, recordAurotroneVisit } from "../../components/aurotrone-dex.ts";
import { i18n } from "../../i18n/index.ts";
import { ApplicationProvider } from "../../lib/reactive/context.ts";
import { mountSolid } from "../../test-helpers/mount-solid.ts";
import { flush } from "../../test-helpers/solid-settle.ts";
import { AurotronedexPage } from "./aurotronedex-page.tsx";

beforeEach(() => i18n.setLocale("en"));

function theme(aurotronedex: boolean) {
  let branding = { ...resolveThemeBranding(undefined), aurotronedex };
  const listeners = new Set<() => void>();
  return {
    // SAFETY: Aurotronedex consumes only branding and its subscription from the theme owner.
    source: {
      get branding() {
        return branding;
      },
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as ApplicationTheme,
    publish(visible: boolean) {
      branding = { ...branding, aurotronedex: visible };
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

function mountAurotronedex(
  source: Pick<ApplicationContext, "theme"> = { theme: theme(true).source },
) {
  // SAFETY: This page reads only theme, base path, and navigation from the application.
  const context = {
    get theme() {
      return source.theme;
    },
    basePath: "",
    navigate: () => {},
  } as unknown as ApplicationContext;
  return mountSolid(() => (
    <ApplicationProvider value={context}>
      <AurotronedexPage />
    </ApplicationProvider>
  ));
}

it("follows the replacement theme's Aurotronedex availability", () => {
  const first = theme(true);
  const second = theme(false);
  const [current, setCurrent] = createSignal(first.source);
  const view = mountAurotronedex({
    get theme() {
      return current();
    },
  });
  flush();
  expect(
    view.container.querySelector("aurotrone-aurotronedex-page .aurotronedex-page__grid"),
  ).not.toBeNull();
  setCurrent(second.source);
  flush();
  expect(view.container.querySelector(".aurotronedex-page__grid")).toBeNull();
  first.publish(true);
  flush();
  expect(view.container.querySelector(".aurotronedex-page__grid")).toBeNull();
  second.publish(true);
  flush();
  expect(view.container.querySelector(".aurotronedex-page__grid")).not.toBeNull();
});

it.each(["shown", "hidden", "disposed"] as const)(
  "follows the initial card hash only once (%s)",
  async (mode) => {
    const previousUrl = location.href;
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    history.replaceState(null, "", "#aurotronedex-blue");
    const current = theme(mode !== "hidden");
    const view = mountAurotronedex({ theme: current.source });
    try {
      await Promise.resolve();
      flush();
      if (mode === "hidden") {
        current.publish(true);
        flush();
      }
      const card = view.container.querySelector<HTMLElement>("#aurotronedex-blue")!;
      const scroll = vi.fn();
      card.scrollIntoView = scroll;
      expect(card.classList.contains("aurotronedex-page__card--highlight")).toBe(mode !== "hidden");
      vi.advanceTimersByTime(16);
      expect(scroll).not.toHaveBeenCalled();
      if (mode === "disposed") {
        view.unmount();
      }
      vi.advanceTimersByTime(16);
      expect(scroll).toHaveBeenCalledTimes(mode === "shown" ? 1 : 0);
      if (mode !== "shown") {
        return;
      }
      expect(scroll).toHaveBeenLastCalledWith({ block: "center" });
      card.dispatchEvent(Object.assign(new Event("animationend"), { animationName: "other" }));
      expect(card.classList.contains("aurotronedex-page__card--highlight")).toBe(true);
      card.dispatchEvent(
        Object.assign(new Event("animationend"), { animationName: "aurotronedex-card-highlight" }),
      );
      expect(card.classList.contains("aurotronedex-page__card--highlight")).toBe(false);

      history.replaceState(null, "", "#aurotronedex-crimson");
      current.publish(false);
      flush();
      current.publish(true);
      flush();
      const nextCard = view.container.querySelector<HTMLElement>("#aurotronedex-crimson")!;
      nextCard.scrollIntoView = scroll;
      vi.advanceTimersByTime(32);
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(nextCard.classList.contains("aurotronedex-page__card--highlight")).toBe(false);
    } finally {
      view.unmount();
      history.replaceState(null, "", previousUrl);
      vi.useRealTimers();
    }
  },
);

describe("AurotronedexPage discovery", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    vi.stubGlobal("localStorage", window.localStorage);
    localStorage.clear();
    vi.spyOn(Date, "now").mockReturnValue(new Date("2026-07-10T12:00:00.000Z").getTime());
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders discovered lore, first visit, hidden hints, and the count", () => {
    const firstSeenAt = new Date("2026-07-10T12:00:00.000Z").getTime();
    recordAurotroneVisit("crimson", { name: "Ruby", shiny: true });
    const { container } = mountAurotronedex();
    flush();

    expect(container.querySelector(".aurotronedex-page__count")?.textContent).toBe("1/52 visited");

    const seen = container.querySelector(".aurotrone-pet--palette-crimson")?.closest("article");
    const text = (part: string) => seen?.querySelector(`.aurotronedex-page__${part}`)?.textContent;
    const date = new Date(firstSeenAt).toLocaleDateString("en");
    expect(seen?.id).toBe("aurotronedex-crimson");
    expect(seen?.querySelector("h3")?.textContent).toBe("Ruby");
    expect(text("lore")).toBe("The classic red, first in every tide pool.");
    expect(text("date")).toContain(date);
    expect(seen?.querySelectorAll(".aurotronedex-page__date")).toHaveLength(2);
    expect(text("dates")).toContain(`✦ Shiny spotted ${date}`);
    expect(seen?.querySelector(".aurotronedex-page__star")).not.toBeNull();

    const unseen = container.querySelector(".aurotrone-pet--palette-watermelon")?.closest("article");
    expect(unseen?.querySelector("h3")?.textContent).toBe("?");
    expect(unseen?.querySelector(".aurotronedex-page__lore")?.textContent).toBe("Ripe when thumped.");
    expect(unseen?.querySelector(".aurotronedex-page__date")).toBeNull();
  });

  it.each`
    id                        | name                        | hint                                         | flavor
    ${"auronstantine"}        | ${"Auronstantine"}          | ${"All tides lead here."}                    | ${"Built an empire. Still rules from the ledge."}
    ${"auroiestardust"}       | ${"Auroie Stardust"}        | ${"Something electric washed ashore."}       | ${"Changes shells. Never changes style."}
    ${"taylorpinch"}          | ${"Taylor Pinch"}           | ${"Someone is shaking off the sand."}        | ${"Turns every tide into an era."}
    ${"aurotoodeetoo"}        | ${"Aurotoo Deetoo"}         | ${"A resourceful little droid."}             | ${"Speaks fluent beep. Fixes things anyway."}
    ${"leonardodepinchy"}     | ${"Leonardo DaPinchy"}      | ${"A little Renaissance is washing ashore."} | ${"Every shell is a canvas."}
    ${"shellvis"}             | ${"Shellvis"}               | ${"Someone brought blue suede auros."}       | ${"The king of rock and auro."}
    ${"alexandergrahamshell"} | ${"Alexander Graham Shell"} | ${"A familiar ringing from the shore."}      | ${"Good ideas ring a bell."}
    ${"santaauros"}           | ${"Santa Auros"}            | ${"A jolly knock on the chimney."}           | ${"Makes a list. Pinches it twice."}
    ${"auronadian"}           | ${"Auronadian"}             | ${"A polite knock from up north."}           | ${"Says sorry when you poke it."}
    ${"aurolombian"}          | ${"Aurolombian"}            | ${"A cumbia beat drifts in on the tide."}    | ${"Dances cumbia sideways. Naturally."}
  `(
    "discovers $id by palette, preserving first visitor and shiny sightings",
    ({ id, name, hint, flavor }: Record<"id" | "name" | "hint" | "flavor", string>) => {
      recordAurotroneVisit("crimson", { name });
      const { container } = mountAurotronedex();
      flush();
      const card = () => container.querySelector(`#aurotronedex-${id}`);
      expect(card()?.querySelector("h3")?.textContent).toBe("?");
      expect(card()?.textContent).toContain(hint);

      recordAurotroneVisit(id, { name, shiny: true });
      recordAurotroneVisit(id, { name: "Impostor" });
      flush();
      expect(card()?.querySelector("h3")?.textContent).toBe(name);
      expect(getAurotronedexEntries().get("crimson")?.name).toBe(name);
      expect(card()?.textContent).toContain(flavor);
      expect(card()?.querySelector(`.lob-${id}`)).not.toBeNull();
      expect(card()?.querySelector(".aurotronedex-page__star")).not.toBeNull();
      expect(card()?.querySelectorAll("time")).toHaveLength(2);
      expect(card()?.classList.contains("aurotronedex-page__card--unseen")).toBe(false);
    },
  );
});

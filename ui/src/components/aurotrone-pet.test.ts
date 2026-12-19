/* @vitest-environment jsdom */

import { expectDefined } from "@aurotrone/normalization-core";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { loadSettings, settingsKeyForGateway } from "../app/settings.ts";
import { waitForSolid } from "../test-helpers/solid-settle.ts";
import { getAurotronedex, getAurotronedexEntries } from "./aurotrone-dex.ts";
import { resolveAurotronePetMode, resolveAurotroneRunOutcome } from "./aurotrone-pet-contract.ts";
import { canonicalAurotroneLook, createAurotronePetLook } from "./aurotrone-pet-identity.ts";
import { renderAurotroneSvg } from "./aurotrone-pet-look.tsx";
import { AUROTRONE_PET_PALETTES } from "./aurotrone-pet-palettes.ts";
import { pickAurotroneEntrance, resolveAurotroneLoadIdentity } from "./aurotrone-pet-plans.ts";
import {
  advanceUntil,
  arrive,
  createPet,
  spritePresent,
  type AurotronePetElement,
} from "./aurotrone-pet.test-support.ts";

const paletteById = (id: string) =>
  expectDefined(
    AUROTRONE_PET_PALETTES.find((entry) => entry.id === id),
    id,
  );
const activity = (status: "done" | "failed", lastActivityAt: number, endedAt?: number) => ({
  status,
  lastActivityAt,
  ...(endedAt === undefined ? {} : { endedAt }),
});

function paletteSvg(
  id: string,
  options: Parameters<typeof renderAurotroneSvg>[1] = {},
  accessory: "none" | "crown" = "none",
) {
  const palette = paletteById(id);
  return renderAurotroneSvg(
    { ...canonicalAurotroneLook(palette), accessory },
    { standalone: true, ...options },
  );
}

const summer = new Date("2026-07-09T12:00:00");
const neutralDate = new Date("2026-07-15T12:00:00");
const identityOf = (seed: number) =>
  resolveAurotroneLoadIdentity(seed, createAurotronePetLook(seed, neutralDate));
const friends = {
  gold: { firstSeenAt: 1, name: "Goldenrod" },
  watermelon: { firstSeenAt: 2, name: "Pips" },
};
function rememberDex(
  entries: Record<string, { firstSeenAt: number; name: string; shinySeenAt?: number }>,
) {
  localStorage.setItem("aurotrone.control.aurotronedex.v1", JSON.stringify(entries));
}
async function expectPresenceAfter(
  element: AurotronePetElement,
  present: boolean,
  maxMs: number,
  selector = ".aurotrone-pet",
) {
  const hasExpectedPresence = () => (element.querySelector(selector) !== null) === present;
  expect(await advanceUntil(element, hasExpectedPresence, maxMs)).toBe(true);
}
async function visitingPet(seed = 42, mode?: Parameters<typeof createPet>[1]) {
  const element = createPet(seed, mode);
  await arrive(element);
  return element;
}
async function tick(element: AurotronePetElement, ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await element.updateComplete;
}
async function expectClassAfter(element: AurotronePetElement, suffix: string, maxMs = 10_000) {
  const hasClass = () => spriteClasses(element).includes(`aurotrone-pet--${suffix}`);
  expect(await advanceUntil(element, hasClass, maxMs, 100)).toBe(true);
}
async function openDismissMenu(
  element: AurotronePetElement,
  options: MouseEventInit = {},
  selector = ".aurotrone-pet",
) {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...options });
  element.querySelector(selector)?.dispatchEvent(event);
  await element.updateComplete;
  await settleDismissMenu(element);
}
async function settleDismissMenu(element: AurotronePetElement) {
  await vi.dynamicImportSettled();
  await waitForSolid(() => {
    const firstItem = element.querySelector('.aurotrone-pet-dismiss-menu [role="menuitem"]');
    expect(firstItem).not.toBeNull();
    expect(document.activeElement).toBe(firstItem);
  });
}

function selectDismissal(element: AurotronePetElement, value: "dismiss" | "dismiss-permanently") {
  expectDefined(
    element.querySelector<HTMLButtonElement>(`[role="menuitem"][data-value="${value}"]`),
    `${value} menu item`,
  ).click();
}

function poke(element: AurotronePetElement): void {
  const sprite = element.querySelector(".aurotrone-pet");
  sprite?.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true }));
  sprite?.dispatchEvent(new MouseEvent("pointerup", { button: 0, bubbles: true }));
}

function spriteClasses(element: AurotronePetElement): string {
  return element.querySelector(".aurotrone-pet")?.className ?? "";
}

async function advanceUntilAct(element: AurotronePetElement, maxMs: number): Promise<string | null> {
  let act: string | null = null;
  await advanceUntil(
    element,
    () => {
      act = /aurotrone-pet--act-([a-z]+)/.exec(spriteClasses(element))?.[1] ?? null;
      return act !== null;
    },
    maxMs,
    200,
  );
  return act;
}

async function startVigilOnlyRun() {
  const element = createPet(0, "busy");
  await element.updateComplete;
  expect(spritePresent(element)).toBe(false);
  await tick(element, 600_500);
  expect(spriteClasses(element)).toContain("aurotrone-pet--vigil");
  return element;
}

async function updatePet(element: AurotronePetElement, props: Partial<AurotronePetElement>) {
  Object.assign(element, props);
  await element.updateComplete;
}

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("seasonal wardrobe", () => {
  it.each([
    ["2026-12-10", ["santa"]],
    ["2026-10-25", ["pumpkin"]],
    ["2026-07-15", []],
    ["2026-09-25", ["monocle"]],
  ] as const)("respects seasonal accessories on %s", (date, expected) => {
    const accessories = new Set(
      Array.from(
        { length: 400 },
        (_, seed) => createAurotronePetLook(seed, new Date(`${date}T12:00:00`)).accessory,
      ),
    );
    const seasonal = new Set(["santa", "pumpkin", "party", "monocle"]);
    expect([...accessories].filter((accessory) => seasonal.has(accessory))).toEqual(expected);
  });
  it("dresses everyone as the classic logo on the repo anniversary", () => {
    expect(createAurotronePetLook(7, new Date("2026-11-24T12:00:00"))).toMatchObject({
      palette: { id: "retro" },
      accessory: "party",
    });
    expect(createAurotronePetLook(7, new Date("2026-11-25T12:00:00")).accessory).not.toBe("party");
  });
});

describe("connection and run outcomes", () => {
  it.each<[boolean, Parameters<typeof resolveAurotronePetMode>[1], string]>([
    [false, [{ hasActiveRun: true }], "offline"],
    [true, null, "idle"],
    [true, [{ hasActiveRun: false }, { hasActiveRun: true }], "busy"],
    [true, [{ hasActiveRun: false, waitingForBackgroundProcess: true }], "busy"],
    [true, [{ hasActiveRun: false, waitingForBackgroundProcess: false }], "idle"],
  ])("resolves connected=%s sessions=%j as %s", (connected, sessions, expected) => {
    expect(resolveAurotronePetMode(connected, sessions)).toBe(expected);
  });
  it.each<[Parameters<typeof resolveAurotroneRunOutcome>[0], string]>([
    [null, "ok"],
    [[activity("done", 10), activity("failed", 20)], "error"],
    [[activity("failed", 10), activity("done", 20)], "ok"],
    [[{ status: "running", lastActivityAt: 99 }], "ok"],
    [[{ status: "timeout", updatedAt: 5 }], "error"],
    [[{ status: "killed", endedAt: 50 }], "aborted"],
    [[activity("failed", 10, 30), activity("done", 40, 20)], "error"],
  ])("resolves terminal sessions %j as %s", (sessions, expected) => {
    expect(resolveAurotroneRunOutcome(sessions)).toBe(expected);
  });
});

describe("aurotrone pet element", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(summer);
  });
  it("starts hidden and arrives on its seeded visit schedule", async () => {
    const element = createPet(42);
    await element.updateComplete;
    expect(spritePresent(element)).toBe(false);
    await tick(element, 1_000);
    expect(spritePresent(element)).toBe(false);
    await arrive(element);
    expect(element.querySelector(".aurotrone-pet__svg")).not.toBeNull();
    expect(spriteClasses(element)).toContain("aurotrone-pet--idle");
    expect(["top", "floor"]).toContain(element.getAttribute("data-spot"));
    const palette = createAurotronePetLook(42, summer).palette.id;
    expect(getAurotronedex().has(palette)).toBe(true);
    expect(getAurotronedexEntries().get(palette)?.name).toBeTruthy();
  });

  it("departs after its stay and returns for a later visit", async () => {
    const element = await visitingPet(42);
    expect(await advanceUntilAct(element, 20_000)).not.toBeNull();
    await expectPresenceAfter(element, false, 400_000);
    expect(await advanceUntil(element, () => spritePresent(element), 1_200_000)).toBe(false);
    await expectPresenceAfter(element, true, 2_500_000);
  });

  it("reacts to busy, idle, and offline mode changes", async () => {
    const element = await visitingPet(42);
    await updatePet(element, { mode: "busy" });
    expect(spriteClasses(element)).toContain("aurotrone-pet--act-startle");
    expect(spriteClasses(element)).toContain("aurotrone-pet--busy");
    await updatePet(element, { runOutcome: "ok", mode: "idle" });
    expect(spriteClasses(element)).toContain("aurotrone-pet--act-cheer");
    const offline = createPet(7, "offline");
    await offline.updateComplete;
    vi.advanceTimersToNextFrame();
    await offline.updateComplete;
    expect(spritePresent(offline)).toBe(true);
    expect(spriteClasses(offline)).toContain("aurotrone-pet--offline");
  });

  it("renders deterministic molt and twin load variants", async () => {
    const molting = await visitingPet(2);
    expect(await advanceUntilAct(molting, 30_000)).toBe("molt");
    await expectPresenceAfter(molting, true, 30_000, ".aurotrone-pet--shell");
    const twins = await visitingPet(21);
    expect(twins.querySelectorAll(".aurotrone-pet:not(.aurotrone-pet--shell)")).toHaveLength(2);
    expect(twins.querySelector(".aurotrone-pet--twin")?.getAttribute("title")).toMatch(/ Jr\.$/);
  });

  it("anchors the dismiss menu at the raw pointer position and preserves outside focus", async () => {
    const element = await visitingPet(42);
    const composer = element.parentElement!.querySelector<HTMLTextAreaElement>("textarea")!;
    composer.focus();

    const clientX = 1200;
    const clientY = 850;
    await openDismissMenu(element, { clientX, clientY });
    const menu = element.querySelector(".aurotrone-pet-dismiss-menu__panel");
    expect(menu?.getAttribute("data-placement")).toBe("top-start");
    const trigger = element.querySelector<HTMLElement>(
      ".aurotrone-pet-dismiss-menu .oc-menu-trigger",
    );
    const position = trigger?.closest<HTMLElement>(".aurotrone-pet-dismiss-menu__position");
    expect(position?.style.getPropertyValue("--aurotrone-pet-menu-x")).toBe(`${clientX}px`);
    expect(position?.style.getPropertyValue("--aurotrone-pet-menu-y")).toBe(`${clientY}px`);
    expect(trigger?.tabIndex).toBe(-1);
    expect(trigger?.getAttribute("aria-hidden")).toBe("true");
    composer.focus();
    await Promise.resolve();
    expect(menu?.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(composer);
  });

  it("offers a temporary dismissal from the right-click menu", async () => {
    const element = await visitingPet(42);
    const composer = element.parentElement!.querySelector<HTMLTextAreaElement>("textarea")!;
    composer.focus();

    const sprite = element.querySelector(".aurotrone-pet");
    sprite?.dispatchEvent(new MouseEvent("pointerdown", { button: 2 }));
    const shoo = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    sprite?.dispatchEvent(shoo);
    sprite?.dispatchEvent(new MouseEvent("pointerup", { button: 2 }));
    await element.updateComplete;
    expect(shoo.defaultPrevented).toBe(true);
    expect(spritePresent(element)).toBe(true);
    expect(spriteClasses(element)).not.toContain("aurotrone-pet--act-startle");
    await settleDismissMenu(element);
    expect(
      [...element.querySelectorAll('.aurotrone-pet-dismiss-menu [role="menuitem"]')].map((item) =>
        item.textContent?.trim(),
      ),
    ).toEqual(["Dismiss", "Dismiss and don't show again"]);

    const veto = (event: Event) => event.preventDefault();
    document.addEventListener("overlay-hide", veto);
    try {
      selectDismissal(element, "dismiss");
      await element.updateComplete;
      expect(spriteClasses(element)).not.toContain("aurotrone-pet--away");
      expect(element.querySelector('[role="menu"]')?.matches(":popover-open")).toBe(true);
      expect(document.activeElement).toBe(
        element.querySelector('.aurotrone-pet-dismiss-menu [role="menuitem"]'),
      );
    } finally {
      document.removeEventListener("overlay-hide", veto);
    }
    selectDismissal(element, "dismiss");
    await element.updateComplete;
    expect(document.activeElement).toBe(composer);
    expect(
      JSON.parse(localStorage.getItem("aurotrone.control.aurotronepet.familiarity.v1") ?? "{}").shoos,
    ).toBe(1);

    await expectPresenceAfter(element, false, 5_000);

    expect(await advanceUntil(element, () => spritePresent(element), 3_700_000)).toBe(false);
    await updatePet(element, { mode: "offline" });
    expect(spritePresent(element)).toBe(false);
  });

  it("persists permanent dismissal in browser storage", async () => {
    const element = await visitingPet(42);
    await openDismissMenu(element);
    selectDismissal(element, "dismiss-permanently");
    await element.updateComplete;
    const key = settingsKeyForGateway(loadSettings().gatewayUrl);
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toMatchObject({
      aurotronePetVisits: false,
    });
    await expectPresenceAfter(element, false, 5_000);
  });

  it("stops timers on disconnect", async () => {
    const element = await visitingPet(42);
    element.remove();
    await element.updateComplete;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never shows when visits are disabled, offline included", async () => {
    const element = createPet(42, "offline");
    await updatePet(element, { visitsEnabled: false });
    expect(spritePresent(element)).toBe(false);
    expect(await advanceUntil(element, () => spritePresent(element), 1_200_000)).toBe(false);
  });

  it.each([1, 3, 10])("reacts to %s fast pokes and recovers", async (count) => {
    const element = await visitingPet(42);
    for (let i = 0; i < count; i++) {
      poke(element);
      await element.updateComplete;
    }
    if (count === 1) {
      expect(spriteClasses(element)).toContain("aurotrone-pet--act-startle");
    } else if (count === 3) {
      expect(spriteClasses(element)).toContain("aurotrone-pet--grumpy");
      await tick(element, 61_000);
      expect(spriteClasses(element)).not.toContain("aurotrone-pet--grumpy");
    } else {
      await expectPresenceAfter(element, false, 5_000);
      await expectPresenceAfter(element, true, 3_700_000);
    }
  });

  it("old friends wave hello on their first arrival of the load", async () => {
    localStorage.setItem(
      "aurotrone.control.aurotronepet.familiarity.v1",
      JSON.stringify({ visits: 30, shoos: 0 }),
    );
    const element = await visitingPet(42);
    await tick(element, 600);
    expect(spriteClasses(element)).toContain("aurotrone-pet--act-wave");
  });

  it("cancels a pending pet when the pointer interaction is cancelled", async () => {
    const element = await visitingPet(42, "offline");
    const sprite = expectDefined(element.querySelector(".aurotrone-pet"), "visible pet");
    const pointer = {
      button: 0,
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      bubbles: true,
    };
    const idleTimers = vi.getTimerCount();
    sprite.dispatchEvent(new PointerEvent("pointerdown", pointer));
    expect(vi.getTimerCount()).toBe(idleTimers + 1);
    await vi.advanceTimersByTimeAsync(300);
    const pendingTimers = vi.getTimerCount();
    sprite.dispatchEvent(new PointerEvent("pointercancel", pointer));
    expect(vi.getTimerCount()).toBe(pendingTimers - 1);
    await tick(element, 400);
    expect(spriteClasses(element)).not.toContain("aurotrone-pet--act-pet");
  });

  it.each([
    ["ok", "cheer"],
    ["error", "droop"],
    ["aborted", "startle"],
  ] as const)(
    "finishes a vigil-only %s run with a visible %s before leaving",
    async (outcome, act) => {
      const element = await startVigilOnlyRun();
      expect(await advanceUntilAct(element, 30_000)).toBeNull();
      await updatePet(element, { mode: "idle", runOutcome: outcome });
      expect(spriteClasses(element)).toContain(`aurotrone-pet--act-${act}`);
      expect(spriteClasses(element)).not.toContain("aurotrone-pet--away");
      expect(spriteClasses(element)).not.toContain("aurotrone-pet--vigil");
      if (outcome === "error") {
        expect(spriteClasses(element)).not.toContain("aurotrone-pet--act-cheer");
      }

      await advanceUntil(
        element,
        () =>
          spriteClasses(element).includes("aurotrone-pet--away") ||
          spriteClasses(element).includes("aurotrone-pet--act-sweep"),
        10_000,
        100,
      );
      if (outcome === "error") {
        expect(spriteClasses(element)).toContain("aurotrone-pet--act-sweep");
        expect(spriteClasses(element)).not.toContain("aurotrone-pet--away");
        await expectClassAfter(element, "away");
      }
      expect(spriteClasses(element)).toContain("aurotrone-pet--away");

      await tick(element, 400);
      expect(spritePresent(element)).toBe(false);
    },
  );

  it.each(["seed reset", "page hide"] as const)(
    "releases vigil outcome presence on %s",
    async (cleanup) => {
      const element = await startVigilOnlyRun();
      await updatePet(element, { mode: "idle" });

      if (cleanup === "seed reset") {
        element.seed = 7;
      } else {
        const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
        document.dispatchEvent(new Event("visibilitychange"));
        hidden.mockRestore();
      }
      await element.updateComplete;
      expect(spriteClasses(element)).not.toContain("aurotrone-pet--act-cheer");

      await tick(element, 400);
      expect(spritePresent(element)).toBe(false);
    },
  );

  it("watches the pointer between acts", async () => {
    const element = await visitingPet(42);
    for (const [clientX, facing] of [
      [400, "1"],
      [-400, "-1"],
    ] as const) {
      await vi.advanceTimersByTimeAsync(200);
      document.dispatchEvent(new MouseEvent("pointermove", { clientX }));
      await element.updateComplete;
      expect(
        element.querySelector<HTMLElement>(".aurotrone-pet")?.style.getPropertyValue("--lob-face"),
      ).toBe(facing);
    }
  });

  it("travels light on first sighting and on same-version reloads", async () => {
    const first = createPet(42);
    first.gatewayVersion = "2026.7.1";
    await arrive(first);
    expect(first.querySelector(".lob-bindle")).toBeNull();
    expect(localStorage.getItem("aurotrone.control.aurotronepet.gatewayVersion.v1")).toBe("2026.7.1");
    first.remove();
    const second = createPet(42);
    second.gatewayVersion = "2026.7.1";
    await arrive(second);
    expect(second.querySelector(".lob-bindle")).toBeNull();
  });

  it.each(["running", "suspended"] as const)(
    "keeps opt-in sounds and pet interaction usable with %s audio",
    async (audioState) => {
      let resumeCalls = 0;
      const audioContextCtor = vi.fn(function MockAudioContext() {
        const param = () => ({ setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
        return {
          state: audioState,
          currentTime: 0,
          destination: {},
          resume: () => {
            resumeCalls += 1;
            return Promise.reject(new Error("Audio resume rejected"));
          },
          close: vi.fn(() => Promise.resolve()),
          createOscillator: vi.fn(() => ({
            type: "sine",
            frequency: param(),
            connect: (node: unknown) => node,
            start: vi.fn(),
            stop: vi.fn(),
          })),
          createGain: vi.fn(() => ({ gain: param(), connect: vi.fn() })),
        };
      });
      vi.stubGlobal("AudioContext", audioContextCtor);
      const element = await visitingPet(42);
      poke(element);
      expect(audioContextCtor).not.toHaveBeenCalled();

      await updatePet(element, { soundsEnabled: true });
      poke(element);
      expect(audioContextCtor).toHaveBeenCalledTimes(1);
      await element.updateComplete;
      expect(resumeCalls).toBe(audioState === "suspended" ? 1 : 0);
      expect(spriteClasses(element)).toContain("aurotrone-pet--act-startle");
    },
  );

  it("wears the party hat on its first-visit anniversary", async () => {
    const look = createAurotronePetLook(42, summer);
    rememberDex({
      [look.palette.id]: {
        firstSeenAt: new Date("2025-07-09T12:00:00").getTime(),
        name: "Original",
      },
    });
    const element = await visitingPet(42);
    expect(spriteClasses(element)).toContain("aurotrone-pet--party");
    expect(getAurotronedexEntries().get(look.palette.id)?.name).toBe("Original");
  });

  it("wears the sailor cap on aurotrone days, deferring to rolled headwear", async () => {
    vi.setSystemTime(new Date("2026-01-05T12:00:00"));
    const element = await visitingPet(42);
    expect(element.querySelector(".lob-cap")).not.toBeNull();
    element.remove();
    vi.setSystemTime(summer);
    const plain = await visitingPet(42);
    expect(plain.querySelector(".lob-cap")).toBeNull();
  });

  it("ships a hidden peek eye only in sleeping renders", () => {
    expect(paletteSvg("crimson", { sleeping: true }).querySelector(".lob-eye-peek")).not.toBeNull();
    expect(paletteSvg("crimson").querySelector(".lob-eye-peek")).toBeNull();
  });

  it.each(["crimson", "flatpack", "actual", "balloon", "portal"])(
    "closes %s's eyes for sleep and opens them for reading",
    (id) => {
      const sleeping = paletteSvg(id, { sleeping: true });
      const closed = sleeping.querySelector<SVGElement>(".lob-eye-closed");
      expect(closed?.style.opacity).toBe("1");
      expect(closed?.querySelectorAll(":scope > path")).toHaveLength(2);
      const container = paletteSvg(id, { reading: true });
      expect(container.querySelector(".lob-reading-book")).not.toBeNull();
      expect(container.querySelectorAll(".lob-eye-open circle")).toHaveLength(4);
      expect(container.querySelector<SVGElement>(".lob-eye-closed")?.style.display).toBe("none");
    },
  );

  it("renders full replacement geometry without the standard dome", () => {
    const flatpackContainer = paletteSvg("flatpack", {}, "crown");
    expect(flatpackContainer.querySelector('[fill="#f6c945"]')).toBeNull();
    const loadingContainer = paletteSvg("loading");
    expect(loadingContainer.querySelector(".lob-skeleton")).not.toBeNull();
    expect(loadingContainer.querySelectorAll(".lob-eye-open circle")).toHaveLength(2);
  });

  it("never stacks the sailor cap on the tinfoil hat", () => {
    const container = paletteSvg("tinfoil", { sailorCap: true });
    expect(container.querySelector(".lob-tinfoil-hat")).not.toBeNull();
    expect(container.querySelector(".lob-cap")).toBeNull();
  });

  it("stays static when reduced motion is preferred, including visibility resumes", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true }) as MediaQueryList),
    );
    const element = await visitingPet(42);
    expect(element.querySelector(".aurotrone-pet__svg")).not.toBeNull();
    document.dispatchEvent(new Event("visibilitychange"));
    await updatePet(element, { mode: "busy" });
    const act = await advanceUntilAct(element, 30_000);
    expect(act).toBeNull();
  });
});

describe("aurotrone plans", () => {
  it("maps entrance rolls to their rarity bands", () => {
    expect(pickAurotroneEntrance(0.01)).toBe("balloon");
    expect(pickAurotroneEntrance(0.06)).toBe("bubble");
    expect(pickAurotroneEntrance(0.13)).toBe("walk");
  });

  it("ignores stale removed palettes in dex counts and old-friend planning", () => {
    const stale = { firstSeenAt: 1, name: "Aurodia", shinySeenAt: 2 };
    rememberDex({ aurodia: stale });
    const identity = identityOf(191);
    expect(identity.oldFriend).toBe(false);
    expect(identity.look.palette.id).not.toBe("aurodia");
    expect(AUROTRONE_PET_PALETTES.filter((palette) => getAurotronedex().has(palette.id))).toHaveLength(
      0,
    );
    expect(getAurotronedexEntries().get("aurodia")).toEqual(stale);
  });
});

describe("rare aurotrone loads", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(summer);
  });
  it("hosts the Elder: barnacled, renamed, and never molting", async () => {
    expect(identityOf(644)).toMatchObject({
      elder: true,
      look: { scale: 3, accessory: "barnacle" },
    });
    const element = await visitingPet(644);
    expect(spriteClasses(element)).toContain("aurotrone-pet--elder");
    expect(element.querySelector(".lob-barnacles")).not.toBeNull();
    expect(element.querySelector(".aurotrone-pet")?.getAttribute("title")).toBe(
      "Methuselah · old as the tides",
    );
  });

  it("brings back an old friend from the Aurotronedex, balloon and all", async () => {
    rememberDex(friends);
    const grail = resolveAurotroneLoadIdentity(191, {
      ...createAurotronePetLook(191, neutralDate),
      palette: paletteById("goldenretro"),
    });
    expect(grail).toMatchObject({ oldFriend: false, look: { palette: { id: "goldenretro" } } });
    const element = await visitingPet(636);
    expect(spriteClasses(element)).toContain("aurotrone-pet--palette-gold");
    expect(element.querySelector(".aurotrone-pet")?.getAttribute("title")).toBe(
      "Goldenrod · an old friend",
    );
    expect(spriteClasses(element)).toContain("aurotrone-pet--enter-balloon");
    expect(element.querySelector(".aurotrone-pet__balloon")).not.toBeNull();
    await expectClassAfter(element, "act-wave", 5_000);
  });

  it("hatches shiny aurotrones that sparkle and log in the Aurotronedex", async () => {
    const seed = 4_689;
    const shinyLook = createAurotronePetLook(seed, summer);
    const element = await visitingPet(seed);
    expect(spriteClasses(element)).toContain("aurotrone-pet--shiny");
    expect(spriteClasses(element)).toContain(`aurotrone-pet--palette-${shinyLook.palette.id}`);
    expect(element.querySelectorAll(".aurotrone-pet__sparkle").length).toBeGreaterThan(0);
    expect(element.querySelector(".aurotrone-pet")?.getAttribute("title")).toContain("✦");
    expect(getAurotronedexEntries().get(shinyLook.palette.id)?.shinySeenAt).not.toBeNull();
  });

  it("beaches a message in a bottle on its own clock, pet or no pet", async () => {
    const element = createPet(104);
    await element.updateComplete;

    await expectPresenceAfter(element, true, 300_000, ".aurotrone-bottle");
    expect(spritePresent(element)).toBe(false);
    expect(element.querySelector(".aurotrone-bottle")?.getAttribute("title")).toBe(
      "a message in a bottle",
    );

    element
      .querySelector(".aurotrone-bottle")
      ?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await element.updateComplete;
    const opened = element.querySelector(".aurotrone-bottle");
    expect(opened?.className).toContain("aurotrone-bottle--open");
    expect(opened?.getAttribute("title")).toBe("a shell is just armor you outgrew");

    await expectPresenceAfter(element, false, 150_000, ".aurotrone-bottle");
  });

  it("lets the snail take its sweet time crossing the ledge", async () => {
    const element = createPet(37);
    await element.updateComplete;
    await expectPresenceAfter(element, true, 500_000, ".aurotrone-pet--snail");
    await tick(element, 60_000);
    expect(element.querySelector(".aurotrone-pet--snail")).not.toBeNull();
    await expectPresenceAfter(element, false, 40_000, ".aurotrone-pet--snail");
  });
});

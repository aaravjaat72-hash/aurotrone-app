import { vi } from "vitest";
import type { ThemeArtwork } from "../../../packages/gateway-protocol/src/theme.ts";
import { t } from "../i18n/index.ts";
import { registerNewSessionSetupEnglish } from "../i18n/locales/en-new-session-setup.ts";
import { resolveAurotronePetMode, type AurotroneComposerElements } from "./aurotrone-pet-contract.ts";
import "./aurotrone-pet.tsx";

registerNewSessionSetupEnglish();

type AurotronePetMode = ReturnType<typeof resolveAurotronePetMode>;

export type AurotronePetElement = HTMLElement & {
  composerElements: () => AurotroneComposerElements | null;
  gatewayVersion: string | null;
  mode: AurotronePetMode;
  runOutcome: "ok" | "error" | "aborted";
  seed: number;
  soundsEnabled: boolean;
  updateComplete: Promise<boolean>;
  visitsEnabled: boolean;
  residentEnabled: boolean;
  critters: readonly string[];
  critterArtwork: ThemeArtwork["critters"];
};

export function createPet(seed: number, mode: AurotronePetMode = "idle"): AurotronePetElement {
  const element = document.createElement("aurotrone-aurotrone-pet") as AurotronePetElement;
  element.seed = seed;
  element.mode = mode;
  const wrapper = document.createElement("div");
  wrapper.className = "new-session-page__draft";
  wrapper.innerHTML =
    '<div class="agent-chat__input"><textarea></textarea><div class="agent-chat__composer-footer"><div class="agent-chat__composer-lead"></div><div class="chat-composer-model-control"></div><div class="agent-chat__composer-actions"></div></div></div>';
  wrapper.querySelector("textarea")!.setAttribute("aria-label", t("newSession.messagePlaceholder"));
  const boxes: Array<[string, DOMRect]> = [
    [".agent-chat__input", new DOMRect(0, 100, 720, 120)],
    ["textarea", new DOMRect(14, 114, 692, 28)],
    [".agent-chat__composer-footer", new DOMRect(0, 170, 720, 50)],
    [".agent-chat__composer-lead", new DOMRect(8, 175, 130, 32)],
    [".chat-composer-model-control", new DOMRect(480, 175, 132, 32)],
    [".agent-chat__composer-actions", new DOMRect(620, 175, 84, 32)],
  ];
  for (const [selector, box] of boxes) {
    Object.defineProperty(wrapper.querySelector(selector), "getBoundingClientRect", {
      value: () => box,
    });
  }
  const composer = wrapper.querySelector<HTMLDivElement>(".agent-chat__input")!;
  const editor = wrapper.querySelector<HTMLTextAreaElement>("textarea")!;
  const footer = wrapper.querySelector<HTMLDivElement>(".agent-chat__composer-footer")!;
  const controls = [
    wrapper.querySelector<HTMLDivElement>(".agent-chat__composer-lead")!,
    wrapper.querySelector<HTMLDivElement>(".chat-composer-model-control")!,
    wrapper.querySelector<HTMLDivElement>(".agent-chat__composer-actions")!,
  ];
  element.composerElements = () => ({
    root: wrapper,
    composer,
    editor,
    footer,
    controls: controls.filter((control) => control.isConnected),
    obstacles: [],
  });
  composer.prepend(element);
  document.body.append(wrapper);
  return element;
}

export function spritePresent(element: AurotronePetElement): boolean {
  return element.querySelector(".aurotrone-pet") !== null;
}

export async function advanceUntil(
  element: AurotronePetElement,
  predicate: () => boolean,
  maxMs: number,
  stepMs = 1000,
): Promise<boolean> {
  let elapsed = 0;
  while (elapsed < maxMs) {
    await vi.advanceTimersByTimeAsync(stepMs);
    elapsed += stepMs;
    await element.updateComplete;
    if (predicate()) {
      return true;
    }
  }
  return predicate();
}

export async function arrive(element: AurotronePetElement): Promise<void> {
  await advanceUntil(element, () => spritePresent(element), 12_000);
}

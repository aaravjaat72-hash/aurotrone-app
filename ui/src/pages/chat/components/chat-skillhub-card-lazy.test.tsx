/* @vitest-environment jsdom */

import { createSignal } from "solid-js";
import { expect, it, onTestFinished, vi } from "vitest";
import type { SkillHubRecommendation } from "../../../../../src/shared/skillhub-recommendations.js";
import { createDeferred } from "../../../../../test/helpers/promise.js";
import { mountSolid } from "../../../test-helpers/mount-solid.ts";
import { createSolidApplicationContextProvider } from "../../../test-helpers/solid-application-context.tsx";
import { flush, waitForSolid } from "../../../test-helpers/solid-settle.ts";
import {
  createClient,
  createContext,
  createGateway,
} from "../../plugins/plugins-page.test-support.ts";
import { ChatSkillHubCard } from "./chat-skillhub-card.tsx";

it("keeps the current listing usable while its card body is loading", async () => {
  const loading = createDeferred();
  vi.doMock(import("./chat-skillhub-card-body.tsx"), async (original) => {
    await loading.promise;
    return original();
  });
  onTestFinished(() => {
    loading.resolve();
    vi.doUnmock("./chat-skillhub-card-body.tsx");
  });
  const official: SkillHubRecommendation = {
    type: "skillhub",
    kind: "plugin",
    id: "ch_official",
    name: "Official plugin",
    description: "Official description",
    official: true,
    installed: false,
  };
  const [recommendation, setRecommendation] = createSignal<SkillHubRecommendation | undefined>(
    official,
  );
  const { client } = createClient(async () => {
    throw new Error("No status request while loading");
  });
  const context = createContext(createGateway(client).gateway);
  const provider = createSolidApplicationContextProvider(context);
  const view = mountSolid(() => <ChatSkillHubCard recommendation={recommendation()} />, {
    wrapper: provider.wrapper,
  });
  onTestFinished(view.unmount);
  const card = view.container.querySelector(".chat-skillhub-card")!;
  expect(card.getAttribute("aria-busy")).toBe("true");
  expect(card.textContent).toContain(official.name);
  expect(card.querySelector(".plugin-official-badge")).not.toBeNull();
  setRecommendation({
    ...official,
    id: "ch_community",
    name: "Community plugin",
    description: "Community description",
    official: false,
  });
  flush();
  await waitForSolid(() => {
    expect(view.container.querySelector(".chat-skillhub-card")).toBe(card);
    expect(card.textContent).toContain("Community plugin");
    expect(card.querySelector(".chat-skillhub-card__status .btn__spinner")).not.toBeNull();
    expect(card.querySelector(".plugin-official-badge")).toBeNull();
  });
  card.querySelector<HTMLButtonElement>(".chat-skillhub-card__listing")!.click();
  expect(context.navigate).toHaveBeenLastCalledWith("plugins", {
    pathname: "/plugins/ch_community",
    search: "",
  });
  expect(card.querySelector(".chat-skillhub-card__install")).toBeNull();
  setRecommendation(undefined);
  flush();
  await waitForSolid(() => expect(view.container.querySelector(".chat-skillhub-card")).toBeNull());
});

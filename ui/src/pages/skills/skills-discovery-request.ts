import type { SkillsSearchParams } from "@aurotrone/gateway-protocol";
import { createMemo, createSignal } from "solid-js";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import {
  createPageRequest,
  createPageRequestDelay,
  type PageReadResult,
} from "../../lib/page-request.ts";
import { listen } from "../../lib/reactive/listener.ts";
import { searchSkillHub } from "../../lib/skills/skillhub-search.ts";
import type { SkillsState } from "../../lib/skills/index.ts";

export function createSkillsDiscoveryRequest(data: SkillsState) {
  const [nextPage, setNextPage] = createSignal<{ cursor: string; initial: boolean } | null>(null);
  const [searchCompletion, setSearchCompletion] = createSignal<Promise<PageReadResult> | null>(
    null,
  );
  let submit: (() => void) | undefined;
  const searchRequest = createPageRequest(() => {}, {
    task: async (
      {
        client,
        params,
        debounce,
      }: { client: GatewayBrowserClient; params: SkillsSearchParams; debounce: boolean },
      { signal },
    ) => {
      if (debounce) {
        const delay = createPageRequestDelay(300);
        submit = delay.cancel;
        const stopAbort = listen(signal, "abort", delay.cancel, { once: true });
        await delay.ready;
        stopAbort();
        signal.throwIfAborted();
        submit = undefined;
      }
      return { page: await searchSkillHub(client, params, signal), cursor: params.cursor };
    },
    onComplete: ({ page, cursor }) => {
      data.skillhubSearchResults = cursor
        ? [...(data.skillhubSearchResults ?? []), ...page.results]
        : page.results;
      setNextPage(
        page.nextCursor && page.nextCursor !== cursor
          ? { cursor: page.nextCursor, initial: !cursor }
          : null,
      );
    },
    onError: () => {},
  });
  const readSkillHubSearch = createMemo(() => {
    const completion = searchCompletion();
    return (completion ?? Promise.resolve(null)).then((result) => {
      if (result) {
        throw result.error;
      }
      return true;
    });
  });
  function reset() {
    submit = undefined;
    searchRequest.reset();
    setSearchCompletion(null);
    setNextPage(null);
  }
  return {
    reset,
    submit: () => submit?.(),
    read: readSkillHubSearch,
    nextPage,
    run(client: GatewayBrowserClient, params: SkillsSearchParams, debounce: boolean) {
      if (params.cursor && searchRequest.pending) {
        return;
      }
      if (!params.cursor) {
        data.skillhubSearchResults = null;
        setNextPage(null);
      }
      submit = undefined;
      void searchRequest.run({ client, params, debounce });
      void setSearchCompletion(searchRequest.read);
    },
  };
}

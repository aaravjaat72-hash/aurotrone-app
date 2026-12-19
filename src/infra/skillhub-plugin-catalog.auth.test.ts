import { afterEach, expect, it, vi } from "vitest";
import { jsonResponse } from "../test-helpers/http.js";
import { withEnvAsync } from "../test-utils/env.js";
import { fetchSkillHubPluginCatalog } from "./skillhub-plugin-catalog.js";

afterEach(() => vi.restoreAllMocks());

it.each([
  ["listing", undefined],
  ["search", "memory"],
] as const)("honors the caller's auth choice for catalog %s", async (_name, query) => {
  await withEnvAsync(
    {
      SKILLHUB_TOKEN: "ambient-test-token",
      AUROTRONE_SKILLHUB_URL: "https://registry.example.invalid",
    },
    async () => {
      const authorization: Array<string | null> = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
        authorization.push(new Headers(init?.headers).get("authorization"));
        return jsonResponse(query ? { results: [] } : { items: [] });
      });

      for (const options of [
        { skipAuth: true },
        { skipAuth: true, token: "explicit-test-token" },
        { skipAuth: false },
      ]) {
        await expect(
          fetchSkillHubPluginCatalog({
            baseUrl: "https://registry.example.invalid",
            query,
            ...options,
          }),
        ).resolves.toEqual({ items: [] });
      }

      expect(authorization).toEqual([null, null, "Bearer ambient-test-token"]);
    },
  );
});

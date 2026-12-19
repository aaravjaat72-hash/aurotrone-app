import type {
  SkillsCategoriesResult,
  SkillsSearchParams,
  SkillsSearchResult,
} from "@aurotrone/gateway-protocol";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { formatUiError } from "../format-error.ts";

export type SkillHubSearchResult = SkillsSearchResult["results"][number];

export async function searchSkillHub(
  client: GatewayBrowserClient,
  params: SkillsSearchParams,
  signal?: AbortSignal,
): Promise<SkillsSearchResult> {
  return client.request<SkillsSearchResult>(
    "skills.search",
    { ...params, query: params.query?.trim() || undefined, limit: 20 },
    { signal },
  );
}

export type SkillCategoryDirectory = SkillsCategoriesResult & { error?: string };

export async function loadSkillCategories(
  client: GatewayBrowserClient,
): Promise<SkillCategoryDirectory> {
  try {
    return await client.request<SkillsCategoriesResult>("skills.categories", {});
  } catch (error) {
    return { categories: [], error: formatUiError(error) };
  }
}

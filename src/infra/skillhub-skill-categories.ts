import { isRecord } from "@aurotrone/normalization-core/record-coerce";
import type { SkillsCategoriesResult } from "../../packages/gateway-protocol/src/schema/skills-search.js";
import {
  SkillHubRequestError,
  fetchSkillHubJson,
  isDefaultSkillHubBaseUrl,
  readSkillHubStringField,
  readRequiredSkillHubStringField,
  type SkillHubFetchOptions,
} from "./skillhub-client.js";

export async function fetchSkillHubSkillCategories(
  params: SkillHubFetchOptions = {},
): Promise<SkillsCategoriesResult> {
  let value: unknown;
  try {
    value = await fetchSkillHubJson<unknown>({
      ...params,
      path: "/api/v1/skills/-/categories",
      skipAuth: !params.token && isDefaultSkillHubBaseUrl(params.baseUrl),
    });
  } catch (error) {
    if (error instanceof SkillHubRequestError && error.status === 404) {
      return { categories: [] };
    }
    throw error;
  }
  if (!isRecord(value) || !Array.isArray(value.categories)) {
    throw new Error("Malformed SkillHub skill categories: expected a category array.");
  }
  return {
    categories: value.categories.map((row) => {
      if (!isRecord(row)) {
        throw new Error("Malformed SkillHub skill category: expected an object.");
      }
      return {
        slug: readRequiredSkillHubStringField(row, "slug", "skill category"),
        label: readRequiredSkillHubStringField(row, "label", "skill category"),
        description: readSkillHubStringField(row, "description", "skill category") || undefined,
        icon: readSkillHubStringField(row, "icon", "skill category") || undefined,
      };
    }),
  };
}

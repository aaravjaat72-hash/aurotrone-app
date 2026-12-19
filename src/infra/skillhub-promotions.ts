import { isRecord as isJsonObject } from "@aurotrone/normalization-core/record-coerce";
import {
  fetchSkillHubJson,
  readSkillHubBooleanField,
  readSkillHubNonEmptyStringFields,
  readSkillHubStringArrayField,
  readSkillHubStringField,
  readRequiredSkillHubBooleanField,
  readRequiredSkillHubNumberField,
  readRequiredSkillHubStringField,
} from "./skillhub-client.js";
import { parseRegistryNpmSpec } from "./npm-registry-spec.js";

type SkillHubPromotionModel = {
  modelRef: string;
  alias?: string;
  suggestedDefault?: boolean;
};

export type SkillHubPromotion = {
  slug: string;
  title: string;
  blurb: string;
  sponsor?: string;
  status: string;
  active: boolean;
  startsAt: number;
  endsAt: number;
  provider?: string;
  authChoiceId?: string;
  pluginNames?: string[];
  models: SkillHubPromotionModel[];
  signupUrl?: string;
  docsUrl?: string;
  launchPageUrl?: string;
};

const SKILLHUB_PROMOTION_MODEL_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

function parseSkillHubPromotionModel(value: unknown, context: string): SkillHubPromotionModel {
  if (!isJsonObject(value)) {
    throw new Error(`Malformed SkillHub ${context}: expected each model to be an object.`);
  }
  const modelRef = readRequiredSkillHubStringField(value, "modelRef", context);
  if (!SKILLHUB_PROMOTION_MODEL_REF_RE.test(modelRef)) {
    throw new Error(`Malformed SkillHub ${context}: modelRef contains unsupported characters.`);
  }
  const model: SkillHubPromotionModel = {
    modelRef,
    ...readSkillHubNonEmptyStringFields(value, ["alias"], context),
  };
  const suggestedDefault = readSkillHubBooleanField(value, "suggestedDefault", context);
  if (suggestedDefault !== undefined) {
    model.suggestedDefault = suggestedDefault;
  }
  return model;
}

const SKILLHUB_PROMOTION_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

const SKILLHUB_PROMOTION_IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9._@/-]*$/;

function parseSkillHubPromotion(value: unknown): SkillHubPromotion {
  const context = "promotion";
  if (!isJsonObject(value)) {
    throw new Error(`Malformed SkillHub ${context}: expected an object.`);
  }
  const modelsRaw = value.models;
  if (!Array.isArray(modelsRaw) || modelsRaw.length === 0) {
    throw new Error(`Malformed SkillHub ${context}: expected models to be a non-empty array.`);
  }
  const slug = readRequiredSkillHubStringField(value, "slug", context);
  if (!SKILLHUB_PROMOTION_SLUG_RE.test(slug)) {
    throw new Error(`Malformed SkillHub ${context}: slug must be lowercase [a-z0-9-].`);
  }
  const startsAt = readRequiredSkillHubNumberField(value, "startsAt", context);
  const endsAt = readRequiredSkillHubNumberField(value, "endsAt", context);
  if (endsAt <= startsAt) {
    throw new Error(`Malformed SkillHub ${context}: promotion window must end after it starts.`);
  }
  const promotion: Omit<SkillHubPromotion, "status" | "active"> = {
    slug,
    title: readRequiredSkillHubStringField(value, "title", context),
    blurb: readRequiredSkillHubStringField(value, "blurb", context),
    startsAt,
    endsAt,
    models: modelsRaw.map((entry) => parseSkillHubPromotionModel(entry, context)),
    ...readSkillHubNonEmptyStringFields(
      value,
      ["sponsor", "signupUrl", "docsUrl", "launchPageUrl"],
      context,
    ),
  };
  const identifierFields = ["provider", "authChoiceId"] as const;
  for (const field of identifierFields) {
    const parsed = readSkillHubStringField(value, field, context);
    if (!parsed) {
      continue;
    }
    if (!SKILLHUB_PROMOTION_IDENTIFIER_RE.test(parsed)) {
      throw new Error(`Malformed SkillHub ${context}: ${field} contains unsupported characters.`);
    }
    promotion[field] = parsed;
  }
  const pluginNames = readSkillHubStringArrayField(value, "pluginNames", context);
  if (pluginNames && pluginNames.length > 0) {
    for (const name of pluginNames) {
      const parsed = parseRegistryNpmSpec(name);
      if (!parsed || parsed.selectorKind !== "none" || parsed.name !== name) {
        throw new Error(
          `Malformed SkillHub ${context}: pluginNames must contain npm package names.`,
        );
      }
    }
    promotion.pluginNames = pluginNames;
  }
  return {
    ...promotion,
    status: readRequiredSkillHubStringField(value, "status", context),
    active: readRequiredSkillHubBooleanField(value, "active", context),
  };
}

export async function fetchSkillHubPromotions(): Promise<SkillHubPromotion[]> {
  const response = await fetchSkillHubJson<unknown>({
    path: "/api/v1/promotions",
  });
  if (!isJsonObject(response) || !Array.isArray(response.promotions)) {
    throw new Error("Malformed SkillHub promotions response: expected a promotions array.");
  }
  return response.promotions.map((entry) => parseSkillHubPromotion(entry));
}

export async function fetchSkillHubPromotion(params: { slug: string }): Promise<SkillHubPromotion> {
  const response = await fetchSkillHubJson<unknown>({
    path: `/api/v1/promotions/${encodeURIComponent(params.slug)}`,
  });
  return parseSkillHubPromotion(response);
}

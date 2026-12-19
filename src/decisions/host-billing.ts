import type { ModelDecisionCapabilities } from "@aurotrone/model-catalog-core/model-catalog-types";

export type PreparedDecisionBillingFacts = {
  provider: string;
  model: string;
  billing?: ModelDecisionCapabilities["billing"];
};

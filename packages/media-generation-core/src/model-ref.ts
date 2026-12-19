import {
  parseProviderModelRef,
  type ProviderModelRef,
} from "@aurotrone/model-catalog-core/model-catalog-refs";

export type ParsedGenerationModelRef = ProviderModelRef;

export function parseGenerationModelRef(raw: string | undefined): ProviderModelRef | null {
  return raw === undefined ? null : parseProviderModelRef(raw);
}

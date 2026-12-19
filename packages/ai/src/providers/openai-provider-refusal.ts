import {
  readProviderRefusalReview,
  type ProviderRefusalReview,
} from "@aurotrone/llm-core/diagnostics";
import { isRecord } from "@aurotrone/normalization-core/record-coerce";

export function readOpenAIMisalignmentReview(
  value: unknown,
  continuationSupported: boolean,
): ProviderRefusalReview | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return readProviderRefusalReview({
    explanation: value.detailed_explanation ?? value.detailedExplanation,
    errorType: value.error_type ?? value.errorType,
    ...(continuationSupported ? { continuation: value.steer } : {}),
  });
}

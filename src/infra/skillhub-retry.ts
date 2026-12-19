import { isTransientNetworkError } from "../../packages/ai/src/utils/retryable-network-errors.js";
import { parseRetryAfterHeaderSeconds } from "./retry-after.js";
import { retryAsync } from "./retry.js";

const SKILLHUB_RETRY_DELAYS_MS = [1_000, 3_000, 10_000, 30_000] as const;
const SKILLHUB_MAX_RETRY_AFTER_MS = 60_000;

type SkillHubResponseHandle = {
  response: Response;
};

class RetryableSkillHubResponse<T extends SkillHubResponseHandle> extends Error {
  constructor(readonly result: T) {
    super(`SkillHub request returned retryable status ${result.response.status}`);
  }
}

function isRetryableSkillHubStatus(status: number, retryRateLimit: boolean): boolean {
  return (retryRateLimit && status === 429) || [500, 502, 503, 504].includes(status);
}

function parseRetryAfterMs(headers: Headers): number | undefined {
  const retryAfterSeconds = parseRetryAfterHeaderSeconds(headers.get("retry-after"));
  if (retryAfterSeconds === undefined) {
    return undefined;
  }
  const delayMs = retryAfterSeconds * 1_000;
  return delayMs;
}

export async function retrySkillHubRead<T extends SkillHubResponseHandle>(
  request: () => Promise<T>,
  options: {
    disposeRetry: (result: T) => Promise<void>;
    retryRateLimit?: boolean;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<T> {
  try {
    return await retryAsync(
      async () => {
        const result = await request();
        if (isRetryableSkillHubStatus(result.response.status, options.retryRateLimit === true)) {
          throw new RetryableSkillHubResponse(result);
        }
        return result;
      },
      {
        attempts: SKILLHUB_RETRY_DELAYS_MS.length + 1,
        minDelayMs: 0,
        maxDelayMs: SKILLHUB_MAX_RETRY_AFTER_MS,
        delayMs: ({ attempt }) => SKILLHUB_RETRY_DELAYS_MS[attempt - 1] ?? 0,
        retryAfterMs: (error) =>
          error instanceof RetryableSkillHubResponse
            ? parseRetryAfterMs(error.result.response.headers)
            : undefined,
        shouldRetry: (error) =>
          error instanceof RetryableSkillHubResponse
            ? (parseRetryAfterMs(error.result.response.headers) ?? 0) <= SKILLHUB_MAX_RETRY_AFTER_MS
            : isTransientNetworkError(error instanceof Error && error.cause ? error.cause : error),
        onRetry: async ({ err }) => {
          if (err instanceof RetryableSkillHubResponse) {
            await options.disposeRetry(err.result);
          }
        },
        sleep: options.sleep,
      },
    );
  } catch (error) {
    if (error instanceof RetryableSkillHubResponse) {
      return error.result;
    }
    throw error;
  }
}

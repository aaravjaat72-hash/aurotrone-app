import { resolveTimerTimeoutMs } from "@aurotrone/normalization-core/number-coercion";
import { sleepWithAbort } from "@aurotrone/retry";
import { createAbortError } from "../infra/abort-signal.js";

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  const delayMs = resolveTimerTimeoutMs(ms, 0, 0);
  if (signal) {
    if (signal.aborted) {
      return Promise.reject(
        createAbortError("aborted", { cause: signal.reason ?? new Error("aborted") }),
      );
    }
    return sleepWithAbort(delayMs, signal);
  }
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

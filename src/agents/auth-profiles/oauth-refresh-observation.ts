import { retainCurrentWorkerNativeSection } from "@aurotrone/worker-runtime/worker";

export function beginOAuthRefreshObservation() {
  return { finish: retainCurrentWorkerNativeSection() };
}

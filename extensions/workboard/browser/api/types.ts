import type { SessionRow } from "@aurotrone/gateway-protocol";

export type { AgentsListResult } from "@aurotrone/gateway-protocol";
export type GatewaySessionRow = SessionRow & {
  hasActiveRun?: boolean;
  abortedLastRun?: boolean;
};

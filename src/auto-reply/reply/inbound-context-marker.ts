export const INBOUND_CONTEXT_MARKER = "⟦aurotrone:ctx⟧";

export function markInboundContextLabel(label: string): string {
  return `${label} ${INBOUND_CONTEXT_MARKER}`;
}

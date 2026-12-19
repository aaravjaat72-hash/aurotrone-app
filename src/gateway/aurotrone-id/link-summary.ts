import type { StoredAuro } from "./auro-store.js";
import { pendingUnlinkHosts } from "./unlink-operations.js";

export function linkSummaryOf(record: StoredAuro | undefined) {
  const state = record?.authority;
  if (!record || !state) {
    return { linked: false as const, ...pendingUnlinkHosts(record) };
  }
  return {
    linked: true as const,
    ...pendingUnlinkHosts(record),
    auroId: record.auro_id,
    hostname: record.hostname ?? undefined,
    rootPub: state.anchor.root_pub,
  };
}

import type { StoredAuro } from "./auro-store.js";

export function createEndpointKeyPin() {
  let key: string | undefined;
  let auroId: string | undefined;
  return {
    retain(endpointKey: string, id: string | undefined) {
      key = endpointKey;
      auroId = id;
    },
    read(record: StoredAuro | undefined): string | undefined {
      if (record?.binding) {
        key = record.binding.body.k_srv;
        auroId = record.auro_id;
      } else if (record && auroId && record.auro_id !== auroId) {
        key = undefined;
        auroId = undefined;
      }
      return key;
    },
  };
}

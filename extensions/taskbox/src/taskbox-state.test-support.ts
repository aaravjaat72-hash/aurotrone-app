import {
  createPluginStateKeyedStoreV2ForTests,
  createPluginStateSyncKeyedStoreForTests,
} from "aurotrone/plugin-sdk/plugin-state-test-runtime";
import type { WarmProfileRecord } from "./taskbox-worker-warm-image-records.js";
import type { TaskboxState } from "./taskbox-worker-warm-image-store.js";

export const taskboxState: TaskboxState = {
  openKeyedStoreV2: (options) =>
    createPluginStateKeyedStoreV2ForTests("taskbox", options, { assertCurrent() {} }),
};

export function openWarmImageStore() {
  return createPluginStateSyncKeyedStoreForTests<WarmProfileRecord>("taskbox", {
    namespace: "warm-images",
    maxEntries: 128,
    overflowPolicy: "reject-new",
  });
}

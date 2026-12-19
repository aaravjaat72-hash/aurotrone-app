import { createSubsystemLogger } from "aurotrone/plugin-sdk/logging-core";
import type { WorkerProfileSuggestionDiscovery } from "aurotrone/plugin-sdk/plugin-entry";
import { createPluginRuntimeStore } from "aurotrone/plugin-sdk/runtime-store";
import { createTaskboxProfileSuggestionDiscovery } from "./src/taskbox-worker-profile-suggestion.js";

const discovery = createPluginRuntimeStore<WorkerProfileSuggestionDiscovery>({
  key: "taskbox:worker-profile-discovery",
  errorMessage: "Taskbox profile discovery has not initialized",
});

export const discoverWorkerProfile: WorkerProfileSuggestionDiscovery = (params) => {
  let resolve = discovery.tryGetRuntime();
  if (!resolve) {
    const log = createSubsystemLogger("taskbox");
    resolve = createTaskboxProfileSuggestionDiscovery({ warn: (message) => log.warn(message) });
    discovery.setRuntime(resolve);
  }
  return resolve(params);
};

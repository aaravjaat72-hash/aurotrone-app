import type { AcquireConfiguredProviderLocalService } from "aurotrone/plugin-sdk/embedding-providers";
import type { MemoryCoreOpenKeyedStore } from "../dreaming-state.js";

export type MemoryCoreRuntimeHost = {
  acquireLocalService?: AcquireConfiguredProviderLocalService;
  openKeyedStore?: MemoryCoreOpenKeyedStore;
  runInBackgroundContext?: <T>(run: () => T) => T;
};

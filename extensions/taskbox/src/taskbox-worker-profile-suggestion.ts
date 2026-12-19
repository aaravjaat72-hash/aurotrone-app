import type {
  SuggestedWorkerProfile,
  WorkerProfileSuggestionDiscovery,
} from "aurotrone/plugin-sdk/plugin-entry";
import { isRecord, normalizeOptionalString } from "aurotrone/plugin-sdk/string-coerce-runtime";
import { findTaskboxBinary } from "./taskbox-binary.js";
import { createTaskboxMachineCatalogResolver } from "./taskbox-worker-machine-options.js";
import { loadTaskboxConfigShow } from "./taskbox-worker-preflight.js";

const STANDARD_CLASSES = ["tiny", "small", "standard", "fast", "large", "beast"];

export function createTaskboxProfileSuggestionDiscovery(dependencies: {
  warn: (message: string) => void;
}): WorkerProfileSuggestionDiscovery {
  let cached: Promise<SuggestedWorkerProfile | undefined> | undefined;

  const discover = async (): Promise<SuggestedWorkerProfile | undefined> => {
    const binary = findTaskboxBinary({ pathEnv: process.env.PATH });
    if (!binary) {
      return undefined;
    }
    const config = await loadTaskboxConfigShow({ binary });
    if (!isRecord(config) || config.providerSelected !== true) {
      return undefined;
    }
    const provider = normalizeOptionalString(config.provider)?.toLowerCase();
    if (!provider) {
      return undefined;
    }
    const coordinator = normalizeOptionalString(config.coordinator);
    if (coordinator) {
      if (config.brokerAuth !== "configured" && config.brokerAuth !== "command") {
        return undefined;
      }
    } else {
      const statuses = isRecord(config.providerStatus)
        ? config.providerStatus.providers
        : undefined;
      const selected = isRecord(statuses) ? statuses[provider] : undefined;
      const configuration = isRecord(selected) ? selected.configuration : undefined;
      if (!isRecord(configuration) || configuration.state !== "explicit") {
        return undefined;
      }
    }
    const catalog = await createTaskboxMachineCatalogResolver({
      resolveBinary: async () => binary,
      warn: dependencies.warn,
    })(provider);
    const machineClass = STANDARD_CLASSES.find((candidate) =>
      catalog?.machines.some((machine) => machine.os === "linux" && machine.class === candidate),
    );
    if (!machineClass) {
      return undefined;
    }
    return {
      id: "cloud",
      providerDisplayId: provider,
      profile: {
        provider: "taskbox",
        install: "bundle",
        suspendAfter: "45m",
        settings: {
          provider,
          target: "linux",
          class: machineClass,
          ttl: "4h",
          idleTimeout: "45m",
          warmImage: true,
        },
      },
    };
  };

  return ({ refresh }) => {
    if (refresh || !cached) {
      cached = discover().catch((error: unknown) => {
        dependencies.warn(`Taskbox profile discovery unavailable: ${String(error)}`);
        return undefined;
      });
    }
    return cached;
  };
}

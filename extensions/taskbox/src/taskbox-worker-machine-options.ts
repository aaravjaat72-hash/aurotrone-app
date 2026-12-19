import { coerceErrorMessage } from "aurotrone/plugin-sdk/error-runtime";
import type { WorkerProfile, WorkerProvider } from "aurotrone/plugin-sdk/plugin-entry";
import {
  asPositiveSafeInteger,
  isRecord,
  normalizeOptionalString as nonEmptyString,
} from "aurotrone/plugin-sdk/string-coerce-runtime";
import { runTaskboxProcess } from "./taskbox-process.js";
import { TASKBOX_SANDBOX_TYPES } from "./taskbox-worker-machine-types.js";
import {
  type TaskboxMachineShape,
  type TaskboxOperatingSystem,
  TASKBOX_ENROLLABLE_TARGETS,
  TASKBOX_OS_LABELS,
  isTaskboxSetupTargetCompatible,
  listTaskboxMachineOptions,
  parseTaskboxProfile,
} from "./taskbox-worker-profile.js";
import { TASKBOX_MACHINE_CATALOG_TIMEOUT_MS } from "./taskbox-worker-timeouts.js";

type TaskboxCatalog = {
  operatingSystems: TaskboxOperatingSystem[];
  machines: TaskboxMachineShape[];
};
type TaskboxMachineShapes = ReadonlyMap<string, TaskboxCatalog>;

type TaskboxMachineOptionsResolverDependencies = {
  resolveBinary: (explicit?: string) => Promise<string>;
  warn: (message: string) => void;
};

function parseTaskboxMachineShapes(stdout: string): TaskboxMachineShapes {
  const parsed: unknown = JSON.parse(stdout);
  if (!Array.isArray(parsed)) {
    throw new Error("Taskbox providers returned invalid JSON");
  }
  return new Map(
    parsed.flatMap<[string, TaskboxCatalog]>((entry) => {
      if (!isRecord(entry)) {
        return [];
      }
      const provider = nonEmptyString(entry.provider)?.toLowerCase();
      if (!provider) {
        return [];
      }
      const targets = Array.isArray(entry.targets) ? entry.targets : [];
      const operatingSystems = TASKBOX_ENROLLABLE_TARGETS.filter((os) => targets.includes(os));
      const profiles =
        isRecord(entry.classCatalog) &&
        entry.classCatalog.disposition === "mapped" &&
        Array.isArray(entry.classCatalog.profiles)
          ? entry.classCatalog.profiles.filter(isRecord)
          : [];
      const machines = operatingSystems.flatMap<TaskboxMachineShape>((os) => {
        const [target, windowsMode] = os.split("/");
        const matching = profiles.filter(
          (raw) =>
            raw.target === target && (windowsMode === undefined || raw.windowsMode === windowsMode),
        );
        const amd64 = matching.some((raw) => raw.architecture === "amd64");
        return matching.flatMap<TaskboxMachineShape>((raw) => {
          if ((amd64 && raw.architecture !== "amd64") || !isRecord(raw.primary)) {
            return [];
          }
          const machineClass = nonEmptyString(raw.class);
          if (!machineClass) {
            return [];
          }
          const cpu = asPositiveSafeInteger(raw.primary.vcpu);
          const memory = raw.primary.memory;
          const memoryGb =
            isRecord(memory) && (memory.unit === "GB" || memory.unit === "GiB")
              ? asPositiveSafeInteger(memory.value)
              : undefined;
          return [
            { class: machineClass, os, ...(cpu ? { cpu } : {}), ...(memoryGb ? { memoryGb } : {}) },
          ];
        });
      });
      const catalog = { operatingSystems, machines };
      const selectors = [provider, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
      return selectors.flatMap<[string, TaskboxCatalog]>((value) => {
        const selector = nonEmptyString(value)?.toLowerCase();
        return selector ? [[selector, catalog]] : [];
      });
    }),
  );
}

export function createTaskboxMachineCatalogResolver(
  dependencies: TaskboxMachineOptionsResolverDependencies,
) {
  const machineShapesByBinary = new Map<string, Promise<TaskboxMachineShapes>>();
  const loadMachineShapes = async (binary: string): Promise<TaskboxMachineShapes> => {
    const result = await runTaskboxProcess([binary, "providers", "--json"], {
      maxOutputBytes: 1024 * 1024,
      killProcessTree: true,
      timeoutMs: TASKBOX_MACHINE_CATALOG_TIMEOUT_MS,
    });
    if (result.termination !== "exit" || result.code !== 0) {
      throw new Error(
        `Taskbox providers command failed (${result.termination}, code ${result.code})`,
      );
    }
    return parseTaskboxMachineShapes(result.stdout);
  };

  return async (provider: string, explicitBinary?: string): Promise<TaskboxCatalog | undefined> => {
    const binary = await dependencies.resolveBinary(explicitBinary);
    let shapes = machineShapesByBinary.get(binary);
    if (!shapes) {
      shapes = loadMachineShapes(binary).catch((error: unknown) => {
        machineShapesByBinary.delete(binary);
        dependencies.warn(`Taskbox machine shapes unavailable: ${coerceErrorMessage(error)}`);
        return new Map();
      });
      machineShapesByBinary.set(binary, shapes);
    }
    return (await shapes).get(provider);
  };
}

export function createTaskboxMachineOptionsResolver(
  dependencies: TaskboxMachineOptionsResolverDependencies,
): Required<Pick<WorkerProvider, "listMachineOptions" | "listOperatingSystems">> {
  const resolveMachineCatalog = createTaskboxMachineCatalogResolver(dependencies);
  const resolveCatalog = async (profile: WorkerProfile) => {
    const parsed = parseTaskboxProfile(profile);
    const catalog = await resolveMachineCatalog(parsed.provider, parsed.binary);
    return { parsed, catalog };
  };
  return {
    async listMachineOptions(profile) {
      const { parsed, catalog } = await resolveCatalog(profile);
      const sandbox = parsed.provider === "azure-sandbox";
      const shapes = sandbox ? TASKBOX_SANDBOX_TYPES : catalog?.machines;
      return listTaskboxMachineOptions(
        parsed.type ?? (sandbox && parsed.class ? "2cpu-4gib" : parsed.class),
        catalog && shapes?.filter(({ os }) => isTaskboxSetupTargetCompatible(parsed, os)),
      );
    },
    async listOperatingSystems(profile) {
      const { parsed, catalog } = await resolveCatalog(profile);
      return (catalog?.operatingSystems ?? [])
        .filter((id) => isTaskboxSetupTargetCompatible(parsed, id))
        .map((id) => {
          const label = TASKBOX_OS_LABELS[id];
          return id === parsed.target ? { id, label, default: true } : { id, label };
        });
    },
  };
}

import type { HealthCheck, HealthFinding } from "aurotrone/plugin-sdk/health";
import type {
  OpenKeyedStoreOptions,
  PluginStateEntry,
} from "aurotrone/plugin-sdk/plugin-state-runtime";
import {
  asOptionalRecord as readRecord,
  normalizeOptionalString as nonEmptyString,
} from "aurotrone/plugin-sdk/string-coerce-runtime";
import { findTaskboxBinary } from "./taskbox-binary.js";
import * as managedBinary from "./taskbox-managed-binary.js";
import {
  TASKBOX_WORKER_PROVIDER_ID,
  isReservedTaskboxSetupSecretName,
  parseTaskboxSetupSecrets,
} from "./taskbox-worker-profile.js";
import {
  taskboxWarmImageRecoveryHint,
  TASKBOX_WARM_IMAGE_WAIT_HINT,
  WARM_IMAGE_MAX_ENTRIES,
  taskboxWarmImageHoldingLeaseIds,
  type WarmProfileRecord,
} from "./taskbox-worker-warm-image-records.js";
import {
  admitTaskboxWarmImageProfile,
  projectTaskboxWarmImage,
} from "./taskbox-worker-warm-image-store.js";

export const TASKBOX_CLOUD_WORKER_PROFILE_CHECK_ID = "taskbox/cloud-worker-profiles";
const TASKBOX_SETUP_SECRETS_CHECK_ID = "taskbox/setup-secrets";
const TASKBOX_WARM_IMAGES_CHECK_ID = "taskbox/warm-images";

export type TaskboxDoctorRegistrationHost = {
  readonly aurotroneRoot: string;
  readonly inspectSetupSecrets: (
    names: readonly string[],
    env?: NodeJS.ProcessEnv,
  ) => Promise<
    Array<{
      name: string;
      status: "ready" | "missing" | "missing-bindings" | "conflicting-value" | "unavailable";
    }>
  >;
  readonly getHealthCheck: (id: string) => HealthCheck | undefined;
  readonly registerHealthCheck: (check: HealthCheck) => void;
  readonly listPluginStateEntries: <T>(
    options: OpenKeyedStoreOptions,
  ) => Promise<PluginStateEntry<T>[]>;
};

function createTaskboxCloudWorkerProfileCheck(aurotroneRoot: string): HealthCheck {
  return {
    id: TASKBOX_CLOUD_WORKER_PROFILE_CHECK_ID,
    kind: "plugin",
    description: "Verify configured Taskbox cloud worker and sandbox binaries before use.",
    source: "taskbox",
    async detect(ctx) {
      const targets = Object.entries(ctx.cfg.cloudWorkers?.profiles ?? {})
        .filter(
          ([, profile]) => profile.provider.trim().toLowerCase() === TASKBOX_WORKER_PROVIDER_ID,
        )
        .map(([profileId, profile]) => ({
          id: profileId,
          label: `Cloud worker profile "${profileId}"`,
          settings: readRecord(profile.settings),
          ocPath: `cloudWorkers.profiles.${profileId}.settings.binary`,
        }));
      const sandbox = readRecord(readRecord(ctx.cfg.plugins?.entries?.taskbox?.config)?.sandbox);
      if (sandbox) {
        targets.push({
          id: "sandbox",
          label: "Taskbox sandbox",
          settings: sandbox,
          ocPath: "plugins.entries.taskbox.config.sandbox.binary",
        });
      }
      if (targets.length === 0) {
        return [];
      }
      const probes = new Map<string, ReturnType<typeof managedBinary.probeTaskboxVersion>>();
      const probe = (binary: string) => {
        let pending = probes.get(binary);
        if (!pending) {
          pending = managedBinary.probeTaskboxVersion(binary);
          probes.set(binary, pending);
        }
        return pending;
      };
      let managed: ReturnType<typeof managedBinary.findManagedTaskboxBinary> | undefined;
      const findings: HealthFinding[] = [];
      for (const target of targets) {
        const explicitBinary = nonEmptyString(target.settings?.binary);
        const binary = findTaskboxBinary({
          ...(explicitBinary ? { explicit: explicitBinary } : {}),
          aurotroneRoot,
          pathEnv: ctx.env?.PATH ?? process.env.PATH,
        });
        const result = binary ? await probe(binary) : undefined;
        if (result?.status === "supported") {
          continue;
        }
        try {
          managed ??= managedBinary.findManagedTaskboxBinary({ env: ctx.env });
          if (await managed) {
            continue;
          }
        } catch (error) {
          findings.push({
            checkId: TASKBOX_CLOUD_WORKER_PROFILE_CHECK_ID,
            severity: "warning",
            source: "taskbox",
            target: target.id,
            message: error instanceof Error ? error.message : "Taskbox host is unsupported",
          });
          continue;
        }
        const reason = !result
          ? "has no executable Taskbox binary"
          : result.status === "outdated"
            ? `uses outdated Taskbox ${result.version}`
            : `could not determine its Taskbox version: ${result.reason}`;
        findings.push({
          checkId: TASKBOX_CLOUD_WORKER_PROFILE_CHECK_ID,
          severity: "warning",
          source: "taskbox",
          message: `${target.label} ${reason}. Aurotrone will install its managed Taskbox before use.`,
          ...((binary ?? explicitBinary) ? { path: binary ?? explicitBinary } : {}),
          ocPath: target.ocPath,
          target: target.id,
          requirement: `Taskbox ${managedBinary.TASKBOX_MIN_VERSION} or newer`,
          fixHint: `Run \`aurotrone doctor --fix\` to install the managed Taskbox now, or provision Taskbox ${managedBinary.TASKBOX_MIN_VERSION} or newer using \`${target.ocPath}\`. The existing executable and configuration are preserved.`,
        });
      }
      return findings;
    },
    async repair(ctx, findings) {
      if (findings.length === 0 || ctx.dryRun) {
        return { status: "skipped", changes: [] };
      }
      try {
        const { binary } = await managedBinary.ensureManagedTaskboxBinary({
          binary: managedBinary.resolveManagedTaskboxBinaryPath(ctx.env),
          env: ctx.env,
        });
        return {
          status: "repaired",
          changes: [`Installed managed Taskbox at ${binary}`],
          effects: [{ kind: "package", action: "install", target: binary }],
        };
      } catch (error) {
        return {
          status: "failed",
          changes: [],
          warnings: [
            error instanceof Error ? error.message : "Managed Taskbox installation failed",
          ],
        };
      }
    },
  };
}

function createTaskboxSetupSecretsCheck(host: TaskboxDoctorRegistrationHost): HealthCheck {
  const repairHint =
    "Create or repair protected entries with explicit allowed hosts using aurotrone secrets, then run aurotrone doctor --fix. Store values and destination bindings are never inferred or overwritten.";
  const inspect = async (ctx: Parameters<HealthCheck["detect"]>[0]) => {
    const changes: string[] = [];
    const findings: HealthFinding[] = [];
    if (
      !Object.values(ctx.cfg.cloudWorkers?.profiles ?? {}).some(
        (profile) =>
          profile.provider.trim().toLowerCase() === TASKBOX_WORKER_PROVIDER_ID &&
          readRecord(profile.settings)?.setupEnv !== undefined,
      )
    ) {
      return { config: ctx.cfg, changes, findings };
    }
    const config = structuredClone(ctx.cfg);
    for (const [profileId, profile] of Object.entries(config.cloudWorkers?.profiles ?? {})) {
      const settings = readRecord(profile.settings);
      if (
        profile.provider.trim().toLowerCase() !== TASKBOX_WORKER_PROVIDER_ID ||
        !settings ||
        settings.setupEnv === undefined
      ) {
        continue;
      }
      const path = `cloudWorkers.profiles.${profileId}.settings.setupEnv`;
      let reason: string | undefined;
      let fixHint = repairHint;
      const legacy = settings.setupEnv;
      if (
        !Array.isArray(legacy) ||
        legacy.length > 16 ||
        !legacy.every(
          (name): name is string =>
            typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(name),
        ) ||
        new Set(legacy).size !== legacy.length
      ) {
        reason = "legacy setupEnv is not a bounded list of distinct environment names";
      } else if (legacy.some(isReservedTaskboxSetupSecretName)) {
        reason = `legacy setupEnv contains reserved environment names: ${legacy
          .filter(isReservedTaskboxSetupSecretName)
          .join(", ")}`;
        fixHint =
          "Manually map reserved names under non-reserved setupSecrets keys and update the setup command and repository setup files to use those keys. Existing protected store IDs and destination bindings can stay unchanged. Remove setupEnv after completing that manual migration; Doctor does not rewrite setup commands.";
      } else {
        const facts = legacy.length ? await host.inspectSetupSecrets(legacy, ctx.env) : [];
        const problems = facts.filter(({ status }) => status !== "ready");
        if (facts.length !== legacy.length || problems.length) {
          reason = problems.length
            ? problems.map(({ name, status }) => `${name}: ${status}`).join(", ")
            : "secret-store inspection is incomplete";
        } else {
          try {
            const current = parseTaskboxSetupSecrets(settings.setupSecrets) ?? {};
            const provider = ctx.cfg.secrets?.defaults?.store ?? "default";
            const next = { ...current };
            for (const name of legacy) {
              const existing = current[name];
              if (existing && (existing.provider !== provider || existing.id !== name)) {
                throw new Error(
                  `setupSecrets mapping ${name} conflicts with its same-name store entry`,
                );
              }
              next[name] = { source: "store", provider, id: name };
            }
            settings.setupSecrets = parseTaskboxSetupSecrets(next);
            delete settings.setupEnv;
            changes.push(
              `Migrated ${path} to setupSecrets using existing protected, destination-bound store entries.`,
            );
          } catch (error) {
            reason =
              error instanceof Error ? error.message : "setupSecrets mapping requires repair";
          }
        }
      }
      findings.push({
        checkId: TASKBOX_SETUP_SECRETS_CHECK_ID,
        severity: "warning",
        source: "taskbox",
        target: profileId,
        ocPath: path,
        message: `Taskbox profile ${profileId} uses retired plaintext setupEnv${reason ? ` and needs repair (${reason})` : "; protected store entries are ready to migrate"}.`,
        fixHint,
      });
    }
    return { config, changes, findings };
  };
  return {
    id: TASKBOX_SETUP_SECRETS_CHECK_ID,
    kind: "plugin",
    description: "Migrate retired setup environment forwarding to protected setup secrets.",
    source: "taskbox",
    async detect(ctx) {
      return (await inspect(ctx)).findings;
    },
    async repair(ctx) {
      const result = await inspect(ctx);
      if (ctx.dryRun) {
        return {
          status: "skipped",
          changes: [],
          reason: "Run aurotrone doctor --fix to persist setup secret migration.",
        };
      }
      return {
        status: result.changes.length ? "repaired" : "skipped",
        config: result.changes.length ? result.config : ctx.cfg,
        changes: result.changes,
        warnings: result.findings
          .filter(({ target }) => {
            const settings = readRecord(
              result.config.cloudWorkers?.profiles?.[target ?? ""]?.settings,
            );
            return settings?.setupEnv !== undefined;
          })
          .map(({ message, fixHint }) => `${message} ${fixHint}`),
      };
    },
  };
}

export function registerTaskboxWorkerProviderDoctorChecks(
  host: TaskboxDoctorRegistrationHost,
): void {
  if (!host.getHealthCheck(TASKBOX_SETUP_SECRETS_CHECK_ID)) {
    host.registerHealthCheck(createTaskboxSetupSecretsCheck(host));
  }
  if (!host.getHealthCheck(TASKBOX_CLOUD_WORKER_PROFILE_CHECK_ID)) {
    host.registerHealthCheck(createTaskboxCloudWorkerProfileCheck(host.aurotroneRoot));
  }
  if (!host.getHealthCheck(TASKBOX_WARM_IMAGES_CHECK_ID)) {
    host.registerHealthCheck({
      id: TASKBOX_WARM_IMAGES_CHECK_ID,
      kind: "plugin",
      description: "Report paused Taskbox warm-image captures and retained cleanup obligations.",
      source: "taskbox",
      async detect(ctx) {
        const findings: HealthFinding[] = [];
        const entries = await host.listPluginStateEntries<WarmProfileRecord>({
          namespace: "warm-images",
          maxEntries: WARM_IMAGE_MAX_ENTRIES,
          overflowPolicy: "reject-new",
          ...(ctx.env ? { env: ctx.env } : {}),
        });
        for (const { key, value } of entries) {
          const image = projectTaskboxWarmImage(key, admitTaskboxWarmImageProfile(value)!);
          const facts = [
            image.profileId,
            image.backend,
            image.machineClass,
            image.os,
            image.projectLabel,
          ].filter(Boolean);
          const display = facts.length ? ` (${facts.join(" · ")})` : "";
          const details = {
            checkId: TASKBOX_WARM_IMAGES_CHECK_ID,
            severity: "warning",
            source: "taskbox",
            target: image.profileKey,
          } as const;
          if (image.captureUnsupported) {
            findings.push({
              ...details,
              severity: "info",
              message: `Warm-image native capture${display} is unsupported: ${image.captureUnsupported.message}`,
              fixHint:
                "Workers use an existing compatible snapshot when one is available and otherwise provision cold; capture attempts are skipped until `warmImages.refreshAfter` has elapsed since the refusal. Set `settings.warmImage: false` on the profile to stop capture attempts, or use a Taskbox configuration that supports native checkpoints.",
            });
          }
          if (image.capture) {
            const uncertain = image.capture.phase === "uncertain";
            findings.push({
              ...details,
              severity: uncertain || image.capture.stale ? "warning" : "info",
              message: uncertain
                ? `Warm-image capture ${image.capture.selector}${display} is paused; its provider outcome requires manual reconciliation.`
                : image.capture.stale
                  ? `Warm-image capture ${image.capture.selector}${display} is taking longer than usual.`
                  : `Warm-image capture ${image.capture.selector}${display} is in progress.`,
              fixHint: uncertain
                ? taskboxWarmImageRecoveryHint(image.capture.selector, image.capture.checkpointIds)
                : TASKBOX_WARM_IMAGE_WAIT_HINT,
            });
          }
          if (image.retirement) {
            const holders = taskboxWarmImageHoldingLeaseIds(image, image.retirement.checkpointId);
            const held =
              holders.length > 0
                ? ` Held by allocation leases: ${holders.join(", ").slice(0, 1024)}.`
                : "";
            findings.push({
              ...details,
              message: `Warm-image checkpoint ${image.retirement.checkpointId}${display} is still awaiting deletion.${held}`,
              fixHint:
                "Cleanup retries during periodic maintenance or the next warm-image capture or worker teardown. Confirmed-gone allocation leases are released automatically; live or unconfirmed leases keep their holds. Inspect `aurotrone taskbox warm-images --json` and the Gateway log for holding leases or provider deletion errors if it remains pending.",
            });
          }
        }
        return findings;
      },
    });
  }
}

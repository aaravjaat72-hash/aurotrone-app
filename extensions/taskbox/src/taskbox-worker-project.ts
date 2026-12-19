import type { WorkerProvider } from "aurotrone/plugin-sdk/plugin-entry";
import type { SecretRef } from "aurotrone/plugin-sdk/secret-ref-runtime";
import { taskboxCommandOutput, leaseRunArgs, runTaskboxCommand } from "./taskbox-worker-command.js";
import type { createTaskboxWorkerLeaseLifecycle } from "./taskbox-worker-lease-lifecycle.js";
import { createTaskboxNodeRuntimeSetup } from "./taskbox-worker-node-enrollment.js";
import {
  remainingProvisionTimeout,
  runProvisionSetup,
} from "./taskbox-worker-provision-commands.js";
import { runTaskboxSetupEgress } from "./taskbox-worker-setup-egress.js";
import {
  TASKBOX_PROJECT_PREPARATION_TIMEOUT_MS,
  TASKBOX_SETUP_TIMEOUT_MS,
  resolveTaskboxNodeEnrollmentTimeoutMs,
  WARM_IMAGE_COMMAND_ROUND_TRIP_TIMEOUT_MS,
} from "./taskbox-worker-timeouts.js";
import type { RecipePreparation } from "./taskbox-worker-warm-image-recipe.js";

type ProjectPreparation = NonNullable<
  NonNullable<Parameters<WorkerProvider["provision"]>[2]>["project"]
>;

export function createTaskboxPreparedProjectRefresh(params: {
  signal: AbortSignal;
  resolveLeaseContext: ReturnType<typeof createTaskboxWorkerLeaseLifecycle>["resolveLeaseContext"];
}): NonNullable<WorkerProvider["refreshPreparedProject"]> {
  return async (lease, project) => {
    const signal = AbortSignal.any([params.signal, project.signal]);
    const assertCurrent = () => {
      signal.throwIfAborted();
      project.assertCurrent();
    };
    assertCurrent();
    const { context, profile } = await params.resolveLeaseContext({ ...lease, signal });
    assertCurrent();
    const deadline = performance.now() + TASKBOX_PROJECT_PREPARATION_TIMEOUT_MS;
    await prepareTaskboxProjectFiles({
      ...context,
      project,
      signal,
      setupSecrets: profile.setupSecrets,
      assertCurrent,
      timeoutMs: () => remainingProvisionTimeout(deadline, TASKBOX_SETUP_TIMEOUT_MS),
    });
    assertCurrent();
  };
}

export async function prepareTaskboxWorkerRuntime(params: {
  context: Omit<Parameters<typeof runProvisionSetup>[0], "phase" | "setup">;
  prepareNodeRuntime: NonNullable<Parameters<WorkerProvider["provision"]>[2]>["prepareNodeRuntime"];
  leaseId: string;
  retainedRuntimeDigests?: readonly string[];
  preparationSignal?: AbortSignal;
  assertCurrent: () => void;
  onSetupFailure: () => void;
  deferCleanup?: boolean;
}) {
  if (!params.prepareNodeRuntime) {
    throw new Error("Taskbox project snapshots require node runtime preparation");
  }
  const runtime = await params.prepareNodeRuntime();
  params.context.signal?.throwIfAborted();
  params.assertCurrent();
  const setup = createTaskboxNodeRuntimeSetup({
    nodeBootstrap: runtime.nodeBootstrap,
    workerBundle: runtime.workerBundle,
    leaseId: params.leaseId,
    target: params.context.profile.target,
    retainedRuntimeDigests: params.retainedRuntimeDigests,
  });
  const timeoutMs = resolveTaskboxNodeEnrollmentTimeoutMs(runtime.bootstrapTimeoutMs);
  return {
    timeoutMs,
    async run(scrubScript?: string) {
      params.context.signal?.throwIfAborted();
      runtime.signal?.throwIfAborted();
      params.assertCurrent();
      try {
        await runProvisionSetup({
          ...params.context,
          phase: "node runtime preparation",
          deferCleanup: params.deferCleanup,
          setup: scrubScript
            ? `${setup.command}\nunset ${Object.keys(setup.forwardedEnv).join(" ")}\n${scrubScript}`
            : setup.command,
          forwardedEnv: setup.forwardedEnv,
          timeoutMs: timeoutMs + (scrubScript ? WARM_IMAGE_COMMAND_ROUND_TRIP_TIMEOUT_MS : 0),
          signal:
            runtime.signal && params.preparationSignal
              ? AbortSignal.any([params.preparationSignal, runtime.signal])
              : (params.preparationSignal ?? runtime.signal),
        });
      } catch (error) {
        params.onSetupFailure();
        throw error;
      }
    },
  };
}

type TaskboxProjectFilesOptions = {
  project: ProjectPreparation;
  binary: string;
  provider: string;
  id: string;
  timeoutMs: () => number;
  signal?: AbortSignal;
  inspectPrepared?: true;
  recordRecipePreparation?: (metadata: RecipePreparation) => Promise<void>;
  setupSecrets?: Readonly<Record<string, SecretRef>>;
  assertCurrent?: () => void;
};

export function prepareTaskboxProjectFiles(
  params: TaskboxProjectFilesOptions & { inspectPrepared: true },
): Promise<undefined>;
export function prepareTaskboxProjectFiles(
  params: TaskboxProjectFilesOptions & { inspectPrepared?: never },
): ReturnType<ProjectPreparation["prepare"]>;
export async function prepareTaskboxProjectFiles(params: TaskboxProjectFilesOptions) {
  const run = async (
    args: string[],
    signal: AbortSignal,
    createScript?: (timeoutMs: number, setupEnv?: Record<string, string>) => string,
  ) => {
    params.project.assertCurrent();
    const timeoutMs = params.timeoutMs();
    const assertCurrent = () => {
      params.signal?.throwIfAborted();
      params.project.assertCurrent();
      params.assertCurrent?.();
    };
    const commandSignal = params.signal ? AbortSignal.any([signal, params.signal]) : signal;
    const result =
      createScript && Object.keys(params.setupSecrets ?? {}).length
        ? await runTaskboxSetupEgress({
            ...params,
            secrets: params.setupSecrets ?? {},
            createScript: (env) => createScript(timeoutMs, env),
            signal: commandSignal,
            timeoutMs,
            assertCurrent,
          })
        : await runTaskboxCommand({
            action: "project preparation",
            args,
            binary: params.binary,
            signal: commandSignal,
            input: createScript?.(timeoutMs),
            timeoutMs,
            assertCurrent,
          });
    assertCurrent();
    return taskboxCommandOutput("project preparation", result);
  };
  if (params.inspectPrepared) {
    if (!params.project.inspectPreparedWorkspace) {
      throw new Error("Enrolled project cannot verify its completed workspace");
    }
    const completed = await params.project.inspectPreparedWorkspace({
      recordRecipePreparation: params.recordRecipePreparation,
      runScript: (input, signal) => run(leaseRunArgs(params), signal, () => input),
    });
    if (completed === false) {
      throw new Error("Enrolled project has no matching completed workspace");
    }
    return undefined;
  }
  return await params.project.prepare({
    ...(params.recordRecipePreparation
      ? { recordRecipePreparation: params.recordRecipePreparation }
      : {}),
    runScript: (input, signal) => run(leaseRunArgs(params), signal, () => input),
    runScriptWithBudget: (createScript, signal) => run(leaseRunArgs(params), signal, createScript),
    upload: async (localPath, remotePath, signal) => {
      await run(
        [
          "cp",
          "--provider",
          params.provider,
          "--id",
          params.id,
          localPath,
          `SANDBOX:${remotePath}`,
        ],
        signal,
      );
    },
  });
}

import type { WorkerProvider } from "aurotrone/plugin-sdk/plugin-entry";
import { taskboxCommandError, leaseRunArgs, runTaskboxCommand } from "./taskbox-worker-command.js";
import { createTaskboxNodeResumeScript } from "./taskbox-worker-node-process.js";
import { assertTaskboxLeaseId, parseTaskboxProfile } from "./taskbox-worker-profile.js";

const RESUME_WORK_TIMEOUT_MS = 120_000;
const RESUME_KILL_GRACE_MS = 20_000;

export function createTaskboxNodeResumer(options: {
  signal: AbortSignal;
  resolveBinary: (binary?: string, signal?: AbortSignal) => Promise<{ binary: string }>;
}): NonNullable<WorkerProvider["resumeNode"]> {
  return async (request) => {
    const signal = AbortSignal.any([request.signal, options.signal]);
    const assertCurrent = () => {
      signal.throwIfAborted();
      request.assertCurrent();
    };
    assertCurrent();
    const profile = parseTaskboxProfile(request.profile);
    if (request.platform !== "linux" || profile.desktop) {
      return;
    }
    assertTaskboxLeaseId(request.leaseId);
    const { binary } = await options.resolveBinary(profile.binary, signal);
    const deadline = performance.now() + RESUME_WORK_TIMEOUT_MS;
    for (const phase of ["inspect", "launch"] as const) {
      assertCurrent();
      const timeoutMs = Math.ceil(deadline - performance.now());
      if (timeoutMs <= 0) {
        throw new Error(`Taskbox node resume exceeded its ${RESUME_WORK_TIMEOUT_MS}ms deadline`);
      }
      const result = await runTaskboxCommand({
        action: "node resume",
        binary,
        args: [
          ...leaseRunArgs({ binary, provider: profile.provider, id: request.leaseId }),
          "--no-hydrate",
        ],
        input: createTaskboxNodeResumeScript(request, phase),
        signal,
        timeoutMs,
        killGraceMs: RESUME_KILL_GRACE_MS,
      });
      assertCurrent();
      if (result.termination !== "exit" || result.code !== 0) {
        throw taskboxCommandError("node resume", result);
      }
    }
  };
}

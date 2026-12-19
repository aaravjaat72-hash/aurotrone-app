import { expect, it, vi } from "vitest";
import { commandResult } from "../../test-support/command-result.test-support.js";
import { parseTaskboxProfile } from "./taskbox-worker-profile.js";
import { runProvisionSetup } from "./taskbox-worker-provision-commands.js";

const logs = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn() }));
// mock-isolation: capture the logger boundary without changing provisioning or parsing.
vi.mock("aurotrone/plugin-sdk/logging-core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("aurotrone/plugin-sdk/logging-core")>()),
  createSubsystemLogger: () => logs,
}));
// mock-isolation: the remote process supplies fixed stdout/stderr; setup consumes it normally.
vi.mock("./taskbox-process.js", () => ({
  runTaskboxProcess: async () =>
    commandResult({
      stdout: "unrelated output must not be logged",
      stderr:
        "TASKBOX_TIMING:aurotrone-bootstrap-download-body:125\r\nTASKBOX_TIMING:aurotrone-bootstrap-installation:900\nTASKBOX_WARNING:aurotrone-bootstrap-unlocked-install:lock unavailable from Gateway\nTASKBOX_TIMING:invalid-secret:123\n",
    }),
}));

it("logs successful bootstrap durations and fallback warnings without forwarding process output", async () => {
  await runProvisionSetup({
    binary: "taskbox",
    provider: "aws",
    inspect: { id: "worker-test", ready: true, state: "running", tailscaleEnabled: false },
    deadline: Date.now() + 10_000,
    profile: parseTaskboxProfile({ provider: "aws", ttl: "1h", idleTimeout: "10m" }),
    stopLease: async () => {},
    phase: "node enrollment setup",
    setup: "fixture",
  });
  expect(logs.info.mock.calls).toEqual([
    ["Cloud worker worker-test: aurotrone-bootstrap-download-body 125ms"],
    ["Cloud worker worker-test: aurotrone-bootstrap-installation 900ms"],
  ]);
  expect(logs.warn.mock.calls).toEqual([
    ["Cloud worker worker-test: using unlocked runtime install (lock unavailable from Gateway)"],
  ]);
});

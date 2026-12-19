import { describe, expect, it } from "vitest";
import {
  assertLiveTaskboxClassSizing,
  resolveLiveTaskboxSandboxConfig,
} from "./taskbox-sandbox.test-support.js";

describe("Taskbox sandbox live sizing", () => {
  it("defaults the lightweight lifecycle scenario to the tiny class", () => {
    expect(resolveLiveTaskboxSandboxConfig({})).toMatchObject({
      class: "tiny",
      binary: "taskbox",
      ttl: "30m",
      idleTimeout: "15m",
    });
  });

  it("preserves explicit test selections without selecting a provider or architecture", () => {
    expect(
      resolveLiveTaskboxSandboxConfig({
        AUROTRONE_E2E_TASKBOX_PROVIDER: "aws",
        AUROTRONE_E2E_TASKBOX_CLASS: "standard",
        AUROTRONE_E2E_TASKBOX_BINARY: "/opt/tools/taskbox",
        TASKBOX_ARCH: "arm64",
        TASKBOX_DEFAULT_CLASS: "beast",
      }),
    ).toEqual({
      provider: "aws",
      class: "standard",
      binary: "/opt/tools/taskbox",
      ttl: "30m",
      idleTimeout: "15m",
    });
  });

  it("admits class-based sizing before provisioning", () => {
    expect(() => assertLiveTaskboxClassSizing('{"serverTypeExplicit":false}')).not.toThrow();
  });

  it.each([
    '{"serverTypeExplicit":true,"serverType":"private-instance"}',
    "{}",
    "null",
    '{"serverTypeExplicit":"false"}',
    "invalid-json",
  ])("rejects inherited exact types or unverified sizing (%s)", (config) => {
    expect(() => assertLiveTaskboxClassSizing(config)).toThrow(
      /clear TASKBOX_SERVER_TYPE and explicit server type settings/i,
    );
    expect(() => assertLiveTaskboxClassSizing(config)).not.toThrow(/private-instance/);
  });
});

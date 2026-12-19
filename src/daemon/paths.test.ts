import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveGatewayTaskScriptPath } from "./paths.js";

describe("resolveGatewayTaskScriptPath", () => {
  it.each([
    {
      name: "uses default path when AUROTRONE_PROFILE is unset",
      env: { USERPROFILE: "C:\\Users\\test" },
      expected: path.join("C:\\Users\\test", ".aurotrone", "gateway.cmd"),
    },
    {
      name: "uses profile-specific path when AUROTRONE_PROFILE is set to a custom value",
      env: { USERPROFILE: "C:\\Users\\test", AUROTRONE_PROFILE: "jbphoenix" },
      expected: path.join("C:\\Users\\test", ".aurotrone-jbphoenix", "gateway.cmd"),
    },
    {
      name: "prefers AUROTRONE_STATE_DIR over profile-derived defaults",
      env: {
        USERPROFILE: "C:\\Users\\test",
        AUROTRONE_PROFILE: "rescue",
        AUROTRONE_STATE_DIR: "C:\\State\\aurotrone",
      },
      expected: path.join("C:\\State\\aurotrone", "gateway.cmd"),
    },
    {
      name: "falls back to HOME when USERPROFILE is not set",
      env: { HOME: "/home/test", AUROTRONE_PROFILE: "default" },
      expected: path.join("/home/test", ".aurotrone", "gateway.cmd"),
    },
    {
      name: "uses a custom task script file name inside the state directory",
      env: {
        USERPROFILE: "C:\\Users\\test",
        AUROTRONE_TASK_SCRIPT_NAME: "gateway-node.cmd",
      },
      expected: path.join("C:\\Users\\test", ".aurotrone", "gateway-node.cmd"),
    },
  ])("$name", ({ env, expected }) => {
    expect(resolveGatewayTaskScriptPath(env)).toBe(expected);
  });

  it.each(["nested/gateway.cmd", "nested\\gateway.cmd", "gateway..cmd"])(
    "rejects non-file task script name %s",
    (scriptName) => {
      expect(() =>
        resolveGatewayTaskScriptPath({
          USERPROFILE: "C:\\Users\\test",
          AUROTRONE_TASK_SCRIPT_NAME: scriptName,
        }),
      ).toThrow("AUROTRONE_TASK_SCRIPT_NAME must be a file name only");
    },
  );
});

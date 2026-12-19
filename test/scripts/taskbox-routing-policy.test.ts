import { describe, expect, it } from "vitest";
import {
  taskboxProviderChain,
  normalizeTaskboxWorkload,
} from "../../scripts/taskbox-routing-policy.mts";

const advertisedProviders = ["ascii-box", "aws", "azure", "blacksmith-testbox", "daytona"];

describe("Taskbox routing policy", () => {
  it("normalizes supported workload aliases", () => {
    expect(normalizeTaskboxWorkload("check")).toBe("ci-fast");
    expect(normalizeTaskboxWorkload("release")).toBe("release-proof");
    expect(normalizeTaskboxWorkload("unknown")).toBeNull();
  });

  it.each([
    ["ci-fast", "blacksmith-testbox", "linux", ["ascii-box", "daytona", "azure", "aws"]],
    ["ci-proof", "blacksmith-testbox", "linux", ["ascii-box", "daytona", "azure", "aws"]],
    ["release-proof", "blacksmith-testbox", "linux", ["ascii-box", "daytona", "azure", "aws"]],
    ["ci-proof", "aws", "linux", ["ascii-box", "daytona", "azure", "aws"]],
    ["interactive", "blacksmith-testbox", "linux", ["daytona", "azure", "aws"]],
    ["untrusted", "blacksmith-testbox", "linux", ["azure", "aws"]],
    ["ci-fast", "blacksmith-testbox", "windows", ["azure", "aws"]],
    ["ci-fast", "blacksmith-testbox", "macos", ["aws"]],
  ] as const)("routes %s from %s on %s", (workload, configuredProvider, target, expected) => {
    expect(
      taskboxProviderChain({
        workload,
        configuredProvider,
        target,
        advertisedProviders,
      }),
    ).toEqual(expected);
  });
});

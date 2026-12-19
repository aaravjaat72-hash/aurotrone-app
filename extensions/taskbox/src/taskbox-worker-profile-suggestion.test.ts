import { afterEach, expect, it, vi } from "vitest";
import * as binaryDiscovery from "./taskbox-binary.js";
import * as processRunner from "./taskbox-process.js";
import { createTaskboxProfileSuggestionDiscovery } from "./taskbox-worker-profile-suggestion.js";
import { parseTaskboxProfile } from "./taskbox-worker-profile.js";
import { commandResult } from "./taskbox-worker-provider.test-support.js";

afterEach(() => vi.restoreAllMocks());

const coordinatorConfig = {
  provider: "aws",
  providerSelected: true,
  coordinator: "https://coordinator.example.test",
  brokerAuth: "configured",
};
const profiles = [
  { class: "standard", target: "linux", architecture: "amd64", primary: { vcpu: 8 } },
  { class: "tiny", target: "windows", architecture: "amd64", primary: { vcpu: 2 } },
  { class: "small", target: "linux", architecture: "amd64", primary: { vcpu: 4 } },
];
function directConfig(state: string) {
  const aws = { configuration: { state } };
  return { provider: "aws", providerSelected: true, providerStatus: { providers: { aws } } };
}

function fixture(config: unknown = coordinatorConfig, targets = ["linux", "windows"]) {
  const catalog = [{ provider: "aws", targets, classCatalog: { disposition: "mapped", profiles } }];
  const runCommand = vi.spyOn(processRunner, "runTaskboxProcess");
  runCommand.mockImplementation(async (argv) =>
    commandResult({ stdout: JSON.stringify(argv[1] === "config" ? config : catalog) }),
  );
  const warn = vi.fn();
  vi.spyOn(binaryDiscovery, "findTaskboxBinary").mockReturnValue(
    config === null ? undefined : "/fixture/taskbox",
  );
  const discover = createTaskboxProfileSuggestionDiscovery({ warn });
  return { discover, runCommand, warn };
}

it.each([coordinatorConfig, directConfig("explicit")])("suggests Linux: %j", async (config) => {
  const { discover } = fixture(config);
  const suggestion = await discover({});
  const machine = { provider: "aws", class: "small", target: "linux" };
  expect(suggestion).toEqual({
    id: "cloud",
    providerDisplayId: "aws",
    profile: {
      provider: "taskbox",
      install: "bundle",
      suspendAfter: "45m",
      settings: { ...machine, ttl: "4h", idleTimeout: "45m", warmImage: true },
    },
  });
  expect(parseTaskboxProfile(suggestion!.profile.settings!)).toMatchObject(machine);
});

it.each([
  [null, []],
  [{ ...coordinatorConfig, providerSelected: false }, ["linux"]],
  [{ ...coordinatorConfig, brokerAuth: "missing" }, ["linux"]],
  [directConfig("defaults_only"), ["linux"]],
  [coordinatorConfig, ["windows"]],
])("rejects unusable configuration/catalog: %j %j", async (config, targets) => {
  const { discover, runCommand } = fixture(config, targets);
  expect(await discover({})).toBeUndefined();
  if (config === null) {
    expect(runCommand).not.toHaveBeenCalled();
  }
});

it("caches failed discovery and refreshes only on explicit adoption", async () => {
  const { discover, runCommand, warn } = fixture();
  runCommand.mockRejectedValueOnce(new Error("CLI unavailable"));
  expect(await discover({})).toBeUndefined();
  expect(await discover({})).toBeUndefined();
  expect(runCommand).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("CLI unavailable"));
  expect(await discover({ refresh: true })).toMatchObject({ id: "cloud" });
  expect(await discover({})).toMatchObject({ id: "cloud" });
  expect(runCommand).toHaveBeenCalledTimes(3);
});

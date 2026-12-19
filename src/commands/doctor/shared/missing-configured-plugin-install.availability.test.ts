import fs from "node:fs";
import path from "node:path";
import { expectDefined } from "@aurotrone/normalization-core";
import { beforeAll, expect, it, vi } from "vitest";
import type { AurotroneConfigWithLegacyRoster } from "../../../config/legacy.roster.js";
import type { PluginInstallRecord } from "../../../config/types.plugins.js";
import { getOfficialExternalPluginCatalogEntry } from "../../../plugins/official-external-plugin-catalog.js";
import { createPluginMetadataSnapshotFixture } from "../../../plugins/plugin-metadata.test-support.js";
import { setupPluginInstallTestState } from "./missing-configured-plugin-install.test-helpers.js";

const mocks = vi.hoisted(() => ({
  installPluginFromSkillHub: vi.fn(),
  installPluginFromNpmSpec: vi.fn(),
  loadInstalledPluginIndexInstallRecords: vi.fn(),
  loadManifestMetadataSnapshot: vi.fn(),
  writePersistedInstalledPluginIndexInstallRecordsWithLease:
    vi.fn<
      typeof import("../../../plugins/installed-plugin-index-records.js").writePersistedInstalledPluginIndexInstallRecordsWithLease
    >(),
}));

vi.mock("../../../plugins/skillhub.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../plugins/skillhub.js")>()),
  installPluginFromSkillHub: mocks.installPluginFromSkillHub,
}));
vi.mock("../../../plugins/install.js", () => ({
  installPluginFromNpmSpec: mocks.installPluginFromNpmSpec,
}));
vi.mock("../../../plugins/installed-plugin-index-records.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../plugins/installed-plugin-index-records.js")>()),
  loadInstalledPluginIndexInstallRecords: mocks.loadInstalledPluginIndexInstallRecords,
  writePersistedInstalledPluginIndexInstallRecordsWithLease:
    mocks.writePersistedInstalledPluginIndexInstallRecordsWithLease,
}));
vi.mock("../../../plugins/manifest-contract-eligibility.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../plugins/manifest-contract-eligibility.js")>()),
  loadManifestMetadataSnapshot: mocks.loadManifestMetadataSnapshot,
}));
vi.mock("../../../plugins/capability-consent.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../plugins/capability-consent.js")>()),
  prepareManagedPluginArtifactConsentHandler: async () => ({
    onPluginArtifactAccept: async () => {},
    onBeforePluginArtifactCommit: async () => {},
    applyAcceptedSurface: (_pluginId: string, record: PluginInstallRecord) => record,
  }),
}));

const { testEnv: isolatedEnv, tempDirs } = await setupPluginInstallTestState();
const testEnv: NodeJS.ProcessEnv = {
  ...isolatedEnv,
  AUROTRONE_COMPATIBILITY_HOST_VERSION: "2026.9.4",
};

beforeAll(async () => {
  await import("./missing-configured-plugin-install.js");
});

it("refreshes a stale SkillHub Codex runtime using its declared official catalog source", async () => {
  expectDefined(getOfficialExternalPluginCatalogEntry("codex"), "official Codex catalog entry");
  const installDir = tempDirs.make("aurotrone-skillhub-runtime-repair-");
  fs.writeFileSync(
    path.join(installDir, "package.json"),
    JSON.stringify({ name: "@aurotrone/codex", version: "2026.9.3" }),
  );
  const skillhub = {
    source: "skillhub",
    skillhubUrl: "https://skillhub.ai",
    skillhubPackage: "@aurotrone/codex",
    skillhubFamily: "code-plugin",
    skillhubChannel: "official",
  } as const;
  mocks.loadInstalledPluginIndexInstallRecords.mockResolvedValue({
    codex: {
      ...skillhub,
      spec: "skillhub:@aurotrone/codex",
      installPath: installDir,
      version: "2026.9.3",
      integrity: "sha256-old-codex",
    },
  });
  mocks.loadManifestMetadataSnapshot.mockReturnValue(
    createPluginMetadataSnapshotFixture({
      plugins: [
        {
          id: "codex",
          origin: "global",
          rootDir: installDir,
          packageVersion: "2026.9.3",
          providers: ["codex"],
        },
      ],
    }),
  );
  mocks.installPluginFromSkillHub.mockResolvedValueOnce({
    ok: true,
    pluginId: "codex",
    targetDir: installDir,
    version: "2026.9.4",
    skillhub: { ...skillhub, version: "2026.9.4", integrity: "sha256-new-codex" },
  });
  const { repairMissingConfiguredPluginInstalls } =
    await import("./missing-configured-plugin-install.js");
  const cfg: AurotroneConfigWithLegacyRoster = {
    update: { channel: "stable" },
    agents: {
      defaults: { model: "openai/gpt-5.5", agentRuntime: { id: "codex" } },
    },
  };
  const result = await repairMissingConfiguredPluginInstalls({
    cfg,
    env: testEnv,
  });

  expect(mocks.installPluginFromSkillHub).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      spec: "skillhub:@aurotrone/codex@2026.9.4",
      expectedPluginId: "codex",
      baseUrl: "https://skillhub.ai",
      mode: "update",
      expectedIntegrity: undefined,
    }),
  );
  expect(mocks.installPluginFromNpmSpec).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    changes: ['Refreshed stale configured plugin "codex" from skillhub:@aurotrone/codex@2026.9.4.'],
    repairedPluginIds: ["codex"],
    warnings: [],
    records: {
      codex: {
        ...skillhub,
        spec: "skillhub:@aurotrone/codex",
        installPath: installDir,
        version: "2026.9.4",
        integrity: "sha256-new-codex",
      },
    },
  });
  expect(mocks.writePersistedInstalledPluginIndexInstallRecordsWithLease).toHaveBeenCalledWith(
    result.records,
    expect.any(Object),
  );
});

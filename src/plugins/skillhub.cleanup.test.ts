import path from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { auroHubVersionMetadata } from "./skillhub.test-fixtures.js";
import {
  auroHubPackageDetail,
  createSkillHubArchiveFactory,
  createLoggerSpies,
  DEMO_PLUGIN_ARCHIVE_ENTRIES,
} from "./skillhub.test-support.js";

const mocks = vi.hoisted(() => ({
  detail: vi.fn(),
  artifact: vi.fn(),
  download: vi.fn(),
}));
vi.mock("../infra/skillhub-packages.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../infra/skillhub-packages.js")>()),
  fetchSkillHubPackageDetail: mocks.detail,
  fetchSkillHubPackageArtifact: mocks.artifact,
}));
vi.mock("../infra/skillhub-artifacts.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../infra/skillhub-artifacts.js")>()),
  downloadSkillHubPackageArchive: mocks.download,
}));

const homes = useAutoCleanupTempDirTracker(afterAll);
const home = homes.make("aurotrone-skillhub-cleanup-home-");
const createArchive = createSkillHubArchiveFactory(afterEach);
let installPluginFromSkillHub: typeof import("./skillhub.js").installPluginFromSkillHub;
beforeAll(async () => {
  for (const [key, value] of Object.entries({
    HOME: home,
    AUROTRONE_HOME: path.join(home, ".aurotrone"),
    AUROTRONE_STATE_DIR: path.join(home, "state"),
    AUROTRONE_CONFIG_PATH: path.join(home, "config.json"),
    XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_DATA_HOME: path.join(home, "data"),
    XDG_CACHE_HOME: path.join(home, "cache"),
    XDG_STATE_HOME: path.join(home, "xdg-state"),
  })) {
    vi.stubEnv(key, value);
  }
  ({ installPluginFromSkillHub } = await import("./skillhub.js"));
});
afterEach(() => vi.resetAllMocks());
afterAll(() => vi.unstubAllEnvs());

it.each([true, false])(
  "warns about temporary archive cleanup failure without replacing install success %s",
  async (success) => {
    const archive = await createArchive(DEMO_PLUGIN_ARCHIVE_ENTRIES);
    const cleanup = vi.fn().mockRejectedValue(new Error("fixture archive cleanup failed"));
    const logger = createLoggerSpies();
    mocks.detail.mockResolvedValueOnce(auroHubPackageDetail({ latestVersion: "2026.3.22" }));
    mocks.artifact.mockResolvedValueOnce(auroHubVersionMetadata({ sha256hash: archive.integrity }));
    mocks.download.mockResolvedValueOnce({ ...archive, cleanup });

    const result = await installPluginFromSkillHub({
      spec: "skillhub:demo@2026.3.22",
      logger,
      dryRun: true,
      extensionsDir: path.join(path.dirname(archive.archivePath), "extensions"),
      expectedPluginId: success ? "demo" : "other",
      env: { AUROTRONE_COMPATIBILITY_HOST_VERSION: "2026.3.22" },
    });
    expect(result).toMatchObject(
      success
        ? { ok: true, pluginId: "demo", version: "2026.3.22" }
        : { ok: false, code: "plugin_id_mismatch" },
    );
    expect(cleanup).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith(
      "Failed to remove temporary SkillHub archive: fixture archive cleanup failed",
    );
  },
);

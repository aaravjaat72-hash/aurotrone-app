import { afterEach, expect, it, vi } from "vitest";
import { singleInstallConfig, withPluginState } from "./update-authority.test-support.js";
import { updateNpmInstalledPlugins } from "./update-installed.js";

const install = vi.hoisted(() => vi.fn());
vi.mock("./skillhub.js", async (original) => ({
  ...(await original<typeof import("./skillhub.js")>()),
  installPluginFromSkillHub: install,
}));
afterEach(() => {
  vi.clearAllMocks();
});

it.each([
  ["blocked downgrade", "skillhub_download_blocked", "1.2.3", "1.2.2", false, "skipped"],
  ["blocked absent target", "skillhub_download_blocked", "1.2.3", undefined, false, "error"],
  ["blocked empty target", "skillhub_download_blocked", "1.2.3", "", false, "error"],
  ["blocked absent install", "skillhub_download_blocked", undefined, "1.2.4", false, "error"],
  [
    "unavailable absent install",
    "skillhub_security_unavailable",
    undefined,
    undefined,
    false,
    "error",
  ],
  ["unavailable empty install", "skillhub_security_unavailable", "", undefined, false, "error"],
  ["dry-run unavailable", "skillhub_security_unavailable", "1.2.3", undefined, true, "skipped"],
] as const)(
  "preserves installed SkillHub trust boundaries: %s",
  async (_scenario, code, currentVersion, version, dryRun, status) => {
    await withPluginState("skillhub-update-trust", async (state) => {
      await state.writeJson("extensions/demo/package.json", {
        name: "demo",
        version: currentVersion,
      });
      const config = singleInstallConfig("demo", {
        source: "skillhub",
        spec: "skillhub:demo",
        installPath: state.statePath("extensions", "demo"),
        skillhubUrl: "https://skillhub.ai",
        skillhubPackage: "demo",
        skillhubFamily: "code-plugin",
        skillhubChannel: "official",
      });
      install.mockResolvedValue({ ok: false, code, error: "release trust check failed", version });

      const result = await updateNpmInstalledPlugins({ config, pluginIds: ["demo"], dryRun });

      expect(install).toHaveBeenCalledOnce();
      expect(result.changed).toBe(false);
      expect(result.config).toBe(config);
      expect(result.outcomes).toEqual([
        expect.objectContaining({ pluginId: "demo", status, code }),
      ]);
      if (dryRun) {
        expect(result.outcomes[0]?.message).toBe(
          "Skipped demo SkillHub check: release trust check failed Existing installed plugin left unchanged.",
        );
      }
    });
  },
);

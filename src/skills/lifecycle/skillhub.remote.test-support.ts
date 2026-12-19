import fs from "node:fs/promises";
import path from "node:path";
import { expect, it, vi } from "vitest";
import {
  fetchSkillHubSkillInstallResolutionMock,
  downloadSkillHubSkillArchiveUrlMock,
  archiveCleanupMock,
  withExtractedArchiveRootMock,
  installPackageDirMock,
  evaluateSkillInstallPolicyMock,
  pathExistsMock,
  digestSkillHubSkillTreeMock,
  tempDirs,
  bindHostWorkspace,
  expectInstalledSkill,
  installTestSkill,
  updateTestSkill,
  mockArchiveInstallResolution,
  writeTrackedSkill,
  readSkillHubSkillsLockfile,
  preflightSkillFromSkillHub,
  readTrackedSkillHubSkillSlugs,
  resolveSkillHubSkillVerificationTarget,
  updateSkillsFromSkillHub,
} from "./skillhub.test-support.js";

const read = (root: string, name: string) => fs.readFile(path.join(root, name), "utf8");
async function write(root: string, name: string, content: string) {
  await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
  await fs.writeFile(path.join(root, name), content);
}

export function registerRemoteSkillHubTests(getWorkspaceDir: () => string) {
  async function onHost(host: string, run: () => Promise<void>) {
    const release = bindHostWorkspace(getWorkspaceDir(), host);
    try {
      await run();
    } finally {
      release();
    }
  }
  const verify = (version?: string) =>
    resolveSkillHubSkillVerificationTarget({
      workspaceDir: getWorkspaceDir(),
      slug: "@demo-owner/weather",
      ...(version ? { version } : {}),
    });
  it("installs and reuses a host skill without reading or writing Gateway tracking", async () => {
    const host = await tempDirs.make("aurotrone-skillhub-host-");
    const source = await tempDirs.make("aurotrone-skillhub-source-");
    const integrity = `sha256-${Buffer.from("a".repeat(64), "hex").toString("base64")}`;
    await write(getWorkspaceDir(), ".skillhub/lock.json", "stale Gateway copy");
    await write(source, "SKILL.md", "# Host skill\n");
    pathExistsMock.mockImplementation(async (file: string) =>
      fs.access(file).then(
        () => true,
        () => false,
      ),
    );
    withExtractedArchiveRootMock.mockImplementation(async (params) => params.onExtracted(source));
    installPackageDirMock.mockImplementation(async ({ sourceDir, targetDir }) => {
      await fs.cp(sourceDir, targetDir, { recursive: true });
      return { ok: true };
    });
    downloadSkillHubSkillArchiveUrlMock.mockResolvedValueOnce({
      archivePath: "/tmp/agentreceipt.zip",
      integrity,
      sha256Hex: "a".repeat(64),
      artifact: "archive",
      cleanup: archiveCleanupMock,
    });
    await onHost(host, async () => {
      const result = await installTestSkill(getWorkspaceDir(), "agentreceipt");
      expectInstalledSkill(result, { targetDir: path.join(host, "skills/agentreceipt") });
      expect(await read(host, "skills/agentreceipt/SKILL.md")).toBe("# Host skill\n");
      const lock = JSON.parse(await read(host, ".skillhub/lock.json"));
      expect(lock.skills.agentreceipt).toMatchObject({
        version: "1.0.0",
        skillFile: { path: "SKILL.md" },
      });
      expect(await read(getWorkspaceDir(), ".skillhub/lock.json")).toBe("stale Gateway copy");
      await expect(fs.stat(path.join(getWorkspaceDir(), "skills"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      expect(evaluateSkillInstallPolicyMock).toHaveBeenCalledWith(
        expect.objectContaining({ sourceDir: source }),
      );
      await expect(
        preflightSkillFromSkillHub({
          workspaceDir: getWorkspaceDir(),
          slug: "agentreceipt",
          version: "1.0.0",
          expectedIntegrity: integrity,
        }),
      ).resolves.toEqual({ ok: true, action: "reuse", integrity });
    });
  });

  it("rejects damaged host tracking before downloading, even with an empty Gateway workspace", async () => {
    const host = await tempDirs.make("aurotrone-skillhub-host-damaged-");
    await write(host, ".skillhub/lock.json", "broken");
    await onHost(host, async () => {
      const result = await installTestSkill(getWorkspaceDir(), "agentreceipt");
      expect(result).toMatchObject({
        ok: false,
        error: expect.stringContaining("Malformed workspace SkillHub lockfile"),
      });
      expect(fetchSkillHubSkillInstallResolutionMock).not.toHaveBeenCalled();
      expect(downloadSkillHubSkillArchiveUrlMock).not.toHaveBeenCalled();
    });
  });

  it.each(["clean", "edited", "during-download"] as const)(
    "updates host tracking and preserves the native %s behavior without Gateway files",
    async (scenario) => {
      const host = await tempDirs.make("aurotrone-update-host-");
      const skillDir = path.join(host, "skills/weather");
      await write(skillDir, "SKILL.md", "# Weather\n");
      const { digestSkillHubSkillTree } =
        await vi.importActual<typeof import("./skill-tree-digest.js")>("./skill-tree-digest.js");
      const fileTreeSha256 = await digestSkillHubSkillTree(skillDir);
      await writeTrackedSkill(host, "weather", {
        installedVersion: "0.9.0",
        skillMd: "# Weather\n",
        fileTreeSha256,
      });
      if (scenario === "clean" || scenario === "during-download") {
        digestSkillHubSkillTreeMock.mockResolvedValueOnce(fileTreeSha256);
      }
      await write(getWorkspaceDir(), ".skillhub/lock.json", "stale Gateway copy");
      pathExistsMock.mockImplementation(
        async (input: string) => input === skillDir || input.endsWith("SKILL.md"),
      );
      mockArchiveInstallResolution(
        "weather",
        "1.0.0",
        "https://skillhub.ai/api/v1/download?slug=weather&version=1.0.0",
      );
      if (scenario === "edited") {
        await write(skillDir, "SKILL.md", "# Local edits\n");
      }
      if (scenario === "during-download") {
        downloadSkillHubSkillArchiveUrlMock.mockImplementationOnce(async () => {
          await write(skillDir, "SKILL.md", "# Local edits\n");
          return {
            archivePath: "/tmp/weather.zip",
            integrity: "sha256-test",
            sha256Hex: "a".repeat(64),
            artifact: "archive",
            cleanup: archiveCleanupMock,
          };
        });
      }
      await onHost(host, async () => {
        expect(await readTrackedSkillHubSkillSlugs(getWorkspaceDir())).toEqual(["weather"]);
        const results = await updateTestSkill(getWorkspaceDir(), undefined);
        if (scenario === "edited" || scenario === "during-download") {
          expect(results).toEqual([expect.objectContaining({ ok: false, code: "force_required" })]);
          expect(await read(skillDir, "SKILL.md")).toBe("# Local edits\n");
          expect(downloadSkillHubSkillArchiveUrlMock).toHaveBeenCalledTimes(
            scenario === "edited" ? 0 : 1,
          );
        } else {
          expect(results).toMatchObject([{ ok: true, previousVersion: "0.9.0", version: "1.0.0" }]);
          expect(installPackageDirMock).toHaveBeenCalledWith(
            expect.objectContaining({ targetDir: skillDir }),
          );
          const lock = await readSkillHubSkillsLockfile(host);
          expect(lock.skills.weather).toMatchObject({ version: "1.0.0" });
        }
        expect(await read(getWorkspaceDir(), ".skillhub/lock.json")).toBe("stale Gateway copy");
      });
    },
  );

  it("uses host origin when checking an owner-qualified update", async () => {
    const host = await tempDirs.make("aurotrone-update-host-owner-");
    await writeTrackedSkill(host, "weather", {
      ownerHandle: "other-owner",
      installedVersion: "0.9.0",
    });
    await onHost(host, async () => {
      await expect(
        updateSkillsFromSkillHub({ workspaceDir: getWorkspaceDir(), slug: "@demo-owner/weather" }),
      ).rejects.toThrow(
        'Skill "weather" is tracked as @other-owner/weather, not @demo-owner/weather.',
      );
      expect(fetchSkillHubSkillInstallResolutionMock).not.toHaveBeenCalled();
    });
  });

  it("verifies the host-installed version despite an empty Gateway workspace", async () => {
    const host = await tempDirs.make("aurotrone-verify-host-");
    const skillDir = await writeTrackedSkill(host, "weather", {
      ownerHandle: "demo-owner",
      installedVersion: "0.9.0",
      registry: "https://installed.example.test/registry",
    });
    await onHost(host, async () => {
      await expect(verify()).resolves.toMatchObject({
        ok: true,
        ownerHandle: "demo-owner",
        version: "0.9.0",
        baseUrl: "https://installed.example.test/registry",
        resolution: { source: "installed", selector: "installed-version", skillDir },
      });
      await expect(verify("2.0.0")).resolves.toMatchObject({
        ok: true,
        version: "2.0.0",
        baseUrl: "https://installed.example.test/registry",
        resolution: { source: "installed", selector: "version", installedVersion: "0.9.0" },
      });
      await write(host, ".skillhub/lock.json", "damaged tracking");
      await expect(verify()).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining("Malformed workspace SkillHub lockfile"),
      });
    });
  });

  it("starts no skill update once interrupted", async () => {
    await writeTrackedSkill(getWorkspaceDir(), "weather", { installedVersion: "0.9.0" });
    const signal = AbortSignal.abort();
    expect(await updateTestSkill(getWorkspaceDir(), undefined, { signal })).toEqual([]);
    expect(fetchSkillHubSkillInstallResolutionMock).not.toHaveBeenCalled();
  });
}

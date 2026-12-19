import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDeferredCore } from "../../shared/deferred.js";
import { callGatewayHandler } from "./skills.test-helpers.js";

const loadConfigMock = vi.fn(() => ({}));
const listAgentIdsMock = vi.fn<(_cfg: unknown) => string[]>(() => ["main"]);
const resolveDefaultAgentIdMock = vi.fn(() => "main");
const resolveAgentWorkspaceDirMock = vi.fn<(_cfg: unknown, _agentId: string) => string>(
  () => "/tmp/workspace",
);
const skillStatusReportMock = vi.fn();
const skillStatusFilesMock = vi.fn();
const fetchExactSkillHubSkillSecurityVerdictsMock = vi.fn();
const resolveSkillHubBaseUrlMock = vi.fn(() => "https://skillhub.ai");
const installSkillFromSkillHubMock = vi.fn();
const installSkillMock = vi.fn();
const updateSkillsFromSkillHubMock = vi.fn();

vi.mock("../../config/config.js", () => ({
  getRuntimeConfig: () => loadConfigMock(),
  writeConfigFile: vi.fn(),
}));

vi.mock("../../agents/agent-scope.js", () => ({
  listAgentIds: (cfg: unknown) => listAgentIdsMock(cfg),
  resolveAgentConfig: vi.fn(() => undefined),
  resolveDefaultAgentId: () => resolveDefaultAgentIdMock(),
  resolveAgentWorkspaceDir: (cfg: unknown, agentId: string) =>
    resolveAgentWorkspaceDirMock(cfg, agentId),
  resolveSessionAgentId: vi.fn(() => undefined),
}));

vi.mock("../../skills/lifecycle/skillhub.js", () => ({
  installSkillFromSkillHub: (...args: unknown[]) => installSkillFromSkillHubMock(...args),
  updateSkillsFromSkillHub: (...args: unknown[]) => updateSkillsFromSkillHubMock(...args),
}));

vi.mock("../../skills/discovery/status.js", () => ({
  prepareWorkspaceSkillStatus: async (...args: unknown[]) => ({
    report: skillStatusReportMock(...args),
    files: skillStatusFilesMock(),
  }),
}));

vi.mock("../../skills/lifecycle/install.js", () => ({
  installSkill: (...args: unknown[]) => installSkillMock(...args),
}));

vi.mock("../../infra/skillhub-skills.js", () => ({
  SKILLHUB_SKILLS_SH_REF_PREFIX: "skills-sh:",
  fetchSkillHubSkillDetail: vi.fn(),
}));

vi.mock("../../infra/skillhub-client.js", () => ({
  resolveSkillHubBaseUrl: () => resolveSkillHubBaseUrlMock(),
}));

vi.mock("../../infra/skillhub-skill-security.js", () => ({
  fetchExactSkillHubSkillSecurityVerdicts: (...args: unknown[]) =>
    fetchExactSkillHubSkillSecurityVerdictsMock(...args),
}));

const { skillsHandlers } = await import("./skills.js");

type SkillsHandlerName = keyof typeof skillsHandlers;

async function callSkillsHandler(method: SkillsHandlerName, params: Record<string, unknown>) {
  return callGatewayHandler(skillsHandlers, method, params);
}

function linkedSkill(registry: string, ownerHandle?: string, slug = "weather") {
  return {
    skillhub: {
      status: "linked",
      valid: true,
      registry,
      slug,
      ownerHandle,
      installedVersion: "1.2.3",
    },
  };
}

describe("skills gateway handlers (skillhub)", () => {
  beforeEach(() => {
    loadConfigMock.mockReset().mockReturnValue({});
    listAgentIdsMock.mockReset().mockReturnValue(["main"]);
    resolveDefaultAgentIdMock.mockReset().mockReturnValue("main");
    resolveAgentWorkspaceDirMock.mockReset().mockReturnValue("/tmp/workspace");
    skillStatusReportMock.mockReset().mockReturnValue({ skills: [] });
    skillStatusFilesMock.mockReset().mockReturnValue([]);
    fetchExactSkillHubSkillSecurityVerdictsMock.mockReset();
    resolveSkillHubBaseUrlMock.mockReset().mockReturnValue("https://skillhub.ai");
    installSkillFromSkillHubMock.mockReset();
    installSkillMock.mockReset();
    updateSkillsFromSkillHubMock.mockReset();
  });

  it("keeps owner-qualified verdict targets distinct for shared slugs", async () => {
    resolveSkillHubBaseUrlMock.mockReturnValue("https://registry.example/base/");
    skillStatusReportMock.mockReturnValue({
      skills: [
        linkedSkill("https://registry.example/base", "alice"),
        linkedSkill("https://registry.example/base", "bob"),
      ],
    });
    fetchExactSkillHubSkillSecurityVerdictsMock.mockResolvedValue(
      ["alice", "bob"].map((publisherHandle) => ({
        ok: publisherHandle === "alice",
        decision: publisherHandle === "alice" ? "pass" : "fail",
        reasons: publisherHandle === "alice" ? [] : ["security.suspicious"],
        slug: "weather",
        version: "1.2.3",
        publisherHandle,
        security: {
          status: publisherHandle === "alice" ? "clean" : "suspicious",
          passed: publisherHandle === "alice",
        },
      })),
    );

    const { ok, response, error } = await callSkillsHandler("skills.securityVerdicts", {});

    expect(error).toBeUndefined();
    expect(fetchExactSkillHubSkillSecurityVerdictsMock).toHaveBeenCalledTimes(1);
    expect(fetchExactSkillHubSkillSecurityVerdictsMock).toHaveBeenCalledWith({
      baseUrl: "https://registry.example/base",
      items: [
        { slug: "weather", ownerHandle: "alice", version: "1.2.3" },
        { slug: "weather", ownerHandle: "bob", version: "1.2.3" },
      ],
      skipAuth: true,
    });
    expect(ok).toBe(true);
    expect(response).toEqual({
      schema: "aurotrone.skills.security-verdicts.v1",
      items: ["alice", "bob"].map((owner) =>
        expect.objectContaining({
          requestedSlug: "weather",
          requestedOwnerHandle: owner,
          requestedVersion: "1.2.3",
          publisherHandle: owner,
        }),
      ),
    });
  });

  it("does not passively fetch verdicts from a non-configured registry", async () => {
    skillStatusReportMock.mockReturnValue({
      skills: [linkedSkill("http://127.0.0.1:3999", undefined, "agentreceipt")],
    });
    expect(await callSkillsHandler("skills.securityVerdicts", {})).toEqual({
      ok: true,
      error: undefined,
      response: { schema: "aurotrone.skills.security-verdicts.v1", items: [] },
    });
    expect(fetchExactSkillHubSkillSecurityVerdictsMock).not.toHaveBeenCalled();
  });

  it("installs a SkillHub skill through skills.install", async () => {
    listAgentIdsMock.mockReturnValue(["main", "research"]);
    resolveAgentWorkspaceDirMock.mockImplementation((_cfg, agentId) =>
      agentId === "research" ? "/tmp/research-workspace" : "/tmp/workspace",
    );
    installSkillFromSkillHubMock.mockResolvedValue({
      ok: true,
      slug: "calendar",
      version: "1.2.3",
      targetDir: "/tmp/research-workspace/skills/calendar",
      warning: "Review SkillHub security details before installing.",
    });

    const { ok, response, error } = await callSkillsHandler("skills.install", {
      agentId: "research",
      source: "skillhub",
      slug: "@selected/calendar",
      version: "1.2.3",
    });

    expect(installSkillFromSkillHubMock).toHaveBeenCalledWith({
      workspaceDir: "/tmp/research-workspace",
      slug: "@selected/calendar",
      version: "1.2.3",
      force: false,
      logger: expect.objectContaining({ warn: expect.any(Function) }),
      config: {},
    });
    expect(ok).toBe(true);
    expect(error).toBeUndefined();
    expect(response).toMatchObject({
      ok: true,
      message: "Installed calendar@1.2.3",
      slug: "calendar",
      version: "1.2.3",
      warning: "Review SkillHub security details before installing.",
    });
  });

  it("deduplicates concurrent exact SkillHub installs across reconnects", async () => {
    const install = createDeferredCore<unknown>();
    installSkillFromSkillHubMock.mockReturnValue(install.promise);

    const params = {
      source: "skillhub",
      slug: "calendar",
      version: "1.2.3",
    } as const;
    const first = callSkillsHandler("skills.install", params);
    const reconnectRetry = callSkillsHandler("skills.install", params);

    await vi.waitFor(() => expect(installSkillFromSkillHubMock).toHaveBeenCalledTimes(1));
    install.resolve({
      ok: true,
      slug: "calendar",
      version: "1.2.3",
      targetDir: "/tmp/workspace/skills/calendar",
    });

    expect(await Promise.all([first, reconnectRetry])).toMatchObject([{ ok: true }, { ok: true }]);
  });

  it("accepts deprecated unsafe override without forwarding it to skill installs", async () => {
    installSkillMock.mockResolvedValue({ ok: true, message: "Installed" });

    const result = await callSkillsHandler("skills.install", {
      name: "calendar",
      installId: "deps",
      dangerouslyForceUnsafeInstall: true,
      timeoutMs: 120_000,
    });

    expect(installSkillMock).toHaveBeenCalledWith({
      workspaceDir: "/tmp/workspace",
      agentId: "main",
      skillName: "calendar",
      installId: "deps",
      timeoutMs: 120_000,
      config: {},
    });
    expect(result).toMatchObject({
      ok: true,
      error: undefined,
      response: { ok: true, message: "Installed" },
    });
  });

  it("forwards SkillHub skill update force overrides", async () => {
    updateSkillsFromSkillHubMock.mockResolvedValue([{ ok: true }]);

    const result = await callSkillsHandler("skills.update", {
      source: "skillhub",
      slug: "calendar",
      force: true,
    });

    expect(updateSkillsFromSkillHubMock).toHaveBeenCalledWith({
      workspaceDir: "/tmp/workspace",
      slug: "calendar",
      force: true,
      logger: expect.objectContaining({ warn: expect.any(Function) }),
      config: {},
    });
    expect(result).toMatchObject({ ok: true, error: undefined });
  });

  it.each(["install", "update"] as const)(
    "returns SkillHub %s trust warnings in Gateway error details",
    async (operation) => {
      const installing = operation === "install";
      const warning = installing
        ? "BLOCKED - SkillHub flagged this release as malicious"
        : "Latest skill version is marked malicious; Aurotrone will not download it.";
      const blocked = {
        ok: false,
        error: `SkillHub blocked this release; ${operation} was not started.`,
        code: "skillhub_download_blocked",
        ...(installing ? { version: "1.2.3" } : {}),
        warning,
      };
      (installing ? installSkillFromSkillHubMock : updateSkillsFromSkillHubMock).mockResolvedValue(
        installing ? blocked : [blocked],
      );
      expect(
        await callSkillsHandler(`skills.${operation}`, { source: "skillhub", slug: "calendar" }),
      ).toEqual({
        ok: false,
        response: installing
          ? blocked
          : {
              ok: false,
              skillKey: "calendar",
              config: { source: "skillhub", results: [blocked] },
            },
        error: {
          code: "UNAVAILABLE",
          message: blocked.error,
          details: installing
            ? { skillhubTrustCode: "skillhub_download_blocked", version: "1.2.3", warning }
            : { results: [blocked], warnings: [warning] },
        },
      });
    },
  );

  it("rejects SkillHub skills.update requests without slug or all", async () => {
    expect(await callSkillsHandler("skills.update", { source: "skillhub" })).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('requires "slug" or "all"') },
    });
    expect(updateSkillsFromSkillHubMock).not.toHaveBeenCalled();
  });
});

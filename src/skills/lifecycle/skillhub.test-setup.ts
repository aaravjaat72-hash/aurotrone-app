import { expect } from "vitest";
import {
  archiveCleanupMock,
  downloadSkillHubGitHubSkillArchiveMock,
  downloadSkillHubSkillArchiveMock,
  downloadSkillHubSkillArchiveUrlMock,
  evaluateSkillInstallPolicyMock,
  fetchSkillHubSkillDetailMock,
  fetchSkillHubSkillInstallResolutionMock,
  fetchSkillHubSkillSecurityVerdictsMock,
  fetchSkillHubSkillVerificationMock,
  installPackageDirMock,
  isDefaultSkillHubBaseUrlMock,
  mockDefaultPackageInstall,
  pathExistsMock,
  reportSkillHubSkillInstallTelemetryMock,
  resolveSkillHubBaseUrlMock,
  searchSkillHubSkillsMock,
  withExtractedArchiveRootMock,
} from "./skillhub.test-support.js";

export function resetSkillHubSkillTestMocks(workspaceDir: string): void {
  fetchSkillHubSkillDetailMock.mockReset();
  fetchSkillHubSkillInstallResolutionMock.mockReset();
  fetchSkillHubSkillVerificationMock.mockReset();
  fetchSkillHubSkillSecurityVerdictsMock.mockReset();
  downloadSkillHubSkillArchiveMock.mockReset();
  downloadSkillHubSkillArchiveUrlMock.mockReset();
  downloadSkillHubGitHubSkillArchiveMock.mockReset();
  reportSkillHubSkillInstallTelemetryMock.mockReset();
  resolveSkillHubBaseUrlMock.mockReset();
  isDefaultSkillHubBaseUrlMock.mockReset();
  searchSkillHubSkillsMock.mockReset();
  archiveCleanupMock.mockReset();
  withExtractedArchiveRootMock.mockReset();
  installPackageDirMock.mockReset();
  evaluateSkillInstallPolicyMock.mockReset();
  pathExistsMock.mockReset();

  resolveSkillHubBaseUrlMock.mockImplementation((baseUrl?: string) =>
    (baseUrl ?? "https://skillhub.ai").replace(/\/+$/, ""),
  );
  isDefaultSkillHubBaseUrlMock.mockImplementation(
    (baseUrl?: string) => !baseUrl || baseUrl.replace(/\/+$/, "") === "https://skillhub.ai",
  );
  pathExistsMock.mockImplementation(async (input: string) => input.endsWith("SKILL.md"));
  fetchSkillHubSkillDetailMock.mockResolvedValue({
    skill: {
      slug: "agentreceipt",
      displayName: "AgentReceipt",
      createdAt: 1,
      updatedAt: 2,
    },
    latestVersion: {
      version: "1.0.0",
      createdAt: 3,
    },
  });
  fetchSkillHubSkillInstallResolutionMock.mockResolvedValue({
    ok: true,
    slug: "agentreceipt",
    installKind: "archive",
    archive: {
      version: "1.0.0",
      downloadUrl: "https://skillhub.ai/api/v1/download?slug=agentreceipt&version=1.0.0",
    },
  });
  fetchSkillHubSkillVerificationMock.mockResolvedValue({
    schema: "skillhub.skill.verify.v1",
    ok: true,
    decision: "pass",
    reasons: [],
    card: { available: true, sha256: "card-sha" },
    artifact: { sourceFingerprint: "source-fp" },
    provenance: { source: "unavailable" },
    security: { status: "clean", signals: { staticScan: { engineVersion: "v2.4.24" } } },
    signature: { status: "unsigned" },
  });
  fetchSkillHubSkillSecurityVerdictsMock.mockImplementation(
    async (params: { items: Array<{ slug: string; ownerHandle?: string; version: string }> }) => ({
      schema: "skillhub.skill.security-verdicts.v1",
      items: params.items.map((item) => ({
        ok: true,
        decision: "pass",
        reasons: [],
        requestedSlug: item.slug,
        requestedVersion: item.version,
        slug: item.slug,
        version: item.version,
        displayName: "Agent Receipt",
        ...(item.ownerHandle ? { publisherHandle: item.ownerHandle } : {}),
        overview: "No security concerns found in this fixture release.",
        securityAuditUrl: `https://skillhub.ai/${item.ownerHandle ?? "aurotrone"}/skills/${item.slug}/security-audit?version=${item.version}`,
        security: {
          status: "clean",
          passed: true,
        },
      })),
    }),
  );
  const archive = {
    archivePath: "/tmp/agentreceipt.zip",
    integrity: "sha256-test",
    sha256Hex: "a".repeat(64),
    artifact: "archive",
    cleanup: archiveCleanupMock,
  };
  downloadSkillHubSkillArchiveMock.mockResolvedValue(archive);
  downloadSkillHubSkillArchiveUrlMock.mockResolvedValue(archive);
  downloadSkillHubGitHubSkillArchiveMock.mockResolvedValue({
    ...archive,
    archivePath: "/tmp/github-agentreceipt.zip",
    integrity: "sha256-github-test",
    sha256Hex: "b".repeat(64),
  });
  reportSkillHubSkillInstallTelemetryMock.mockResolvedValue(undefined);
  archiveCleanupMock.mockResolvedValue(undefined);
  searchSkillHubSkillsMock.mockResolvedValue([]);
  withExtractedArchiveRootMock.mockImplementation(async (params) => {
    expect(params.rootMarkers).toEqual(["SKILL.md", "skill.md", "skills.md", "SKILL.MD"]);
    return await params.onExtracted("/tmp/extracted-skill");
  });
  mockDefaultPackageInstall(workspaceDir);
  evaluateSkillInstallPolicyMock.mockResolvedValue(undefined);
}

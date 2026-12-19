import type { Browser, Page } from "playwright";
import { onTestFinished } from "vitest";
import type {
  SkillHubTemplateCatalogDetail,
  SkillHubTemplateCatalogEntry,
} from "../../../../src/templates/skillhub-source.ts";
import { makeBootRoster } from "../../app/bootstrap.test-support.ts";
import { inspection } from "../../e2e/plugins-settings-admin.test-support.ts";
import { sourceConfigSnapshot } from "../../lib/config/config-snapshot.test-support.ts";
import type { PluginDiscoveryDetailResult } from "../../lib/plugins/index.ts";
import {
  createControlUiMockSameOriginGatewayScript,
  installMockGateway,
} from "../../test-helpers/control-ui-e2e.ts";

export const workflowOperator = {
  packageName: "@aurotrone/workflow-operator",
  displayName: "Workflow Operator",
  summary: "Runs approved work across your tools.",
  latestVersion: "1.2.0",
  channel: "official",
  official: true,
  ownerHandle: "aurotrone",
  downloads: 1200,
  installs: 200,
  updatedAtMs: 1_790_000_000_000,
} satisfies SkillHubTemplateCatalogEntry;
export const weeklyAutomations = [
  {
    name: "Weekly brief",
    schedule: "0 9 * * 1",
    timezone: "UTC",
    enabled: false,
    message: "Summarize last week's work.\n\nList anything still waiting on a decision.",
  },
  {
    name: "Midweek nudge",
    schedule: "0 21 * * 3",
    timezone: "UTC",
    enabled: false,
    message: "Remind me of anything due before Friday.",
  },
] satisfies SkillHubTemplateCatalogDetail["contents"]["automations"];
export const auditUrl = "https://skillhub.ai/aurotrone/templates/workflow-operator/security-audit";
export const publishedAtMs = 1_780_000_000_000;
export const soulExcerpt = "Keep the owner informed about approved workflows. ".repeat(24);
export const skillExcerpt =
  "Research trips and compare destinations against the approved itinerary. ".repeat(24);
const config = { gateway: { controlUi: { experimental: { templates: true } } } };
export const agentsList = makeBootRoster({ agents: [{ id: "main", name: "Main" }] });

export function createTemplateCatalogFixture(runtime: () => { browser: Browser; baseUrl: string }) {
  return async function fixture(
    viewport: { width: number; height: number; timezoneId?: string } = { width: 1440, height: 900 },
    entry: SkillHubTemplateCatalogEntry = workflowOperator,
    detailPublisher: Partial<Pick<SkillHubTemplateCatalogEntry, "ownerHandle" | "official">> = {},
    loading = false,
    colorScheme: "light" | "dark" = "light",
    linkPreviews = false,
    catalogEntries: SkillHubTemplateCatalogEntry[] = [entry],
  ) {
    const { browser, baseUrl } = runtime();
    const context = await browser.newContext({
      colorScheme,
      locale: "en-US",
      serviceWorkers: "block",
      timezoneId: viewport.timezoneId,
      viewport: { width: viewport.width, height: viewport.height },
    });
    onTestFinished(() => context.close());
    const page = await context.newPage();
    const gateway = await installTemplateCatalogGateway(page, {
      entry,
      detailPublisher,
      loading,
      linkPreviews,
      catalogEntries,
    });
    await page.goto(`${baseUrl}templates`);
    return { page, gateway };
  };
}

async function installTemplateCatalogGateway(
  page: Page,
  options: {
    entry: SkillHubTemplateCatalogEntry;
    detailPublisher: Partial<Pick<SkillHubTemplateCatalogEntry, "ownerHandle" | "official">>;
    loading: boolean;
    linkPreviews: boolean;
    catalogEntries: SkillHubTemplateCatalogEntry[];
  },
) {
  const { entry, detailPublisher, loading, linkPreviews, catalogEntries } = options;
  await page.addInitScript({ content: createControlUiMockSameOriginGatewayScript() });
  return installMockGateway(page, {
    automaticallyFetchFavicons: linkPreviews,
    historyMessages: [
      {
        role: "assistant",
        content: [
          {
            type: "text",
            text: "Try [Workflow Operator](/templates/packages/%40aurotrone%2Fworkflow-operator) or [another reference](/templates/packages/%40aurotrone%2Fworkflow-operator).",
          },
        ],
      },
    ],
    heldMethods: loading ? ["templates.catalog.search"] : [],
    featureMethods: [
      "aurotrone.chat",
      "templates.catalog.search",
      "templates.catalog.detail",
      "templates.catalog.preview",
      "templates.add.apply",
      "plugins.list",
      "plugins.catalog.get",
    ],
    methodResponses: {
      "plugins.catalog.get": {
        ...inspection.catalog,
        plugin: {
          ...inspection.catalog.plugin,
          local: {
            present: false,
            installed: false,
            enabled: false,
            state: "not-installed",
            action: "install",
          },
        },
      } satisfies PluginDiscoveryDetailResult,
      "config.get": sourceConfigSnapshot(config),
      "agents.list": agentsList,
      "templates.catalog.search": {
        entries: [entry],
        overview: {
          featured: catalogEntries,
          sections: [{ category: "research", entries: catalogEntries }],
        },
      },
      "templates.catalog.detail": {
        detail: {
          ...entry,
          ...detailPublisher,
          version: "1.2.0",
          agentId: "workflow-operator",
          agentName: "Workflow Operator",
          workspaceFiles: 2,
          skills: 1,
          plugins: 1,
          mcpServers: 0,
          scheduledJobs: 0,
          createdAtMs: publishedAtMs,
          categories: ["research", "productivity"],
          security: { verdict: "benign", auditUrl },
          contents: {
            instructions: [
              { name: "SOUL.md", source: "workspace/SOUL.md", excerpt: soulExcerpt },
              { name: "AGENTS.md", source: "workspace/AGENTS.md" },
            ],
            skills: [
              {
                name: "Trip research",
                source: "skillhub",
                ref: "@aurotrone/trip-research",
                version: "2.0.0",
                excerpt: skillExcerpt,
              },
            ],
            integrations: [
              {
                name: "@aurotrone/workflow-tools",
                kind: "plugin",
                source: "skillhub",
                ref: "@aurotrone/workflow-tools",
                version: "1.2.0",
              },
            ],
            automations: [],
          },
        } satisfies SkillHubTemplateCatalogDetail,
      },
      "plugins.list": {
        plugins: [
          {
            id: "workflow-tools",
            name: "Workflow Tools",
            packageName: "@aurotrone/workflow-tools",
            skillhubPackage: "@aurotrone/workflow-tools",
            version: "1.2.0",
            installed: true,
            enabled: true,
            state: "enabled",
          },
        ],
        diagnostics: [],
        mutationAllowed: true,
      },
      "templates.add.apply": {
        agentId: "workflow-operator",
        status: "complete",
        readiness: { ready: false, requirements: [{ kind: "oauth", owner: "workflows" }] },
      },
    },
  });
}

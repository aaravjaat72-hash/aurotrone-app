import type { TemplatesCatalogDetailResult } from "../../packages/gateway-protocol/src/schema/templates.js";

export type SkillHubTemplateCatalogEntry = {
  packageName: string;
  displayName: string;
  summary?: string;
  iconUrl?: string;
  latestVersion?: string;
  channel: "official" | "community";
  official: boolean;
  ownerHandle: string;
  downloads: number;
  installs: number;
  featuredAt?: number;
  updatedAtMs: number;
};
export type SkillHubTemplateCatalogOverview = {
  featured: SkillHubTemplateCatalogEntry[];
  sections: Array<{
    category: string;
    entries: SkillHubTemplateCatalogEntry[];
    additionalEntries?: SkillHubTemplateCatalogEntry[];
  }>;
};
export type SkillHubTemplateCatalogDetail = SkillHubTemplateCatalogEntry & {
  version: string;
  agentId: string;
  agentName?: string;
  agentDescription?: string;
  workspaceFiles: number;
  skills: number;
  plugins: number;
  mcpServers: number;
  scheduledJobs: number;
  contents: NonNullable<TemplatesCatalogDetailResult["detail"]["contents"]>;
  createdAtMs?: number;
  categories?: string[];
  security?: NonNullable<TemplatesCatalogDetailResult["detail"]["security"]>;
};

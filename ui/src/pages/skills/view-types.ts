import type { SkillsCategoriesResult } from "@aurotrone/gateway-protocol";
import type { JSX } from "@solidjs/web";
import type { SkillLibraryEntry } from "../../../../packages/gateway-protocol/src/index.ts";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import type { ConfigSnapshot, SkillStatusEntry, SkillStatusReport } from "../../api/types.ts";
import type { ApplicationContext, ApplicationGatewaySnapshot } from "../../app/context.ts";
import type { SkillCategoryDirectory } from "../../lib/skills/skillhub-search.ts";
import type {
  SkillHubSkillDetail,
  SkillHubSkillSecurityVerdict,
  loadSkillHubDetail,
  SkillsState,
} from "../../lib/skills/index.ts";

export type SkillsRouteData = {
  gateway: ApplicationContext["gateway"];
  gatewaySnapshot: ApplicationGatewaySnapshot;
  agents: ApplicationContext["agents"];
  requestedAgentId: string | null;
  selectedAgentId: string | null;
  selectionIntentRevision: number;
  reportRead?: Promise<SkillStatusReport | undefined>;
  error: string | null;
};

export type SkillsPageProps = { routeData?: SkillsRouteData; surface?: "discovery" | "settings" };

export type SkillHubDetailReceipt = {
  client: GatewayBrowserClient | null;
  epoch: number;
  agentId: string | null;
  agentRevision: number;
  ref: string;
  completion: ReturnType<typeof loadSkillHubDetail>;
};

export type SkillsStatusFilter = "all" | "ready" | "needs-setup" | "disabled" | "missing-files";

export type SkillsPresentation = {
  skillsFilter: string;
  skillsStatusFilter: SkillsStatusFilter;
  skillsDetailKey: string | null;
  skillhubSearchQuery: string;
  skillhubCategory: SkillsCategoriesResult["categories"][number] | null;
};

export type SkillsProps = {
  state: SkillsState & SkillsPresentation;
  mutationSkills: SkillStatusEntry[];
  saving: boolean;
  toggleSavingSkillKey?: string;
  toggleDisabled?: boolean;
  readSkillHubDetail: () => SkillHubSkillDetail | null;
  readSkillHubVerdicts: () => Record<string, SkillHubSkillSecurityVerdict>;
  readSkillHubSearch: () => boolean;
  readCategories: () => SkillCategoryDirectory | null;
  onRetryCategories: () => void;
  onCategoryChange: (category: SkillsPresentation["skillhubCategory"]) => void;
  nextPage: { cursor: string; initial: boolean } | null;
  onLoadMore: () => void;
  skillhubSearchEpoch: number;
  surface?: "discovery" | "settings";
  libraryEntries?: SkillLibraryEntry[];
  onLibraryOpen?: (skillId: string) => void;
  library?: JSX.Element;
  pageMenu?: () => JSX.Element;
  showInventory?: boolean;
  workspaceInventoryVisible: boolean;
  workspaceInventoryVisibilityPending?: boolean;
  canUpdate: boolean;
  canInstall: boolean;
  loading: boolean;
  error: string | null;
  onFilterChange: (next: string) => void;
  onStatusFilterChange: (next: SkillsStatusFilter) => void;
  onRefresh: () => void;
  onToggle: (skillKey: string, enabled: boolean) => void;
  onEdit: (skillKey: string, value: string) => void;
  onSaveKey: (
    skillKey: string,
    replaceable: (snapshot: ConfigSnapshot | null, skillKey: string) => boolean | undefined,
  ) => void;
  apiKeyConfig: {
    snapshot: () => ConfigSnapshot | null;
    error: () => string | null;
    retry: () => void;
  };
  onInstall: (skillKey: string, name: string, installId: string) => void;
  listHref: string;
  installedHref: (skillKey: string) => string;
  auroHubHref: (ref: string) => string;
  onDetailOpen: (skillKey: string) => void;
  onDetailClose: () => void;
  onSkillCardRetry: (skillKey: string) => void;
  onSkillHubQueryChange: (query: string) => void;
  onSkillHubQuerySubmit?: () => void;
  onSkillHubDetailOpen: (ref: string) => void;
  onSkillHubInstall: (ref: string, version?: string) => void;
};

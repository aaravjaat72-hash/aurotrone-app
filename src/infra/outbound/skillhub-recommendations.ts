import { truncateUtf16Safe } from "@aurotrone/normalization-core/utf16-slice";
import { z } from "zod";
import type { AurotroneConfig } from "../../config/types.aurotrone.js";
import { joinSkillHubPluginCatalog } from "../../plugins/catalog-discovery.js";
import {
  registerSkillHubCatalogIconUrls,
  resolveSkillHubCatalogIconUrl,
} from "../../plugins/catalog-icon-registry.js";
import { listManagedPlugins } from "../../plugins/management-service.js";
import {
  SKILLHUB_RECOMMENDATION_LIMIT,
  type SkillHubRecommendation,
} from "../../shared/skillhub-recommendations.js";
import { escapeRegExp } from "../../shared/regexp.js";
import { prepareWorkspaceSkillStatus } from "../../skills/discovery/status.js";
import {
  SkillHubRequestError,
  resolveSkillHubBaseUrl,
  resolveSkillHubImageUrl,
} from "../skillhub-client.js";
import {
  fetchSkillHubPluginCatalog,
  fetchSkillHubPluginDetail,
  type SkillHubPluginCatalogEntry,
} from "../skillhub-plugin-catalog.js";
import { searchSkillHubSkills } from "../skillhub-skills.js";

const requestSchema = z.union(
  [
    z
      .object({
        query: z.string().trim().min(1).max(160),
        kind: z.enum(["app", "plugin", "skill"]).optional(),
      })
      .strict(),
    z.object({ plugin: z.string().trim().min(1).max(214) }).strict(),
  ],
  {
    error:
      "SkillHub cards take either query (with optional kind) to search, or plugin alone to name one exact plugin package.",
  },
);

const APP_TITLE_SEARCH_LIMIT = 20;

function pluginCards(
  remote: readonly SkillHubPluginCatalogEntry[],
  local: Awaited<ReturnType<typeof listManagedPlugins>>,
): SkillHubRecommendation[] {
  registerSkillHubCatalogIconUrls(remote.map((entry) => entry.iconUrl));
  return joinSkillHubPluginCatalog({ remote, local }).map((entry) => ({
    type: "skillhub",
    kind: "plugin",
    id: entry.id,
    name: truncateUtf16Safe(entry.catalog.name, 120),
    description: entry.catalog.summary ? truncateUtf16Safe(entry.catalog.summary, 240) : undefined,
    iconUrl: entry.catalog.imageUrl
      ? resolveSkillHubCatalogIconUrl(entry.catalog.imageUrl)
      : undefined,
    installed: entry.local.installed,
    official: entry.catalog.official,
    pluginId: entry.local.pluginId,
  }));
}

function normalizedAppName(name: string): string {
  return name.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
}

export async function resolveSkillHubRecommendations(params: {
  request: unknown;
  config: AurotroneConfig;
  agentId?: string;
  workspaceDir?: string;
}): Promise<{ cards: SkillHubRecommendation[]; text: string; appReplyText?: string }> {
  const request = requestSchema.parse(params.request);
  const unavailable = {
    cards: [],
    text: "SkillHub recommendations are unavailable. Aurotrone couldn’t verify any matches or their installation status. Try again.",
  };
  let cards: SkillHubRecommendation[] = [];
  let appReplyText: string | undefined;
  if ("plugin" in request) {
    const found = await Promise.all([
      fetchSkillHubPluginDetail({ packageName: request.plugin }),
      listManagedPlugins({ config: params.config }),
    ]).catch((error: unknown) =>
      error instanceof SkillHubRequestError && error.status === 404
        ? ("missing" as const)
        : undefined,
    );
    if (!found) {
      return unavailable;
    }
    if (found !== "missing") {
      cards = pluginCards([found[0]], found[1]);
    }
  } else if (request.kind !== "skill") {
    const query = request.query.replace(/^install\s+/iu, "");
    const found = await Promise.all([
      fetchSkillHubPluginCatalog({
        query,
        intent: "official",
        limit: request.kind === "app" ? APP_TITLE_SEARCH_LIMIT : SKILLHUB_RECOMMENDATION_LIMIT,
      }),
      listManagedPlugins({ config: params.config }),
    ]).catch(() => undefined);
    if (!found) {
      return unavailable;
    }
    const [catalog, local] = found;
    const appName =
      request.kind === "app" ? (catalog.connections?.[0]?.app.name ?? query) : undefined;
    const title =
      appName &&
      new RegExp(
        `(?:^|[^\\p{L}\\p{M}\\p{N}])${escapeRegExp(normalizedAppName(appName))}(?=$|[^\\p{L}\\p{M}\\p{N}])`,
        "u",
      );
    cards = pluginCards(
      catalog.items
        .filter(
          (item) =>
            item.isOfficial &&
            (!title ||
              (item.displayName !== item.packageName &&
                title.test(normalizedAppName(item.displayName)))),
        )
        .slice(0, SKILLHUB_RECOMMENDATION_LIMIT),
      local,
    );
    if (appName && !cards.length) {
      const searched =
        catalog.items.length >= APP_TITLE_SEARCH_LIMIT
          ? ` in the first ${APP_TITLE_SEARCH_LIMIT} results`
          : "";
      appReplyText = `No official plugin with “${appName}” in its title was returned${searched}. Search by capability instead, or name the exact plugin package.`;
    }
  }
  if (
    !("plugin" in request) &&
    (request.kind === undefined || request.kind === "skill") &&
    cards.length === 0
  ) {
    const remote = await searchSkillHubSkills({ query: request.query, limit: 20 }).catch(
      () => undefined,
    );
    if (!remote) {
      return unavailable;
    }
    const official = remote
      .filter((entry) => entry.official === true && !entry.installOnly)
      .slice(0, SKILLHUB_RECOMMENDATION_LIMIT);
    if (official.length > 0 && !params.workspaceDir) {
      throw new Error("SkillHub skill recommendations require the current agent workspace.");
    }
    const local =
      params.workspaceDir && official.length > 0
        ? (
            await prepareWorkspaceSkillStatus(params.workspaceDir, {
              config: params.config,
              agentId: params.agentId,
            })
          ).report.skills
        : [];
    cards = official.map((entry) => ({
      type: "skillhub",
      kind: "skill",
      registry: resolveSkillHubBaseUrl(),
      id: entry.installRef,
      skillRef: entry.installRef,
      name: truncateUtf16Safe(entry.displayName, 120),
      description: entry.summary ? truncateUtf16Safe(entry.summary, 240) : undefined,
      iconUrl: resolveSkillHubImageUrl(entry.icon),
      installed: local.some((skill) => {
        const link = skill.skillhub;
        return (
          link?.valid === true &&
          !link.requestedReference &&
          link.registry === resolveSkillHubBaseUrl() &&
          `@${link.ownerHandle}/${link.slug}` === entry.installRef
        );
      }),
      official: true,
    }));
    registerSkillHubCatalogIconUrls(cards.map((card) => card.iconUrl));
  }
  return {
    cards,
    ...(appReplyText ? { appReplyText } : {}),
    text:
      cards.length > 0 || appReplyText
        ? [
            appReplyText,
            ...cards.map(
              (card) => `${card.name}: ${card.installed ? "Installed" : "Available to install"}.`,
            ),
          ]
            .filter(Boolean)
            .join("\n")
        : "plugin" in request
          ? `No SkillHub plugin named “${request.plugin}” was found, so no card is shown. Check the exact package name, or search by capability instead.`
          : `No official SkillHub ${request.kind ?? "plugin or skill"} match was returned for “${request.query}”. Try a more specific capability name.`,
  };
}

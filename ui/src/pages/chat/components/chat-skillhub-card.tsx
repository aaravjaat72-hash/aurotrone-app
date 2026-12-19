import { lazy, Show } from "solid-js";
import type { SkillHubRecommendation } from "../../../../../src/shared/skillhub-recommendations.js";
import { pathForSkillHubSkill, pathForPluginCatalogEntry } from "../../../app-route-paths.ts";
import { Icon } from "../../../components/solid/icon.tsx";
import { useApplication } from "../../../lib/reactive/context.ts";
import { t } from "../../../lib/reactive/i18n.ts";
import { ChatSkillHubCardRow } from "./chat-skillhub-card-row.tsx";
import { ChatLazyBoundary } from "./chat-lazy-boundary.tsx";
import "../../../styles/chat/skillhub-card.css";

export type ChatSkillHubCardProps = {
  recommendation?: SkillHubRecommendation;
  agentId?: string;
  sessionKey?: string;
};

const CardBody = lazy(() => import("./chat-skillhub-card-body.tsx"), {
  export: "ChatSkillHubCardBody",
});

export function ChatSkillHubCard(props: ChatSkillHubCardProps) {
  const context = useApplication();
  function openListing(install = false) {
    const card = props.recommendation;
    if (!card) {
      return;
    }
    if (card.kind === "plugin") {
      context.navigate("plugins", {
        pathname: pathForPluginCatalogEntry(card.id, context.basePath),
        search: install ? "?action=install" : "",
      });
    } else {
      const search = props.agentId ? `?${new URLSearchParams({ agent: props.agentId })}` : "";
      context.navigate("skills", {
        pathname: pathForSkillHubSkill(card.id, context.basePath),
        search,
      });
    }
  }
  return (
    <aurotrone-chat-skillhub-card class="chat-skillhub-install">
      <ChatLazyBoundary
        fallback={
          <Show when={props.recommendation}>
            {(card) => (
              <ChatSkillHubCardRow id={card().id} busy>
                <button
                  class="row chat-skillhub-card__listing"
                  type="button"
                  onClick={() => openListing()}
                >
                  <span class="chat-skillhub-card__icon muted skeleton" aria-hidden="true" />
                  <span class="stack chat-skillhub-card__identity">
                    <span class="card-title row chat-skillhub-card__name">
                      <span class="text-ellipsis" title={card().name}>
                        {card().name}
                      </span>
                      <Show when={card().official}>
                        <span
                          class="plugin-official-badge"
                          role="img"
                          aria-label={t("pluginsPage.official")}
                          title={t("pluginsPage.official")}
                        >
                          <Icon name="badgeCheck" />
                        </span>
                      </Show>
                    </span>
                    <span class="chat-skillhub-card__status muted" aria-live="polite">
                      <span class="row chat-skillhub-card__status-skeleton">
                        <span class="btn__spinner" aria-hidden="true" />
                        <span class="text-ellipsis">{t("common.loading")}</span>
                      </span>
                    </span>
                  </span>
                </button>
              </ChatSkillHubCardRow>
            )}
          </Show>
        }
      >
        <CardBody {...props} onOpenListing={openListing} />
      </ChatLazyBoundary>
    </aurotrone-chat-skillhub-card>
  );
}

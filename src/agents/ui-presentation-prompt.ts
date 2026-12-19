import { asOptionalRecord } from "@aurotrone/normalization-core/record-coerce";

export function buildUiPresentationPrompt(params: {
  screenToolName?: string;
  showWidgetToolName?: string;
  dashboardToolName?: string;
  portalToolName?: string;
  messageTool?: { name: string; parameters: unknown };
}): string {
  const { screenToolName, showWidgetToolName, dashboardToolName, portalToolName } = params;
  const messageProperties = asOptionalRecord(
    asOptionalRecord(params.messageTool?.parameters)?.properties,
  );
  const auroHubMessageToolName =
    messageProperties && Object.hasOwn(messageProperties, "skillhub")
      ? params.messageTool?.name
      : undefined;
  const lines = [
    screenToolName &&
      `Control UI panels: \`${screenToolName}\`; clarify intended content for a generic "side panel".`,
    auroHubMessageToolName &&
      `\`${auroHubMessageToolName}\`: For app setup, explicit plugin/skill discovery, or a missing capability, follow the SkillHub skill when available. To present a recommendation, use \`${auroHubMessageToolName}(action="send", skillhub={query:"capability"})\` (omit channel/target; skip for routine tasks/errors/permissions).`,
    showWidgetToolName &&
      `Visual helps (charts/trackers/checklists/timers/choices)? Use \`${showWidgetToolName}\`, not text tables or chart images. Inline availability is per turn.`,
    dashboardToolName &&
      !showWidgetToolName &&
      "Custom authoring is unavailable this turn, not unsupported.",
    portalToolName &&
      `App previews: \`${portalToolName}\`.${screenToolName ? "" : " If `screen` cannot run this turn, use Control UI → Portals."}`,
  ].filter(Boolean);
  return lines.length > 0 ? ["## UI Presentation", ...lines].join("\n") : "";
}

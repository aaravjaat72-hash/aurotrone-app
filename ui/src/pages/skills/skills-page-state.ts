import type { SkillsState } from "../../lib/skills/index.ts";

export function createSkillsData(): Omit<SkillsState, "client" | "connected" | "runtimeConfig"> {
  return {
    skillsAgentId: null,
    skillsAgentRevision: 0,
    skillsLoading: false,
    skillsReport: null,
    skillsError: null,
    skillOperation: null,
    skillEdits: {},
    skillMessages: {},
    skillhubSearchResults: null,
    skillhubDetail: null,
    skillhubDetailRef: null,
    skillhubDetailError: null,
    skillhubInstallMessage: null,
    skillhubVerdicts: {},
    skillhubVerdictsError: null,
    skillCardContents: {},
    skillCardContentKeys: {},
    skillCardReads: {},
    skillsRead: null,
    skillhubVerdictsRead: null,
    skillCardErrors: {},
    skillhubIconUrls: {},
  };
}

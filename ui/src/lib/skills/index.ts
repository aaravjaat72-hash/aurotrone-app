import type {
  SkillsDetailResult,
  SkillsSecurityVerdictsResult,
  SkillsSkillCardResult,
} from "@aurotrone/gateway-protocol";
import { readSkillHubTrustErrorDetails } from "../../../../packages/gateway-protocol/src/skillhub-trust-error-details.js";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import type {
  AgentsListResult,
  SkillSkillHubLink,
  SkillStatusEntry,
  SkillStatusReport,
} from "../../api/types.ts";
import { i18n } from "../../i18n/lib/translate.ts";
import { registerSkillsBrowserEnglish } from "../../i18n/locales/en-skills-browser.ts";
import {
  createConfigMutationRunner,
  type ConfigMutationOwner,
} from "../config/config-mutation-runner.ts";
import { formatUiError, formatUiExternalText } from "../format-error.ts";
import { registerEnglishCatalog } from "../reactive/i18n.ts";
import type { SkillHubSearchResult } from "./skillhub-search.ts";
import { loadSkillStatusReport } from "./status-report.ts";

registerEnglishCatalog(registerSkillsBrowserEnglish);

export type SkillHubSkillDetail = SkillsDetailResult;
export type SkillHubSkillSecurityVerdict = SkillsSecurityVerdictsResult["items"][number];

type SkillsReadResult<T> = { value: T; error: string | null };
type SkillsRead<T> = { completion: Promise<SkillsReadResult<T>> };
const readRetirements = new WeakMap<object, () => void>();

function createSkillsRead<T>(retiredValue: T) {
  const { promise, resolve } = Promise.withResolvers<SkillsReadResult<T>>();
  const read: SkillsRead<T> = { completion: promise };
  const finish = (result: SkillsReadResult<T>) => {
    readRetirements.delete(read);
    resolve(result);
  };
  readRetirements.set(read, () => finish({ value: retiredValue, error: null }));
  return { read, finish };
}

function retireSkillsRead(read: SkillsRead<unknown> | null | undefined) {
  if (read) {
    readRetirements.get(read)?.();
  }
}

export function retireSkillsReads(state: SkillsState) {
  retireSkillsRead(state.skillsRead);
  retireSkillsRead(state.skillhubVerdictsRead);
  Object.values(state.skillCardReads).forEach(retireSkillsRead);
  state.skillsRead = null;
  state.skillhubVerdictsRead = null;
  state.skillCardReads = {};
  activeSkillCardReads.get(state)?.clear();
  activeSkillCardReads.delete(state);
}

type SkillCardRead = SkillsRead<string | undefined> & { cacheKey: string };
type ActiveSkillCardRead = SkillCardRead & {
  client: GatewayBrowserClient;
  agentId: string | null;
  agentRevision: number;
};
const activeSkillCardReads = new WeakMap<SkillsState, Map<string, ActiveSkillCardRead>>();

const runSkillConfigMutation = createConfigMutationRunner(
  "Connection changed before the skill update started.",
);

export type SkillsState = {
  client: GatewayBrowserClient | null;
  connected: boolean;
  runtimeConfig: ConfigMutationOwner;
  skillsAgentId: string | null;
  skillsAgentRevision: number;
  skillsLoading: boolean;
  skillsReport: SkillStatusReport | null;
  skillsRead: SkillsRead<SkillStatusReport | null> | null;
  skillsError: string | null;
  skillOperation: SkillOperation;
  skillEdits: Record<string, string>;
  skillMessages: Record<string, SkillMessage>;
  skillhubSearchResults: SkillHubSearchResult[] | null;
  skillhubIconUrls: Record<string, string>;
  skillhubDetail: SkillHubSkillDetail | null;
  skillhubDetailRef: string | null;
  skillhubDetailError: string | null;
  skillhubInstallMessage: {
    ref: string;
    kind: "success" | "error";
    text: string;
  } | null;
  skillhubVerdicts: Record<string, SkillHubSkillSecurityVerdict>;
  skillhubVerdictsRead: SkillsRead<Record<string, SkillHubSkillSecurityVerdict>> | null;
  skillhubVerdictsError: string | null;
  skillCardContents: Record<string, string>;
  skillCardContentKeys: Record<string, string>;
  skillCardErrors: Record<string, string>;
  skillCardReads: Record<string, SkillCardRead>;
};

type SkillOperation =
  | { kind: "refresh" }
  | { kind: "skill"; skillKey: string }
  | { kind: "skillhub"; ref: string }
  | null;

type ActiveSkillOperation = Exclude<SkillOperation, null>;

function ownsSkillOperation(
  state: SkillsState,
  client: GatewayBrowserClient,
  operation: ActiveSkillOperation,
): boolean {
  return state.connected && state.client === client && state.skillOperation === operation;
}

function releaseSkillOperation(state: SkillsState, operation: ActiveSkillOperation) {
  if (state.skillOperation === operation) {
    state.skillOperation = null;
  }
}

type SkillMessage = {
  kind: "success" | "error";
  message: string;
};

function setSkillMessage(state: SkillsState, key: string, message: SkillMessage) {
  if (!key.trim()) {
    return;
  }
  state.skillMessages = { ...state.skillMessages, [key]: message };
}

function getSkillHubTrustDetailsFromError(err: unknown) {
  if (!err || typeof err !== "object" || !("details" in err)) {
    return undefined;
  }
  return readSkillHubTrustErrorDetails(err.details);
}

const formatSkillHubInstallMessage = (message: string, warning?: string): string =>
  warning ? `${message}\n\n${warning}` : message;

export function skillhubVerdictKey(target: {
  registry: string;
  slug: string;
  ownerHandle?: string;
  version: string;
}): string {
  return `${target.registry}\0${target.ownerHandle ?? ""}\0${target.slug}\0${target.version}`;
}

function isValidSkillHubLink(
  link: SkillSkillHubLink | undefined,
): link is Extract<SkillSkillHubLink, { status: "linked"; valid: true }> {
  return Boolean(link && link.status === "linked" && link.valid);
}

function skillCardCacheKey(skill: SkillStatusEntry): string | undefined {
  if (!skill.skillCard?.present) {
    return undefined;
  }
  const installedVersion = isValidSkillHubLink(skill.skillhub) ? skill.skillhub.installedVersion : "";
  return `${skill.skillCard.path}\0${skill.skillCard.sizeBytes}\0${installedVersion}`;
}

function currentSkillCardCacheKey(state: SkillsState, skillKey: string): string | undefined {
  const skill = state.skillsReport?.skills.find((entry) => entry.skillKey === skillKey);
  return skill ? skillCardCacheKey(skill) : undefined;
}

function stateSkillsAgentParams(state: Pick<SkillsState, "skillsAgentId">): { agentId?: string } {
  const agentId = state.skillsAgentId?.trim();
  return agentId ? { agentId } : {};
}

function captureSkillsAgentScope(
  state: Pick<SkillsState, "skillsAgentId" | "skillsAgentRevision">,
): () => boolean {
  const { skillsAgentId, skillsAgentRevision } = state;
  return () =>
    state.skillsAgentId === skillsAgentId && state.skillsAgentRevision === skillsAgentRevision;
}

export function setSkillsAgentId(
  state: SkillsState,
  agentId: string | null,
  beforeRetarget?: () => void,
) {
  const nextAgentId = agentId?.trim() || null;
  if (state.skillsAgentId === nextAgentId) {
    return;
  }
  beforeRetarget?.();
  retireSkillsReads(state);
  state.skillsAgentId = nextAgentId;
  state.skillsAgentRevision++;
  state.skillsLoading = false;
  state.skillsReport = null;
  state.skillsError = null;
  state.skillEdits = {};
  state.skillMessages = {};
  state.skillhubInstallMessage = null;
  state.skillhubVerdicts = {};
  state.skillhubVerdictsError = null;
  state.skillCardContents = {};
  state.skillCardContentKeys = {};
  state.skillCardErrors = {};
}

export function reconcileSkillsAgentId(
  state: SkillsState,
  agentsList: AgentsListResult | null | undefined,
  beforeRetarget?: () => void,
) {
  if (!agentsList) {
    return;
  }
  const selectedAgentId = agentsList.agents.some((agent) => agent.id === state.skillsAgentId)
    ? state.skillsAgentId
    : agentsList.agents.some((agent) => agent.id === agentsList.defaultId)
      ? agentsList.defaultId
      : null;
  setSkillsAgentId(state, selectedAgentId, beforeRetarget);
}

export async function loadSkills(
  state: SkillsState,
  options?: {
    clearMessages?: boolean;
    reportRead?: Promise<SkillStatusReport | undefined>;
    operation?: Exclude<SkillOperation, null>;
  },
) {
  const client = state.client;
  const agentId = state.skillsAgentId?.trim();
  if (
    !client ||
    !agentId ||
    !state.connected ||
    state.skillsLoading ||
    (state.skillOperation && state.skillOperation !== options?.operation)
  ) {
    return;
  }
  if (options?.clearMessages && Object.keys(state.skillMessages).length > 0) {
    state.skillMessages = {};
  }
  const isCurrentAgent = captureSkillsAgentScope(state);
  const ownsLoad = () =>
    state.client === client &&
    isCurrentAgent() &&
    state.skillsRead === read &&
    (!options?.operation || state.skillOperation === options.operation);
  const isCurrent = () => state.connected && ownsLoad();
  retireSkillsRead(state.skillsRead);
  const { read, finish } = createSkillsRead(state.skillsReport);
  state.skillsRead = read;
  state.skillsLoading = true;
  state.skillsError = null;
  try {
    const res = await (options?.reportRead ??
      loadSkillStatusReport(client, agentId, options?.operation?.kind === "refresh"));
    if (!isCurrent()) {
      return;
    }
    if (res && Array.isArray(res.skills)) {
      acceptSkillsReport(state, res);
    }
  } catch (err) {
    if (!isCurrent()) {
      return;
    }
    state.skillsError = formatUiError(err);
  } finally {
    if (ownsLoad()) {
      state.skillsLoading = false;
    }
    finish({
      value: isCurrent() ? state.skillsReport : null,
      error: isCurrent() ? state.skillsError : null,
    });
  }
}

function acceptSkillsReport(state: SkillsState, report: SkillStatusReport) {
  state.skillsReport = report;
  const result = state.skillhubInstallMessage;
  if (
    result?.kind === "success" &&
    !report.skills.some(
      ({ skillhub }) =>
        isValidSkillHubLink(skillhub) &&
        (skillhub.requestedReference === result.ref ||
          skillhub.slug === result.ref ||
          `@${skillhub.ownerHandle}/${skillhub.slug}` === result.ref),
    )
  ) {
    state.skillhubInstallMessage = null;
  }
  pruneSkillCardState(state, report);
  void loadSkillHubSecurityVerdicts(state, report);
}

export function createSkillsChangeReloader(state: SkillsState) {
  let queued = false;
  const reload = () => {
    if (!state.connected || state.skillsLoading || state.skillOperation) {
      queued = true;
      return;
    }
    queued = false;
    void loadSkills(state);
  };
  return {
    onEvent: (event: { event: string }) => {
      if (event.event === "skills.changed") {
        reload();
      }
    },
    onStateChange: () => {
      if (queued) {
        reload();
      }
    },
  };
}

export async function refreshSkills(state: SkillsState, loadAgents: () => Promise<void>) {
  const client = state.client;
  if (!client || !state.connected || state.skillsLoading || state.skillOperation) {
    return;
  }
  const operation = { kind: "refresh" } as const;
  state.skillOperation = operation;
  try {
    await loadAgents();
    if (!ownsSkillOperation(state, client, operation)) {
      return;
    }
    const isCurrentAgent = captureSkillsAgentScope(state);
    await loadSkills(state, { clearMessages: true, operation });
    if (ownsSkillOperation(state, client, operation) && !isCurrentAgent()) {
      await loadSkills(state, { operation });
    }
  } finally {
    releaseSkillOperation(state, operation);
  }
}

function pruneSkillCardState(state: SkillsState, report: SkillStatusReport) {
  const cacheKeys = new Map(
    report.skills
      .map((skill) => [skill.skillKey, skillCardCacheKey(skill)] as const)
      .filter((entry): entry is readonly [string, string] => entry[1] !== undefined),
  );
  state.skillCardContents = Object.fromEntries(
    Object.entries(state.skillCardContents).filter(
      ([key]) => state.skillCardContentKeys[key] === cacheKeys.get(key),
    ),
  );
  state.skillCardContentKeys = Object.fromEntries(
    Object.entries(state.skillCardContentKeys).filter(
      ([key, value]) => value === cacheKeys.get(key),
    ),
  );
  state.skillCardErrors = Object.fromEntries(
    Object.entries(state.skillCardErrors).filter(([key]) => cacheKeys.has(key)),
  );
  state.skillCardReads = Object.fromEntries(
    Object.entries(state.skillCardReads).filter(([key, read]) => {
      if (read.cacheKey === cacheKeys.get(key)) {
        return true;
      }
      retireSkillsRead(read);
      return false;
    }),
  );
}

export async function loadSkillCard(state: SkillsState, skillKey: string) {
  const client = state.client;
  if (
    !client ||
    !state.connected ||
    (state.skillCardContents[skillKey] !== undefined &&
      state.skillCardContentKeys[skillKey] === currentSkillCardCacheKey(state, skillKey))
  ) {
    return;
  }
  const cacheKey = currentSkillCardCacheKey(state, skillKey);
  if (!cacheKey) {
    return;
  }
  let active = activeSkillCardReads.get(state);
  if (!active) {
    active = new Map();
    activeSkillCardReads.set(state, active);
  }
  const previous = active.get(skillKey);
  if (
    previous?.client === client &&
    previous.agentId === state.skillsAgentId &&
    previous.agentRevision === state.skillsAgentRevision &&
    previous.cacheKey === cacheKey
  ) {
    await previous.completion;
    return;
  }
  retireSkillsRead(previous);
  const receipt = createSkillsRead(state.skillCardContents[skillKey]);
  const read = Object.assign(receipt.read, {
    client,
    agentId: state.skillsAgentId,
    agentRevision: state.skillsAgentRevision,
    cacheKey,
  });
  active.set(skillKey, read);
  state.skillCardReads = { ...state.skillCardReads, [skillKey]: read };
  const isCurrentAgent = captureSkillsAgentScope(state);
  const isCurrent = () =>
    state.connected &&
    state.client === client &&
    isCurrentAgent() &&
    active.get(skillKey) === read &&
    currentSkillCardCacheKey(state, skillKey) === cacheKey;
  const requestParams = { ...stateSkillsAgentParams(state), skillKey };
  const { [skillKey]: _previousError, ...nextErrors } = state.skillCardErrors;
  state.skillCardErrors = nextErrors;
  try {
    const response = await client.request<SkillsSkillCardResult>("skills.skillCard", requestParams);
    if (isCurrent() && response?.skillKey === skillKey && typeof response.content === "string") {
      state.skillCardContents = { ...state.skillCardContents, [skillKey]: response.content };
      state.skillCardContentKeys = { ...state.skillCardContentKeys, [skillKey]: cacheKey };
    }
  } catch (err) {
    if (isCurrent()) {
      state.skillCardErrors = {
        ...state.skillCardErrors,
        [skillKey]: formatUiError(err),
      };
    }
  } finally {
    receipt.finish({
      value: isCurrent() ? state.skillCardContents[skillKey] : undefined,
      error: isCurrent() ? (state.skillCardErrors[skillKey] ?? null) : null,
    });
    if (active.get(skillKey) === read) {
      active.delete(skillKey);
    }
  }
}

async function loadSkillHubSecurityVerdicts(state: SkillsState, report: SkillStatusReport) {
  const client = state.client;
  const isCurrentAgent = captureSkillsAgentScope(state);
  retireSkillsRead(state.skillhubVerdictsRead);
  if (
    !client ||
    !state.connected ||
    !report.skills.some((skill) => isValidSkillHubLink(skill.skillhub))
  ) {
    state.skillhubVerdicts = {};
    state.skillhubVerdictsRead = null;
    state.skillhubVerdictsError = null;
    return;
  }
  const { read, finish } = createSkillsRead(state.skillhubVerdicts);
  state.skillhubVerdictsRead = read;
  const isCurrent = () =>
    state.connected &&
    state.client === client &&
    isCurrentAgent() &&
    state.skillhubVerdictsRead === read;
  state.skillhubVerdictsError = null;
  try {
    const response = await client.request<SkillsSecurityVerdictsResult>(
      "skills.securityVerdicts",
      stateSkillsAgentParams(state),
    );
    if (!isCurrent()) {
      return;
    }
    state.skillhubVerdicts = Object.fromEntries(
      (response?.items ?? []).map((item) => [
        skillhubVerdictKey({
          registry: item.registry,
          slug: item.requestedSlug,
          ownerHandle: item.requestedOwnerHandle,
          version: item.requestedVersion,
        }),
        item,
      ]),
    );
  } catch (err) {
    if (!isCurrent()) {
      return;
    }
    state.skillhubVerdicts = {};
    state.skillhubVerdictsError = formatUiError(err);
  } finally {
    finish({
      value: isCurrent() ? state.skillhubVerdicts : {},
      error: isCurrent() ? state.skillhubVerdictsError : null,
    });
  }
}

export function updateSkillEdit(state: SkillsState, skillKey: string, value: string) {
  if (state.skillOperation || state.skillsLoading) {
    return;
  }
  state.skillEdits = { ...state.skillEdits, [skillKey]: value };
}

async function runSkillMutation(
  state: SkillsState,
  operation: Exclude<ActiveSkillOperation, { kind: "refresh" }>,
  run: (client: GatewayBrowserClient) => Promise<SkillMessage>,
) {
  const client = state.client;
  if (!client || !state.connected || state.skillsLoading || state.skillOperation) {
    return;
  }
  const isCurrentAgent = captureSkillsAgentScope(state);
  const isCurrent = () => ownsSkillOperation(state, client, operation) && isCurrentAgent();
  state.skillOperation = operation;
  if (operation.kind === "skill") {
    state.skillsError = null;
  } else {
    state.skillhubInstallMessage = null;
  }
  try {
    const message = await run(client);
    if (!isCurrent()) {
      return;
    }
    await loadSkills(state, { operation });
    if (!isCurrent()) {
      return;
    }
    if (operation.kind === "skill") {
      setSkillMessage(state, operation.skillKey, message);
    } else {
      state.skillhubInstallMessage = {
        ref: operation.ref,
        kind: message.kind,
        text: message.message,
      };
    }
  } catch (err) {
    if (!isCurrent()) {
      return;
    }
    const message = formatUiError(err);
    if (operation.kind === "skill") {
      state.skillsError = message;
      setSkillMessage(state, operation.skillKey, { kind: "error", message });
    } else {
      const trustDetails = getSkillHubTrustDetailsFromError(err);
      state.skillhubInstallMessage = {
        ref: operation.ref,
        kind: "error",
        text: formatSkillHubInstallMessage(message, trustDetails?.warning),
      };
    }
  } finally {
    if (ownsSkillOperation(state, client, operation) && !isCurrentAgent()) {
      await loadSkills(state, { operation });
    }
    releaseSkillOperation(state, operation);
  }
}

export async function updateSkillEnabled(
  state: SkillsState,
  skillKey: string,
  enabled: boolean,
  canDispatch: () => boolean = () => true,
) {
  await runSkillConfigUpdate(
    state,
    skillKey,
    { enabled },
    i18n.t(enabled ? "skillsPage.skillEnabled" : "skillsPage.skillDisabled"),
    canDispatch,
  );
}

async function runSkillConfigUpdate(
  state: SkillsState,
  skillKey: string,
  patch: { enabled: boolean } | { apiKey: string },
  message: string,
  canDispatch: () => boolean,
  dispatchError = "Access changed before the skill update started.",
) {
  await runSkillMutation(state, { kind: "skill", skillKey }, async (client) => {
    const configPatch = { skillKey, ...patch };
    const { refreshError } = await runSkillConfigMutation(
      state.runtimeConfig,
      client,
      (current) => current.request("skills.update", configPatch),
      { canDispatch, dispatchError },
    );
    return { kind: "success", message: refreshError ? `${message}\n${refreshError}` : message };
  });
}

export async function saveSkillApiKey(
  state: SkillsState,
  skillKey: string,
  replaceable: () => boolean | undefined,
  canDispatch: () => boolean = () => true,
) {
  const apiKey = state.skillEdits[skillKey]?.trim();
  if (!apiKey) {
    return;
  }
  const current = replaceable();
  if (current !== true) {
    setSkillMessage(state, skillKey, {
      kind: "error",
      message:
        current === undefined
          ? "API key not saved — the configuration hasn't loaded yet. Reopen the skill and try again."
          : `API key not saved — skills.entries.${skillKey}.apiKey is set by a SecretRef or environment variable. Change it in Settings Raw mode or aurotrone.json.`,
    });
    return;
  }
  await runSkillConfigUpdate(
    state,
    skillKey,
    { apiKey },
    `API key saved — stored in aurotrone.json (skills.entries.${skillKey})`,
    () => canDispatch() && replaceable() === true,
    "API key not saved — access or the stored key changed while saving. Reopen the skill to see how the key is stored; change a SecretRef or environment key in Settings Raw mode.",
  );
}

export async function installSkill(
  state: SkillsState,
  skillKey: string,
  name: string,
  installId: string,
  dangerouslyForceUnsafeInstall = false,
) {
  await runSkillMutation(state, { kind: "skill", skillKey }, async (client) => {
    const result = await client.request<{ message?: string }>("skills.install", {
      ...stateSkillsAgentParams(state),
      name,
      installId,
      dangerouslyForceUnsafeInstall,
    });
    return {
      kind: "success",
      message: formatUiExternalText(result?.message, "Installed"),
    };
  });
}

export async function loadSkillHubDetail(state: SkillsState, ref: string) {
  if (!state.client || !state.connected) {
    return;
  }
  const client = state.client;
  const isCurrentAgent = captureSkillsAgentScope(state);
  state.skillhubDetailRef = ref;
  state.skillhubDetailError = null;
  state.skillhubDetail = null;
  const isCurrent = () =>
    state.connected &&
    state.client === client &&
    ref === state.skillhubDetailRef &&
    isCurrentAgent();
  try {
    const res = await client.request<SkillHubSkillDetail>("skills.detail", { slug: ref });
    if (!isCurrent()) {
      return;
    }
    state.skillhubDetail = res ?? null;
  } catch (err) {
    if (!isCurrent()) {
      return;
    }
    state.skillhubDetailError = formatUiError(err);
  }
}

export function closeSkillHubDetail(state: SkillsState) {
  state.skillhubDetailRef = null;
  state.skillhubDetail = null;
  state.skillhubDetailError = null;
}

export async function installFromSkillHub(state: SkillsState, ref: string, version?: string) {
  await runSkillMutation(state, { kind: "skillhub", ref }, async (client) => {
    const result = await client.request<{ message?: string; warning?: string }>("skills.install", {
      ...stateSkillsAgentParams(state),
      source: "skillhub",
      slug: ref,
      ...(version ? { version } : {}),
    });
    return {
      kind: "success",
      message: formatSkillHubInstallMessage(
        formatUiExternalText(result?.message, i18n.t("skillsPage.installedRef", { ref })),
        result?.warning ? formatUiExternalText(result.warning) : undefined,
      ),
    };
  });
}

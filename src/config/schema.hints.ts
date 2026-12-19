import {
  isSensitiveUrlConfigPath,
  SENSITIVE_URL_HINT_TAG,
} from "@aurotrone/net-policy/redact-sensitive-url";
import type { z } from "zod";
import type { ConfigUiHints } from "../shared/config-ui-hints-types.js";
import { isPluginOwnedChannelConfigPath } from "./channel-config-keys.js";
import { FIELD_HELP } from "./schema.help.js";
import { INHERITED_DEFAULT_PLACEHOLDERS } from "./schema.inherited-defaults.js";
import { FIELD_LABELS } from "./schema.labels.js";
import { applyConfigTierHints } from "./schema.tiers.js";
import { walkConfigSchema } from "./schema.walk.js";
import { isSensitiveConfigPath } from "./sensitive-paths.js";
import { sensitive } from "./zod-schema.sensitive.js";

export type { ConfigUiHint, ConfigUiHints } from "../shared/config-ui-hints-types.js";

const GROUP_HINTS = [
  ["wizard", "Wizard", 20],
  ["update", "Update", 25],
  ["cli", "CLI", 26],
  ["diagnostics", "Diagnostics", 27],
  ["telemetry", "Telemetry", 28],
  ["logging", "Logging", 900],
  ["gateway", "Gateway", 30],
  ["nodeHost", "Node Host", 35],
  ["cloudWorkers", "Cloud Workers", 37],
  ["desktop", "Desktop", 38],
  ["database", "Database (Experimental)", 39],
  ["storage", "Storage", 39],
  ["agents", "Agents", 40],
  ["tools", "Tools", 50],
  ["bindings", "Bindings", 55],
  ["audio", "Audio", 60],
  ["models", "Models", 70],
  ["messages", "Messages", 80],
  ["commands", "Commands", 85],
  ["session", "Session", 90],
  ["cron", "Automations", 100],
  ["worktreeRoot", "Worktree Root", 105],
  ["worktreeAcceleration", "Worktree Acceleration", 106],
  ["worktreeMaxCount", "Maximum Managed Worktrees", 107],
  ["repositoryBranchPrefix", "Repository Branch Prefix", 108],
  ["hooks", "Hooks", 110],
  ["ui", "UI", 120],
  ["browser", "Browser", 130],
  ["talk", "Talk", 140],
  ["channels", "Messaging Channels", 150],
  ["skills", "Skills", 200],
  ["plugins", "Plugins", 205],
  ["discovery", "Discovery", 210],
  ["presence", "Presence", 220],
  ["voicewake", "Voice Wake", 230],
] as const;

const SECTION_DOCS_URLS = {
  accessGroups: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/channels/access-groups",
  messages: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/messages",
  tts: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools/tts",
  commands: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools/slash-commands",
  hooks: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/automation/hooks",
  cron: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/automation/cron-jobs",
  bindings: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/agent-bindings",
  plugins: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/plugins/manage-plugins",
  mcp: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools/mcp",
  memory: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/memory",
  talk: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/nodes/talk",
  gateway: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/configuration",
  browser: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools/browser",
  nodeHost: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/nodes",
  discovery: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/discovery",
  acp: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools/acp-agents",
  agents: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/agent",
  models: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/models",
  skills: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools/skills",
  tools: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools",
  session: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/session",
  security: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/security",
  approvals: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/tools/exec-approvals",
  env: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/help/environment",
  auth: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/oauth",
  update: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/install/updating",
  telemetry: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/telemetry",
  logging: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/logging",
  diagnostics: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/diagnostics",
  cli: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/cli",
  secrets: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/secrets",
  ui: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/web/control-ui",
  wizard: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/start/onboarding#cli-onboarding",
  channels: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/channels",
  broadcast: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/channels/broadcast-groups",
  audio: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/nodes/audio",
  voicewake: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/nodes/voicewake",
  presence: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/presence",
  cloudWorkers: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/cloud-workers",
  database: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/postgresql",
  storage: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/storage-locations",
  desktop: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/configuration",
  repositoryBranchPrefix: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/gateway/config-runtime#repositorybranchprefix",
  worktreeRoot: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/managed-worktrees",
  worktreeAcceleration: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/managed-worktrees",
  worktreeMaxCount: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/managed-worktrees",
  proxy: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/security/network-proxy",
  transcripts: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/plugins/meeting-plugins",
  surfaces: "https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/concepts/messages",
} as const satisfies Record<string, string>;

const FIELD_PLACEHOLDERS: Record<string, string> = {
  "plugins.entries.*.hooks.timeoutMs": "Automatic (per hook)",
  "plugins.entries.*.hooks.timeouts.*": "Automatic (plugin or hook default)",
  "gateway.cliAgents.enabled": "Default (enabled)",
  "nodeHost.autoUpdate.enabled": "Default (enabled)",
  "tools.loopDetection.enabled": "Default (on)",
  "gateway.publicOrigin": "https://gateway.example.com",
  "gateway.remote.url": "ws://host:18789",
  "gateway.remote.tlsFingerprint": "sha256:ab12cd34…",
  "gateway.remote.sshTarget": "user@host",
  "gateway.remote.sshHostKeyPolicy": "strict",
  "gateway.controlUi.basePath": "/aurotrone",
  "gateway.controlUi.environment.label": "edge",
  "gateway.controlUi.root": "dist/control-ui",
  "gateway.controlUi.allowedOrigins": "https://control.example.com",
  "gateway.push.apns.relay.baseUrl": "https://ios-push-relay.github.com/aaravjaat72-hash/aurotrone-app",
  "agents.entries.*.identity.avatar": "avatars/aurotrone.png",
};

export function buildBaseHints(): ConfigUiHints {
  const hints: ConfigUiHints = {};
  for (const [group, label, order] of GROUP_HINTS) {
    hints[group] = {
      label,
      group: label,
      order,
    };
  }
  for (const [path, docsUrl] of Object.entries(SECTION_DOCS_URLS)) {
    hints[path] = { ...hints[path], docsUrl };
  }
  for (const [metadata, field] of [
    [FIELD_LABELS, "label"],
    [FIELD_HELP, "help"],
    [FIELD_PLACEHOLDERS, "placeholder"],
    [INHERITED_DEFAULT_PLACEHOLDERS, "placeholder"],
  ] as const) {
    for (const [path, value] of Object.entries(metadata)) {
      if (!isPluginOwnedChannelConfigPath(path)) {
        hints[path] = { ...hints[path], [field]: value };
      }
    }
  }
  for (const path of Object.keys(INHERITED_DEFAULT_PLACEHOLDERS)) {
    if (hints[path]) {
      hints[path] = { ...hints[path], inheritedDefault: true };
    }
  }

  for (const path of ["agents.defaults.models.*", "agents.entries.*.models.*"]) {
    const runtimePath = `${path}.agentRuntime`;
    const codeModePath = `${path}.codeMode`;
    hints[runtimePath] = { ...hints[runtimePath], order: -2 };
    hints[codeModePath] = { ...hints[codeModePath], order: -1, placeholder: "Default" };
  }
  return applyConfigTierHints(hints);
}

export function applySensitiveHints(
  hints: ConfigUiHints,
  allowedKeys?: ReadonlySet<string>,
): ConfigUiHints {
  const next = { ...hints };
  const keys = allowedKeys ? [...allowedKeys] : Object.keys(next);
  for (const key of keys) {
    const current = next[key];
    if (current?.sensitive !== undefined) {
      continue;
    }
    if (isSensitiveConfigPath(key)) {
      next[key] = { ...current, sensitive: true };
    }
  }
  return next;
}

export function applySensitiveUrlHints(
  hints: ConfigUiHints,
  allowedKeys?: ReadonlySet<string>,
): ConfigUiHints {
  const next = { ...hints };
  const keys = allowedKeys ? [...allowedKeys] : Object.keys(next);
  for (const key of keys) {
    if (!isSensitiveUrlConfigPath(key)) {
      continue;
    }
    const current = next[key];
    const tags = new Set(current?.tags ?? []);
    tags.add(SENSITIVE_URL_HINT_TAG);
    next[key] = {
      ...current,
      tags: [...tags],
    };
  }
  return next;
}

export function mapSensitivePaths(
  schema: z.ZodType,
  path: string,
  hints: ConfigUiHints,
): ConfigUiHints {
  const next = { ...hints };
  const urlPaths = new Set<string>();
  walkConfigSchema(schema, path, (fieldSchema, fieldPath) => {
    if (sensitive.has(fieldSchema)) {
      next[fieldPath] = { ...next[fieldPath], sensitive: true };
    }
    if (fieldPath && isSensitiveUrlConfigPath(fieldPath)) {
      urlPaths.add(fieldPath);
    }
  });
  return applySensitiveUrlHints(next, urlPaths);
}

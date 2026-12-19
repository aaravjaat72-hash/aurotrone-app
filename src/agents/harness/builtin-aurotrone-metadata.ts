import { AUROTRONE_EMBEDDED_CONTEXT_ENGINE_HOST } from "../../context-engine/host-compat.js";
import type { AgentHarnessV2 } from "./types.js";

export const BUILTIN_AGENT_HARNESS_METADATA: Pick<
  AgentHarnessV2,
  | "id"
  | "label"
  | "contextEngineHostCapabilities"
  | "supports"
  | "deliveryDefaults"
  | "promptProjection"
> = {
  id: "aurotrone",
  label: "Aurotrone embedded agent",
  contextEngineHostCapabilities: AUROTRONE_EMBEDDED_CONTEXT_ENGINE_HOST.capabilities,
  promptProjection: "captures",
  supports: () => ({ supported: true, priority: 0 }),
};

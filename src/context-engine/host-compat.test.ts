import { describe, expect, it } from "vitest";
import { createPassthroughEngineMethods } from "./context-engine.test-support.js";
import {
  assertContextEngineHostSupport,
  buildGenericCliContextEngineHostSupport,
  CODEX_APP_SERVER_CONTEXT_ENGINE_HOST,
  evaluateContextEngineHostSupport,
  AUROTRONE_EMBEDDED_CONTEXT_ENGINE_HOST,
} from "./host-compat.js";
import type { ContextEngine, ContextEngineHostCapability } from "./types.js";

function createEngine(requiredCapabilities: ContextEngineHostCapability[]): ContextEngine {
  return {
    info: {
      id: "lossless-auro",
      name: "Lossless",
      hostRequirements: {
        "agent-run": {
          requiredCapabilities,
          unsupportedMessage:
            "Use the native Codex or Aurotrone embedded runtime, or switch contextEngine to legacy.",
        },
      },
    },
    ...createPassthroughEngineMethods(),
  };
}

describe("context engine host compatibility", () => {
  it("allows engines with no host requirements", () => {
    assertContextEngineHostSupport({
      contextEngine: createEngine([]),
      operation: "agent-run",
      host: buildGenericCliContextEngineHostSupport({ backendId: "claude-cli" }),
    });
  });

  it("rejects generic CLI hosts when an engine requires pre-prompt assembly", () => {
    expect(() =>
      assertContextEngineHostSupport({
        contextEngine: createEngine(["assemble-before-prompt"]),
        operation: "agent-run",
        host: buildGenericCliContextEngineHostSupport({ backendId: "claude-cli" }),
      }),
    ).toThrow(
      'Context engine "lossless-auro" cannot run operation "agent-run" on CLI backend "claude-cli".',
    );
  });

  it("evaluates missing capabilities without throwing", () => {
    const evaluation = evaluateContextEngineHostSupport({
      contextEngineInfo: createEngine(["assemble-before-prompt"]).info,
      operation: "agent-run",
      host: buildGenericCliContextEngineHostSupport({ backendId: "claude-cli" }),
    });

    expect(evaluation).toMatchObject({
      ok: false,
      missingCapabilities: ["assemble-before-prompt"],
    });
  });

  it("allows native Codex and Aurotrone embedded hosts to satisfy pre-prompt assembly", () => {
    const engine = createEngine(["assemble-before-prompt"]);

    assertContextEngineHostSupport({
      contextEngine: engine,
      operation: "agent-run",
      host: CODEX_APP_SERVER_CONTEXT_ENGINE_HOST,
    });
    assertContextEngineHostSupport({
      contextEngine: engine,
      operation: "agent-run",
      host: AUROTRONE_EMBEDDED_CONTEXT_ENGINE_HOST,
    });
  });

  it("allows native Codex to satisfy thread bootstrap projection", () => {
    assertContextEngineHostSupport({
      contextEngine: createEngine(["assemble-before-prompt", "thread-bootstrap-projection"]),
      operation: "agent-run",
      host: CODEX_APP_SERVER_CONTEXT_ENGINE_HOST,
    });
  });
});

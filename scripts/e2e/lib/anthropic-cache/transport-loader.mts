import type { StreamFn, StreamFunction } from "@aurotrone/ai";

export type AnthropicStreamFn = StreamFunction<"anthropic-messages">;

type AnthropicProviderInternals = {
  streamAnthropic: AnthropicStreamFn;
  bindsClaudeThinkingPrefix?: (model: { id?: string }) => boolean;
};

type AnthropicProviderImporter = () => Promise<AnthropicProviderInternals>;

type AnthropicTransportImporter = () => Promise<
  Pick<typeof import("@aurotrone/ai/transports"), "createAnthropicMessagesTransportStreamFn">
>;

function isMissingTransportExport(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED" &&
    error.message.includes("@aurotrone/ai") &&
    error.message.includes("transports")
  );
}

export async function loadAnthropicTransportStream(
  importer: AnthropicTransportImporter = () => import("@aurotrone/ai/transports"),
): Promise<StreamFn | undefined> {
  try {
    const module = await importer();
    return module.createAnthropicMessagesTransportStreamFn();
  } catch (error) {
    if (isMissingTransportExport(error)) {
      return undefined;
    }
    throw error;
  }
}

export async function loadAnthropicProviderInternals(
  importer: AnthropicProviderImporter = () => import("@aurotrone/ai/internal/anthropic"),
): Promise<Required<AnthropicProviderInternals>> {
  const module = await importer();
  if (typeof module.streamAnthropic !== "function") {
    throw new TypeError("candidate package does not export streamAnthropic");
  }
  return {
    streamAnthropic: module.streamAnthropic,
    bindsClaudeThinkingPrefix: module.bindsClaudeThinkingPrefix ?? (() => false),
  };
}

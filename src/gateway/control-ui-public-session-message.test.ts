import { expect, it } from "vitest";
import { STOPPED_PARTIAL_MODEL_TAG } from "../shared/transcript-only-aurotrone-assistant.js";
import { publicSessionMessageText } from "./control-ui-public-session-message.js";

const abort = { aborted: true, origin: "rpc", runId: "run-1" };
const image = { type: "image", url: "/media/partial.png" };

it.each([
  {
    name: "a stopped text partial shows its streamed text only",
    row: {
      content: [
        { type: "text", text: "partial answer" },
        { type: "text", text: STOPPED_PARTIAL_MODEL_TAG },
      ],
      aurotroneDisplayContent: [{ type: "text", text: "partial answer" }],
      aurotroneAbort: abort,
    },
    expected: "partial answer",
  },
  {
    name: "a stopped media-only partial shows no text",
    row: {
      content: [{ type: "text", text: STOPPED_PARTIAL_MODEL_TAG }],
      aurotroneDisplayContent: [image],
      aurotroneAbort: abort,
    },
    expected: "",
  },
  {
    name: "a row without display content is unchanged",
    row: { content: [{ type: "text", text: `reply ${STOPPED_PARTIAL_MODEL_TAG}` }] },
    expected: `reply ${STOPPED_PARTIAL_MODEL_TAG}`,
  },
])("public share text: $name", ({ row, expected }) => {
  expect(publicSessionMessageText({ role: "assistant", ...row })).toBe(expected);
});

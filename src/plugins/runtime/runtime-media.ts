import { mediaKindFromMime } from "@aurotrone/media-core/constants";
import { detectMime } from "@aurotrone/media-core/mime";
import { isVoiceMessageCompatibleAudio } from "../../media/audio.js";
import { createLazyRuntimeMethod } from "../../shared/lazy-runtime.js";
import type { PluginRuntime } from "./types.js";

const loadWebMedia = createLazyRuntimeMethod(
  () => import("../../media/web-media.js"),
  (runtime) => runtime.loadWebMedia,
);
const getImageMetadata = createLazyRuntimeMethod(
  () => import("../../media/image-ops.js"),
  (runtime) => runtime.getImageMetadata,
);
const resizeToJpeg = createLazyRuntimeMethod(
  () => import("../../media/image-ops.js"),
  (runtime) => runtime.resizeToJpeg,
);

export function createRuntimeMedia(): PluginRuntime["media"] {
  return {
    loadWebMedia,
    detectMime,
    mediaKindFromMime,
    isVoiceCompatibleAudio: isVoiceMessageCompatibleAudio,
    getImageMetadata,
    resizeToJpeg,
  };
}

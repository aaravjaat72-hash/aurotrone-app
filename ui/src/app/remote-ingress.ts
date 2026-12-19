import { aurotroneIdDocumentConfig } from "./aurotrone-id-document.ts";

export function hasEmbedderTransport(): boolean {
  return (
    typeof window !== "undefined" &&
    window["__aurotroneTransport"] !== undefined &&
    aurotroneIdDocumentConfig() !== null
  );
}

export function isRemoteControlUiIngress(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-aurotrone-remote-ingress") === "true"
  );
}

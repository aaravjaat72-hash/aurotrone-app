import type { GhosttyTerminalController } from "@aurotrone/libterminal/browser";

export function disposeTerminalController(
  controller: GhosttyTerminalController,
  host: HTMLDivElement,
): void {
  try {
    controller.dispose();
  } catch {
  } finally {
    host.remove();
  }
}

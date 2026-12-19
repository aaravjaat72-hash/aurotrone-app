import { renderSolidSnapshot } from "../lib/reactive/detached-root.ts";
import { AurotroneSvg, type AurotroneSvgProps } from "./aurotrone-pet-artwork.tsx";
import type { AurotronePetLook } from "./aurotrone-pet-contract.ts";

export function renderAurotroneSvg(
  look: AurotronePetLook,
  options: Omit<AurotroneSvgProps, "look"> = {},
) {
  return renderSolidSnapshot(() => <AurotroneSvg look={look} {...options} />);
}

import { getAurotronedex } from "./aurotrone-dex.ts";
import { loadAurotroneImage } from "./aurotrone-image.ts";

export async function loadUnlockedAurotroneFavicon(
  paletteId: string,
): Promise<HTMLImageElement | null> {
  if (!getAurotronedex().has(paletteId)) {
    return null;
  }
  const image = await loadAurotroneImage(paletteId);
  return getAurotronedex().has(paletteId) ? image : null;
}

/**
 * Fotos, die in Immich selbst gedreht oder zugeschnitten wurden (#155).
 *
 * Immich bearbeitet seit 2.5, ohne das Original anzufassen, und legt für die
 * bearbeitete Fassung ein eigenes Vorschaubild ab. Das kommt nur, wenn man
 * `edited=true` mitschickt. Ohne den Zusatz liefert dieselbe Adresse weiter das
 * alte Bild: in Immich war das Foto gedreht, auf dem Rahmen lag es quer.
 *
 * Der Zusatz steht nur an Fotos, die wirklich bearbeitet sind. Ältere
 * Immich-Versionen kennen das Feld nicht und bekommen genau die Anfrage wie
 * bisher.
 */

type ImmichAsset = {
  isEdited?: unknown;
  thumbhash?: unknown;
  updatedAt?: unknown;
  width?: unknown;
  height?: unknown;
  exifInfo?: {
    exifImageWidth?: unknown;
    exifImageHeight?: unknown;
    orientation?: unknown;
  } | null;
};

/** Zusatz für UNSERE Bildadresse, die im Browser landet. Leer bei unbearbeiteten Fotos. */
export function editedParams(asset: ImmichAsset | null | undefined): string {
  if (asset?.isEdited !== true) return "";
  // Der Browser behält unsere Bilder eine Woche lang als unveränderlich. Nach
  // der nächsten Drehung muss die Adresse deshalb eine andere sein. Der
  // Thumbhash wechselt genau dann, wenn Immich das Vorschaubild neu rechnet.
  const version = String(asset.thumbhash || asset.updatedAt || "");
  return `&edited=1${version ? `&v=${encodeURIComponent(version)}` : ""}`;
}

/** Zusatz für die Anfrage AN Immich, gelesen aus unserer eigenen Bildadresse. */
export function editedQuery(params: URLSearchParams): string {
  return params.get("edited") === "1" ? "&edited=true" : "";
}

const size = (v: unknown): number => (typeof v === "number" && v > 0 ? v : 0);

/**
 * Hoch- oder Querformat für die geteilte Ansicht.
 *
 * Unbearbeitet zählen die EXIF-Maße, und die Drehungen 5–8 vertauschen Breite
 * und Höhe (wie ImmichFrame, home-page.svelte/isPortrait). Bearbeitet gilt das
 * nicht mehr: `width`/`height` am Asset sind schon die Maße der bearbeiteten
 * Fassung, die EXIF-Angaben beschreiben weiter das Original. Ein in Immich
 * gedrehtes Foto landete sonst im falschen Topf.
 *
 * Ohne Maße gilt Querformat, also ein Einzelbild.
 */
export function assetOrientation(asset: ImmichAsset | null | undefined): "portrait" | "landscape" {
  if (asset?.isEdited === true && size(asset.width) && size(asset.height)) {
    return size(asset.height) > size(asset.width) ? "portrait" : "landscape";
  }
  let w = size(asset?.exifInfo?.exifImageWidth);
  let h = size(asset?.exifInfo?.exifImageHeight);
  if ([5, 6, 7, 8].includes(Number(asset?.exifInfo?.orientation ?? 0))) [w, h] = [h, w];
  return h > w ? "portrait" : "landscape";
}

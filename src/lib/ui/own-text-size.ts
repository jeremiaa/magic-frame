/**
 * Kacheln, die ihre Schrift selbst aus der Größe der Kachel ableiten: die
 * Status-Karte und der einzelne RSS-Beitrag (#138). Pixel aus dem Text-Tab
 * passen dort nicht, deshalb ist die Schriftgröße ein Faktor. 20 ist die Vorgabe
 * jeder neuen Kachel und heißt 100 %: Alles, was schon an der Wand hängt, bleibt,
 * wie es ist.
 */
const AUTOMATIC = 20;

export function sizesOwnText(type: string, config?: { rssMode?: unknown } | null): boolean {
  return type === "StatusWidget.tsx" || (type === "RssWidget.tsx" && config?.rssMode === "rotate");
}

export function ownTextFactor(config?: { fontSize?: unknown } | null): number {
  const size = Number(config?.fontSize);
  return size > 0 ? size / AUTOMATIC : 1;
}

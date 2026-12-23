/**
 * Das Feld „Bild-URL" als Liste (#136).
 *
 * Es nahm alles an und sagte nie etwas: Zwei Adressen mit einem Komma dazwischen
 * wurden zu einer, die es nicht gibt, und der Bildschirm blieb schwarz.
 */

export type ImageUrlEntry = {
  value: string;
  /** Sieht aus wie eine Adresse, die ein Browser laden kann. */
  ok: boolean;
};

const ADDRESS = /^(?:https?:\/\/[^\s/]|\/|data:image\/)/i;

/**
 * Eine Adresse je Zeile. Komma, Semikolon und Leerzeichen trennen nur, wenn
 * danach wieder `http://` oder `https://` kommt: In echten Bildadressen stehen
 * diese Zeichen mittendrin (`…/upload/w_1080,h_720/strand.jpg`).
 */
export function readImageUrls(raw: unknown): ImageUrlEntry[] {
  const seen = new Set<string>();
  const out: ImageUrlEntry[] = [];
  for (const line of String(raw ?? "").split(/[\r\n]+/)) {
    for (const part of line.split(/[\s,;]+(?=https?:\/\/)/i)) {
      const value = part.trim().replace(/[\s,;]+$/, "");
      if (!value || seen.has(value)) continue;
      seen.add(value);
      out.push({ value, ok: ADDRESS.test(value) });
    }
  }
  return out;
}

/**
 * Was der Bildschirm abspielt. Ist gar nichts davon als Adresse zu erkennen,
 * wird es trotzdem versucht wie bisher: Lieber ein Versuch zu viel als eine
 * Ansicht, die nach dem Update schwarz ist.
 */
export function playableImageUrls(raw: unknown): string[] {
  const entries = readImageUrls(raw);
  const good = entries.filter((e) => e.ok);
  return (good.length > 0 ? good : entries).map((e) => e.value);
}

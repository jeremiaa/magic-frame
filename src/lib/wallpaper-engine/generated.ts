/**
 * Erzeugte Bilder zu einem Thema (Quelle `unsplash`, #142).
 *
 * Im Menü stand „Unsplash", gefragt wurde aber immer Pollinations, ein Dienst,
 * der zu Stichwörtern Bilder erzeugt. Die Kennung `unsplash` bleibt trotzdem:
 * Sie steht in vielen gespeicherten Ansichten.
 *
 * Ohne Konto gibt der Dienst je Netz nur alle 45 Sekunden ein neues Bild heraus
 * und antwortet sonst mit 402. Zwanzig zufällige Adressen auf einmal ergaben
 * deshalb ein Bild und neunzehn schwarze Flächen. Zwei Dinge helfen:
 *
 *  - Die Adressen stehen für einen Tag fest. Ein einmal erzeugtes Bild hat der
 *    Dienst im Zwischenspeicher, und das zählt nicht gegen das Limit. Alle
 *    Bildschirme mit demselben Thema teilen sich so einen Satz.
 *  - Geholt wird eins nach dem anderen, und gezeigt nur, was wirklich da ist.
 */

export const GENERATED_COUNT = 20;

/** Abstand zwischen zwei neuen Bildern: die 45 Sekunden des Dienstes und etwas Luft. */
const PAUSE_MS = 50_000;
/** War ein Bild so schnell da, lag es schon fertig dort und zählt nicht gegen das Limit. */
const FROM_CACHE_MS = 1_500;
/** So oft wird im Takt des Limits erneut gefragt, danach nur noch alle zehn Minuten. */
const QUICK_RETRIES = 5;
const SLOW_RETRY_MS = 600_000;

/** Die Bildadressen eines Tages. `day` ist JJJJ-MM-TT. */
export function generatedUrls(query: string, day: string, count: number = GENERATED_COUNT): string[] {
  const prompt = encodeURIComponent(`${query} cinematic 4k high resolution realistic photography`);
  const firstSeed = Number(day.replace(/\D/g, "")) * 100;
  return Array.from(
    { length: count },
    (_, i) => `https://image.pollinations.ai/prompt/${prompt}?width=3840&height=2160&seed=${firstSeed + i}&nologo=true`,
  );
}

/**
 * Lädt die Adressen nacheinander und meldet nach jedem Bild, wie viele von vorn
 * schon da sind. Gibt eine Funktion zum Abbrechen zurück.
 *
 * Scheitert eine Adresse, kommt dieselbe noch einmal an die Reihe: Der Dienst
 * lehnt nicht das Bild ab, sondern den Zeitpunkt.
 */
export function loadOneByOne(
  urls: string[],
  load: (url: string) => Promise<boolean>,
  onReady: (count: number) => void,
): () => void {
  let ready = 0;
  let failures = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const step = async () => {
    const startedAt = Date.now();
    const ok = await load(urls[ready]);
    if (stopped) return;

    let wait: number;
    if (ok) {
      failures = 0;
      ready += 1;
      onReady(ready);
      wait = Date.now() - startedAt < FROM_CACHE_MS ? 0 : PAUSE_MS;
    } else {
      failures += 1;
      wait = failures > QUICK_RETRIES ? SLOW_RETRY_MS : PAUSE_MS;
    }
    if (ready < urls.length) timer = setTimeout(step, wait);
  };

  if (urls.length > 0) void step();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

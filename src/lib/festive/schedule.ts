// Weihnachten und Silvester: was eine Ansicht zeigen will und wann.
//
// Browserfest (keine Node-Importe) — der Bildschirm rechnet selbst, mit seiner
// eigenen Uhr. Gespeichert wird die Wahl in den View-Einstellungen unter
// `settings.festive`; alles fehlende ist „aus“, also ändert sich an keiner
// bestehenden Ansicht ein Pixel, solange niemand etwas einschaltet.
//
// Die Festzeit beginnt am ersten Advent und endet mit dem 6. Januar. Wer sie
// einmal einschaltet, muss im Januar an nichts denken: der Schnee hört von
// selbst auf und kommt im nächsten Advent wieder.

export type SnowStyle = "off" | "soft" | "crystals";
export type SnowAmount = "few" | "some" | "many";
export type FrameStyle = "off" | "lights-warm" | "lights-color" | "garland" | "frost" | "gold";
export type FireworksStyle = "off" | "gold" | "color";
export type FestiveWhen = "season" | "always";

export type FestiveSettings = {
  snow: SnowStyle;
  snowAmount: SnowAmount;
  frame: FrameStyle;
  fireworks: FireworksStyle;
  /** Countdown und Neujahrsgruß in den letzten Sekunden vor Mitternacht. */
  countdown: boolean;
  /** Schnee und Feuerwerk auch VOR den Kacheln (sonst nur dahinter). */
  front: boolean;
  when: FestiveWhen;
};

export const FESTIVE_DEFAULTS: FestiveSettings = {
  snow: "off",
  snowAmount: "few",
  frame: "off",
  fireworks: "off",
  countdown: true,
  front: false,
  when: "season",
};

const SNOW: readonly SnowStyle[] = ["off", "soft", "crystals"];
const AMOUNT: readonly SnowAmount[] = ["few", "some", "many"];
const FRAME: readonly FrameStyle[] = ["off", "lights-warm", "lights-color", "garland", "frost", "gold"];
const FIREWORKS: readonly FireworksStyle[] = ["off", "gold", "color"];
const WHEN: readonly FestiveWhen[] = ["season", "always"];

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Liest `settings.festive` tolerant: Unbekanntes wird zum Standard, nie zum Fehler. */
export function readFestive(raw: unknown): FestiveSettings {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    snow: pick(o.snow, SNOW, FESTIVE_DEFAULTS.snow),
    snowAmount: pick(o.snowAmount, AMOUNT, FESTIVE_DEFAULTS.snowAmount),
    frame: pick(o.frame, FRAME, FESTIVE_DEFAULTS.frame),
    fireworks: pick(o.fireworks, FIREWORKS, FESTIVE_DEFAULTS.fireworks),
    countdown: o.countdown !== false,
    front: o.front === true,
    when: pick(o.when, WHEN, FESTIVE_DEFAULTS.when),
  };
}

export function festiveIsOn(s: FestiveSettings): boolean {
  return s.snow !== "off" || s.frame !== "off" || s.fireworks !== "off";
}

/** Erster Advent (Ortszeit, 0 Uhr): der vierte Sonntag vor dem 25. Dezember. */
export function firstAdvent(year: number): Date {
  const d = new Date(year, 11, 24);
  while (d.getDay() !== 0) d.setDate(d.getDate() - 1); // vierter Advent
  return new Date(year, 11, d.getDate() - 21);
}

/** Vom ersten Advent bis einschließlich 6. Januar. */
export function inChristmasSeason(now: Date): boolean {
  const m = now.getMonth();
  if (m === 0) return now.getDate() <= 6;
  if (m < 10) return false;
  return now.getTime() >= firstAdvent(now.getFullYear()).getTime();
}

/** Beginn der Festzeit, in der `now` liegt oder die als Nächstes kommt. */
export function seasonStart(now: Date): Date {
  if (now.getMonth() === 0 && now.getDate() <= 6) return firstAdvent(now.getFullYear() - 1);
  return firstAdvent(now.getFullYear());
}

/** Letzter Tag der Festzeit, in der `now` liegt oder die als Nächstes kommt (6. Januar). */
export function seasonEnd(now: Date): Date {
  const m = now.getMonth();
  const year = m === 0 && now.getDate() <= 6 ? now.getFullYear() : now.getFullYear() + 1;
  return new Date(year, 0, 6);
}

export function decorationsActive(s: FestiveSettings, now: Date): boolean {
  return s.when === "always" || inChristmasSeason(now);
}

/**
 * Wie viel Feuerwerk gerade los ist.
 *
 *  - calm      ab und zu eine Rakete (Silvesterabend ab 18 Uhr; bei „Immer“ das ganze Jahr)
 *  - busy      dichter, die letzten zehn Minuten vor Mitternacht
 *  - countdown 23:59:50 bis Mitternacht: Ruhe, nur die Zahlen
 *  - finale    die ersten drei Minuten des neuen Jahres
 *  - after     bis 0:20 noch lebhaft, danach wieder calm bis 1 Uhr
 */
export type FireworksPhase = "off" | "calm" | "busy" | "countdown" | "finale" | "after";

export function newYearPhase(now: Date): FireworksPhase {
  const m = now.getMonth();
  const d = now.getDate();
  const h = now.getHours();
  const min = now.getMinutes();
  if (m === 11 && d === 31) {
    if (h < 18) return "off";
    if (h === 23 && min === 59 && now.getSeconds() >= 50) return "countdown";
    if (h === 23 && min >= 50) return "busy";
    return "calm";
  }
  if (m === 0 && d === 1 && h === 0) {
    if (min < 3) return "finale";
    if (min < 20) return "after";
    return "calm";
  }
  return "off";
}

export function fireworksPhase(s: FestiveSettings, now: Date): FireworksPhase {
  if (s.fireworks === "off") return "off";
  const nye = newYearPhase(now);
  // Ohne Countdown bleibt es bis Mitternacht einfach lebhaft.
  if (nye === "countdown" && !s.countdown) return "busy";
  if (nye !== "off") return nye;
  return s.when === "always" ? "calm" : "off";
}

/** 10 … 1 in den letzten zehn Sekunden des Jahres, sonst 0. */
export function countdownNumber(now: Date): number {
  return newYearPhase(now) === "countdown" ? 60 - now.getSeconds() : 0;
}

/** Wie lange der Neujahrsgruß nach Mitternacht stehen bleibt. */
export const GREETING_MS = 12_000;

/** Millisekunden seit Mitternacht am 1. Januar, solange der Gruß steht — sonst -1. */
export function greetingAge(now: Date): number {
  if (now.getMonth() !== 0 || now.getDate() !== 1) return -1;
  const age = now.getTime() - new Date(now.getFullYear(), 0, 1).getTime();
  return age < GREETING_MS ? age : -1;
}

/**
 * Wann der Bildschirm das nächste Mal nachsehen sollte. Normal reicht alle
 * 30 Sekunden; rund um Mitternacht an Silvester muss es sekundengenau sein.
 */
export function msUntilNextCheck(now: Date): number {
  const nye = newYearPhase(now);
  if (nye === "countdown" || greetingAge(now) >= 0) return 1000 - now.getMilliseconds();
  const m = now.getMonth();
  if (m === 11 && now.getDate() === 31 && now.getHours() === 23 && now.getMinutes() === 59) {
    // Genau auf 23:59:50 treffen.
    return Math.max(50, new Date(now.getFullYear(), 11, 31, 23, 59, 50).getTime() - now.getTime());
  }
  return 30_000 - (now.getTime() % 30_000);
}

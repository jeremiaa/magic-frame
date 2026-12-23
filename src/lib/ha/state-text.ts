/**
 * Was eine Kachel als Zustand schreibt.
 *
 * Fast immer genau das, was Home Assistant meldet. Nur Zeitpunkte nicht: Die
 * kommen als `2026-12-24T05:30:00+00:00`, in UTC und für Maschinen (#115). Auf der
 * Wand steht stattdessen `morgen 06:30`, in der Zeitzone und Sprache dieses
 * Bildschirms.
 *
 * Reine Funktionen ohne Importe, geprüft in test/ha/state-text.mjs. Kacheln
 * nehmen useStateText().
 */

export type StateLike = { entity_id?: string; state?: unknown; attributes?: Record<string, unknown> | null };

export type StateTextOptions = {
  /** Für Intl, z. B. "de-DE". */
  locale: string;
  hour12: boolean;
  now: number;
};

/** Ein Moment auf der Welt: mit Uhrzeit und Zeitzone. */
const INSTANT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
/** Kalendertag, mit oder ohne Uhrzeit, ohne Zeitzone: gilt so, wie er dasteht. */
const WALL_CLOCK = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/;
/** Nur eine Uhrzeit. Kann auch eine Dauer sein, deshalb zählt sie nur bei Uhrzeit-Entitäten. */
const TIME_ONLY = /^(\d{2}):(\d{2})(?::\d{2})?$/;
const TIME_DOMAINS = new Set(["input_datetime", "time"]);

function parseTime(state: string, entityId: string): { at: Date; hasDay: boolean; hasTime: boolean } | null {
  if (INSTANT.test(state)) {
    const at = new Date(state.replace(" ", "T"));
    return Number.isNaN(at.getTime()) ? null : { at, hasDay: true, hasTime: true };
  }
  const day = WALL_CLOCK.exec(state);
  if (day) {
    const [year, month, date, hour, minute] = day.slice(1).map((n) => Number(n ?? 0));
    const at = new Date(year, month - 1, date, hour, minute);
    // 2026-02-31 wäre sonst still der 3. März.
    if (at.getMonth() !== month - 1 || at.getDate() !== date) return null;
    return { at, hasDay: true, hasTime: day[4] !== undefined };
  }
  const time = TIME_DOMAINS.has(entityId.split(".")[0]) ? TIME_ONLY.exec(state) : null;
  return time ? { at: new Date(2000, 0, 1, Number(time[1]), Number(time[2])), hasDay: false, hasTime: true } : null;
}

export function stateText(entity: StateLike | null | undefined, { locale, hour12, now }: StateTextOptions): string {
  const raw = String(entity?.state ?? "");
  const time = parseTime(raw.trim(), String(entity?.entity_id ?? ""));
  if (!time) return raw;
  const { at, hasDay, hasTime } = time;

  const clock = hasTime
    ? new Intl.DateTimeFormat(locale, { hour: hour12 ? "numeric" : "2-digit", minute: "2-digit", hour12 }).format(at)
    : "";
  if (!hasDay) return clock;

  const today = new Date(now);
  const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const days = dayNumber(at) - dayNumber(today);
  let day: string;
  if (days === 0 && hasTime) day = "";
  else if (Math.abs(days) <= 1) day = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day");
  // Der Wochentag allein heißt immer der nächste. Vergangenes bekommt sein Datum.
  else if (days > 1 && days < 7) day = new Intl.DateTimeFormat(locale, { weekday: hasTime ? "short" : "long" }).format(at);
  else {
    day = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      ...(at.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
    }).format(at);
  }
  return [day, clock].filter(Boolean).join(" ");
}

/**
 * Für Kacheln, die nur Werte zeigen: ohne Wert ein Strich, und Zahlen auf Wunsch
 * mit fester Zahl an Nachkommastellen. Ein Zeitpunkt ist keine Zahl, auch wenn er
 * mit einer Jahreszahl anfängt.
 */
export function valueText(entity: StateLike | null | undefined, options: StateTextOptions, decimals?: number): string {
  const raw = entity?.state;
  if (raw == null || raw === "unavailable" || raw === "unknown") return "—";
  const text = stateText(entity, options);
  const number = text === String(raw) ? parseFloat(text) : NaN;
  return typeof decimals === "number" && !Number.isNaN(number) ? number.toFixed(decimals) : text;
}

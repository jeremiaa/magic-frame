/**
 * Wann ist der DynDNS-Takt dran, und darf er den Anbieter ansprechen?
 *
 * Nachsehen, welche Adresse der Anschluss gerade hat, stört niemanden. Den
 * Anbieter ansprechen schon: Klassische DynDNS-Dienste sperren Namen, die sich
 * ständig mit derselben Adresse melden, und wollen nach einer Ablehnung eine
 * Weile Ruhe. Deshalb sieht der Takt oft nach, meldet sich aber selten.
 *
 * Reine Rechnung ohne Datenbank und Netz, geprüft in test/ddns/schedule.mjs.
 */

const MIN = 60_000;
/** Nach einer Ablehnung eine halbe Stunde Ruhe, dann doppelt so lang, höchstens zwei Stunden. */
const PAUSE_FIRST = 30 * MIN;
const PAUSE_MAX = 120 * MIN;
/** So oft meldet sich auch eine unveränderte Adresse. Manche Dienste löschen Namen, von denen sie einen Monat nichts hören. */
const KEEP_ALIVE = 25 * 24 * 60 * MIN;

export type DdnsMemory = {
  lastCheck?: string | null;
  /** Die Adresse, die beim Anbieter steht. */
  lastIp?: string | null;
  /** Wann der Anbieter sie zuletzt bestätigt hat. */
  confirmedAt?: string | null;
  /** Wann er zuletzt abgelehnt hat, und zum wievielten Mal in Folge. */
  refusedAt?: string | null;
  refusals?: number;
};

/**
 * Wie lange her? „Ewig“ gilt auch für alles vor dem letzten Speichern (neue
 * Angaben, neuer Versuch) und für Zeiten in der Zukunft: Dann ging die Uhr
 * falsch, etwa auf einem Raspberry Pi vor dem ersten Zeitabgleich.
 */
function ago(at: string | null | undefined, savedAt: string | null | undefined, now: number): number {
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t) || t > now) return Infinity;
  if (savedAt && t < Date.parse(savedAt)) return Infinity;
  return now - t;
}

/** Ist es Zeit, nach der Adresse des Anschlusses zu sehen? */
export function checkDue(m: DdnsMemory, intervalMin: number, savedAt: string | null | undefined, now: number): boolean {
  // Fünf Sekunden Luft: Der Takt kommt jede Minute, aber nie auf die Millisekunde.
  return ago(m.lastCheck, savedAt, now) >= intervalMin * MIN - 5_000;
}

/**
 * Darf der Anbieter jetzt angesprochen werden? `readsRecord`: Er sieht erst nach
 * und schreibt nur bei einem Unterschied. Den darf man jedes Mal fragen.
 */
export function providerDue(
  m: DdnsMemory,
  ip: string,
  savedAt: string | null | undefined,
  now: number,
  readsRecord: boolean,
): boolean {
  const refusals = m.refusals ?? 0;
  if (refusals > 0) {
    return ago(m.refusedAt, savedAt, now) >= Math.min(PAUSE_FIRST * 2 ** (refusals - 1), PAUSE_MAX);
  }
  if (readsRecord || ip !== m.lastIp) return true;
  return ago(m.confirmedAt, savedAt, now) >= KEEP_ALIVE;
}

/** Was nach einer Zusage zu merken ist. */
export function afterConfirmed(recordIp: string, now: string): DdnsMemory {
  return { lastIp: recordIp, confirmedAt: now, refusedAt: null, refusals: 0 };
}

/** Was nach einer Ablehnung zu merken ist. Nach dem Speichern neuer Angaben zählt es wieder von vorn. */
export function afterRefused(m: DdnsMemory, savedAt: string | null | undefined, now: string): DdnsMemory {
  const stale = !m.refusedAt || (!!savedAt && m.refusedAt < savedAt);
  return { refusedAt: now, refusals: stale ? 1 : (m.refusals ?? 0) + 1 };
}

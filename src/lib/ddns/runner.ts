import "server-only";
import {
  getDdnsConfig,
  getDdnsState,
  setDdnsState,
  effectiveProviderParams,
  isProviderConfigured,
  type DdnsConfig,
  type DdnsState,
} from "./store";
import { getProvider } from "./providers";
import { afterConfirmed, afterRefused, checkDue, providerDue } from "./schedule";

async function getPublicIp(): Promise<string> {
  // ipify ist klein, kostenfrei und gibt nur die IP zurück (kein JSON nötig).
  const res = await fetch("https://api.ipify.org?format=text", {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`ipify returned ${res.status}`);
  const ip = (await res.text()).trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    throw new Error(`Invalid IP from ipify: ${ip}`);
  }
  return ip;
}

export type DdnsRunResult = {
  ran: boolean;
  changed: boolean;
  ip: string | null;
  reason?: string;
  error?: string;
};

/** Der Takt aus server.js. Er kommt jede Minute, tut aber nur etwas, wenn das Intervall um ist. */
export async function runDdnsTick(): Promise<DdnsRunResult> {
  const cfg = await getDdnsConfig();
  if (!cfg.enabled) return { ran: false, changed: false, ip: null, reason: "disabled" };
  if (!isProviderConfigured(cfg)) return { ran: false, changed: false, ip: null, reason: "not configured" };
  const state = await getDdnsState();
  if (!checkDue(state, cfg.intervalMin, cfg.savedAt, Date.now())) {
    return { ran: false, changed: false, ip: state.currentIp, reason: "interval not elapsed" };
  }
  return update(cfg, state, true);
}

/** Sofort und in jedem Fall, für den Knopf „Jetzt aktualisieren“. */
export async function runDdnsNow(): Promise<DdnsRunResult> {
  const cfg = await getDdnsConfig();
  if (!isProviderConfigured(cfg)) {
    await setDdnsState({ lastCheck: new Date().toISOString(), lastError: "Not configured" });
    return { ran: false, changed: false, ip: null, error: "Not configured" };
  }
  return update(cfg, await getDdnsState(), false);
}

/** Kam gar keine Antwort (kein Netz, Zeit abgelaufen)? Dann hat auch niemand abgelehnt. */
const noAnswer = (err: unknown) => err instanceof TypeError || (err as Error | null)?.name === "TimeoutError";

async function update(cfg: DdnsConfig, state: DdnsState, auto: boolean): Promise<DdnsRunResult> {
  const now = new Date().toISOString();
  let ip: string | null = null;
  try {
    ip = await getPublicIp();
    const provider = getProvider(cfg.provider);
    if (auto && !providerDue(state, ip, cfg.savedAt, Date.now(), provider.readsRecord)) {
      // Nichts zu melden. Ein alter Fehler bleibt nur stehen, wenn der Anbieter
      // abgelehnt hat und wir auf den nächsten Versuch warten.
      const waiting = (state.refusals ?? 0) > 0;
      await setDdnsState({ currentIp: ip, lastCheck: now, ...(waiting ? {} : { lastError: null }) });
      return { ran: true, changed: false, ip, reason: waiting ? "waiting after a refusal" : "address unchanged" };
    }
    const { changed, recordIp } = await provider.update(effectiveProviderParams(cfg), ip);
    await setDdnsState({
      currentIp: ip,
      lastCheck: now,
      lastError: null,
      ...afterConfirmed(recordIp, now),
      ...(changed ? { lastUpdate: now } : {}),
    });
    return { ran: true, changed, ip };
  } catch (err: any) {
    const error = err?.message || String(err);
    // `ip` fehlt: Schon die Frage nach der eigenen Adresse ging schief.
    const refused = ip !== null && !noAnswer(err);
    await setDdnsState({
      ...(ip ? { currentIp: ip } : {}),
      lastCheck: now,
      lastError: error,
      ...(refused ? afterRefused(state, cfg.savedAt, now) : {}),
    });
    return { ran: true, changed: false, ip, error };
  }
}

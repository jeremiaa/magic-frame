import "server-only";
import { domainToASCII } from "node:url";
import type { DdnsProvider } from "../types";

// Die alte DNS-Console samt dns.hetzner.com/api/v1 hat Hetzner abgeschaltet. Die
// Zonen liegen jetzt in der Hetzner Console und werden über die Cloud-API
// gepflegt, mit eigenen Tokens. Sie rechnet in RRSets: alle Werte zu einem Namen
// und Typ zusammen. Docs: https://docs.hetzner.cloud/reference/cloud#zone-rrsets
const HZ_BASE = "https://api.hetzner.cloud/v1";

type HzRecord = { value: string; comment?: string };
type HzAction = {
  id: number;
  status: "running" | "success" | "error";
  error: { code: string; message: string } | null;
};

/** Die Antwort der API, oder null für „gibt es nicht“. Mit `body` wird geschrieben. */
async function hz<T>(token: string, path: string, body?: unknown): Promise<T | null> {
  const res = await fetch(`${HZ_BASE}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (res.ok) return data as T;
  if (res.status === 404) return null;
  if (res.status === 401) {
    throw new Error(
      "Hetzner kennt dieses Token nicht. Es muss aus der Hetzner Console stammen, die Tokens der früheren DNS-Console gelten nicht mehr.",
    );
  }
  if (data?.error?.code === "forbidden") {
    throw new Error("Das Hetzner-Token darf nur lesen. Es braucht „Lesen & Schreiben“.");
  }
  throw new Error(`Hetzner: ${data?.error?.message || res.status}`);
}

/** Hetzner nimmt eine Änderung an und trägt sie erst danach ein. Wartet höchstens zehn Sekunden darauf. */
async function settled(token: string, action: HzAction): Promise<void> {
  for (let i = 0; i < 10 && action.status === "running"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    action = (await hz<{ action: HzAction }>(token, `/actions/${action.id}`))?.action ?? action;
  }
  if (action.status === "error") throw new Error(`Hetzner: ${action.error?.message || "error"}`);
  // Abgelehnt hat hier niemand, deshalb als Zeitüberschreitung: Der nächste Takt
  // sieht im Record nach, was daraus geworden ist.
  if (action.status === "running") {
    throw new DOMException("Hetzner hat die neue Adresse angenommen, aber noch nicht eingetragen.", "TimeoutError");
  }
}

/** So nimmt Hetzner Namen an: klein, ohne Punkt am Ende, Umlaute als Punycode. */
function dnsName(raw: string): string {
  const name = raw.trim().replace(/\.$/, "").toLowerCase();
  return /[^\x00-\x7f]/.test(name) ? domainToASCII(name) || name : name;
}

/** Ein Name im Pfad. „@“ bleibt stehen, wie in Hetzners eigenen Bibliotheken. */
const seg = (name: string) => encodeURIComponent(name).replace(/%40/g, "@");

export const hetznerProvider: DdnsProvider = {
  name: "hetzner",
  label: "Hetzner DNS",
  readsRecord: true,
  description:
    "Hetzner DNS über ein API-Token aus der Hetzner Console.",
  fields: [
    {
      key: "apiToken",
      label: "API-Token",
      type: "password",
      placeholder: "xxxxxxxxxxxxxxxxxx",
      help: "Hetzner Console → Projekt mit der Zone → Sicherheit → API-Tokens, mit „Lesen & Schreiben“. Tokens der früheren DNS-Console gelten nicht mehr.",
      required: true,
    },
    {
      key: "zone",
      label: "Zone (Domain)",
      type: "text",
      placeholder: "example.com",
      required: true,
    },
    {
      key: "record",
      label: "Record-Name (FQDN oder Sub)",
      type: "text",
      placeholder: "home.example.com oder home",
      help: "FQDN oder Sub-Name relativ zur Zone. „@\" = Apex.",
      required: true,
    },
  ],

  async update(p, ip) {
    const token = p.apiToken.trim();
    const zone = dnsName(p.zone);
    let name = dnsName(p.record);

    // FQDN -> Sub relativ zur Zone
    if (name.endsWith("." + zone)) name = name.slice(0, -1 * (zone.length + 1));
    else if (name === zone) name = "@";

    const sets = `/zones/${seg(zone)}/rrsets`;
    const set = `${sets}/${seg(name)}/A`;

    const found = await hz<{ rrset: { records: HzRecord[] } }>(token, set);
    const old = found?.rrset.records ?? [];
    if (old.length === 1 && old[0].value === ip) return { changed: false, recordIp: ip };

    // Danach zeigt der Name genau auf diesen Anschluss. TTL und Notiz bleiben.
    const comment = old[0]?.comment;
    const records: HzRecord[] = [{ value: ip, ...(comment ? { comment } : {}) }];
    const done = found
      ? await hz<{ action: HzAction }>(token, `${set}/actions/set_records`, { records })
      : await hz<{ action: HzAction }>(token, sets, { name, type: "A", ttl: 60, records });
    if (!done) {
      throw new Error("Hetzner findet die Zone nicht. Sie muss im selben Projekt liegen wie das Token.");
    }
    await settled(token, done.action);
    return { changed: true, recordIp: ip };
  },
};

import { NextResponse } from "next/server";
import { Pool } from "pg";

export const dynamic = "force-dynamic";

/**
 * Läuft der Server, und antwortet die Datenbank? Für Docker, Kubernetes, TrueNAS
 * und Wächter wie Uptime Kuma (#156). Ohne Anmeldung erreichbar, deshalb steht
 * hier nur Ja oder Nein und nie ein Grund.
 *
 * Eine eigene, einzelne Verbindung mit kurzer Frist: Hängt die Datenbank, kommt
 * trotzdem bald eine Antwort, und die Nachfragen stauen sich nicht.
 */
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 2000,
  query_timeout: 2000,
  idleTimeoutMillis: 10_000,
});
// Startet die Datenbank neu, meldet die ruhende Verbindung das hier. Ohne
// Zuhörer würde Node daran den ganzen Server beenden.
pool.on("error", () => {});

export async function GET() {
  const ok = await pool.query("SELECT 1").then(() => true, () => false);
  return NextResponse.json(
    { status: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

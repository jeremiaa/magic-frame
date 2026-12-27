import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Hat server.js diese Anfrage an sich selbst geschickt?
 *
 * An der Adresse ist das nicht zu erkennen: Next trägt X-Forwarded-For auch bei
 * Anfragen von 127.0.0.1 selbst ein. Die frühere Prüfung „der Kopf muss leer
 * sein“ hat deshalb jeden Takt abgewiesen. Stattdessen ein Kennzeichen aus dem
 * SESSION_SECRET, das von aussen niemand erraten kann.
 *
 * Dieselbe Rechnung steht in server.js, scripts/check-tunnel.mjs vergleicht beide.
 */
export const INTERNAL_HEADER = "x-mf-internal";

export function isInternal(headers: { get(name: string): string | null }): boolean {
  const secret = process.env.SESSION_SECRET || "";
  const got = headers.get(INTERNAL_HEADER) ?? "";
  if (secret.length < 32) return false;
  const tag = createHmac("sha256", secret).update("mf-internal-tag").digest("hex");
  return got.length === tag.length && timingSafeEqual(Buffer.from(got), Buffer.from(tag));
}

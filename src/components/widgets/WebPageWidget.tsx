"use client";

import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { useT } from "@/lib/i18n/LocaleProvider";

// Sites hand out embed snippets (`<iframe src="…" …>`), not bare URLs, so a
// pasted tag is reduced to its src. Anything else is returned unchanged.
export function extractEmbedUrl(raw: string): string {
  const m = raw.match(/<iframe\b[^>]*?\bsrc\s*=\s*(["'])(.*?)\1/i);
  if (!m) return raw.trim();
  return m[2]
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

// Only http(s): a javascript: or data: URL in an iframe would run in the
// display's context or render arbitrary content from the config.
export function safeWebUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = new URL(extractEmbedUrl(raw));
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const clamp = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export default function WebPageWidget({ config }: { config?: any }) {
  const t = useT();
  const url = safeWebUrl(config?.url);
  const zoom = clamp(config?.zoom, 25, 300, 100) / 100;
  const refreshMinutes = clamp(config?.refreshMinutes, 0, 1440, 0);
  const interactive = config?.interactive === true;
  const darkMode = config?.darkMode === true;

  // Changing the key remounts the iframe, which is the only reliable way to
  // reload a cross-origin page (its contentWindow is off limits).
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!url || refreshMinutes <= 0) return;
    const id = setInterval(() => setReloadKey((k) => k + 1), refreshMinutes * 60_000);
    return () => clearInterval(id);
  }, [url, refreshMinutes]);

  if (!url) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-[0.3em] text-center opacity-60">
        <Globe style={{ width: "1.6em", height: "1.6em" }} />
        <div className="text-[0.8em]">
          {config?.url ? t("Nur http- und https-Adressen sind erlaubt.") : t("Adresse in den Einstellungen eintragen.")}
        </div>
      </div>
    );
  }

  // Zoom renders the page in a larger (or smaller) virtual box and scales it
  // back to the tile, so a full month calendar fits a small tile and vice versa.
  const size = `${100 / zoom}%`;
  return (
    <div className="w-full h-full overflow-hidden relative" style={{ borderRadius: "inherit" }}>
      <iframe
        key={reloadKey}
        src={url}
        title={config?.label || t("Webseite")}
        loading="eager"
        referrerPolicy="no-referrer-when-downgrade"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        allow="fullscreen; autoplay"
        className="absolute top-0 left-0 border-0"
        style={{
          width: size,
          height: size,
          transform: zoom === 1 ? undefined : `scale(${zoom})`,
          transformOrigin: "0 0",
          // Inverting and rotating hue turns a white page dark while keeping
          // colours recognisable (blue stays blue, red stays red).
          filter: darkMode ? "invert(1) hue-rotate(180deg)" : undefined,
          colorScheme: "normal",
          pointerEvents: interactive ? "auto" : "none",
          background: darkMode ? "#fff" : "transparent",
        }}
      />
    </div>
  );
}

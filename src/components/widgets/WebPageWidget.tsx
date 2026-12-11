"use client";

import { useEffect, useRef, useState } from "react";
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

// Google Calendar's embed page ends in a footer strip ("+ Google Calendar" link
// and logo). It can't be styled from outside, but it is always the bottom strip
// of the frame, so it can be pushed out of the tile.
export function isGoogleCalendarEmbed(url: string | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.hostname === "calendar.google.com" && u.pathname.startsWith("/calendar/embed");
  } catch {
    return false;
  }
}

// Footer heights in CSS px, measured on the embed page (2026-12). Google drops
// to a compact 28px footer when the frame is narrower than ~630px or shorter
// than ~480px. A few px of the footer's blank top margin stay visible so the
// month grid's bottom edge is not clipped.
const GCAL_FOOTER = { full: 44, compact: 28, keep: 4, minW: 630, minH: 480 };

function gcalFooterCrop(frameW: number, frameH: number): number {
  const full = frameW >= GCAL_FOOTER.minW && frameH + GCAL_FOOTER.full >= GCAL_FOOTER.minH;
  return (full ? GCAL_FOOTER.full : GCAL_FOOTER.compact) - GCAL_FOOTER.keep;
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
  const hideFooter = config?.hideGoogleFooter === true && isGoogleCalendarEmbed(url);

  // Tile size, needed to pick the footer variant Google will render.
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !hideFooter || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [hideFooter]);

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
  // The frame is made taller than the tile by the footer height (in the
  // frame's own, unscaled px); the tile's overflow clipping hides the rest.
  const crop = hideFooter && box.w > 0 ? gcalFooterCrop(box.w / zoom, box.h / zoom) : 0;
  return (
    <div ref={boxRef} className="w-full h-full overflow-hidden relative" style={{ borderRadius: "inherit" }}>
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
          height: crop ? `calc(${size} + ${crop}px)` : size,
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

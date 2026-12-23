"use client";

import React, { useEffect, useState } from "react";
import { readImageUrls } from "@/lib/wallpaper-engine/image-urls";
import { useT } from "@/lib/i18n/LocaleProvider";

/**
 * Eine oder mehrere Bildadressen, mit Vorschau (#136).
 *
 * Das Feld nahm früher alles an und sagte nie etwas; ob das Format oder das Bild
 * das Problem war, sah man erst am schwarzen Bildschirm. Jetzt lädt der Editor
 * jedes Bild so, wie es der Bildschirm tut, und sagt, welches nicht geht.
 */
export default function ImageUrlField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();

  // Erst prüfen, wenn das Tippen kurz ruht. Sonst fragt jeder Buchstabe eine
  // halbe Adresse an.
  const [checked, setChecked] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setChecked(value), 600);
    return () => clearTimeout(id);
  }, [value]);

  const entries = readImageUrls(checked);
  const rows = Math.min(8, Math.max(3, value.split("\n").length + 1));

  return (
    <div>
      <label htmlFor="wallpaper-image-urls" className="text-sm font-medium text-[var(--mf-fg)]/80 block mb-2">
        {t("Bild-Adressen (https://...)")}
      </label>
      <textarea
        id="wallpaper-image-urls"
        value={value}
        rows={rows}
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => onChange(e.target.value)}
        placeholder={"https://..."}
        className="w-full bg-[var(--mf-surface)] border border-[var(--mf-bdr)]/10 text-[var(--mf-fg)] rounded-xl p-4 text-sm font-mono outline-none focus:border-blue-500 transition-colors resize-y"
      />
      <p className="text-xs text-[var(--mf-fg)]/50 mt-2">
        {t("Eine Adresse je Zeile. Mehrere Bilder laufen als Diashow, in dieser Reihenfolge.")}
      </p>
      {entries.length > 0 && (
        <ul className="mt-3 space-y-2 max-h-64 overflow-y-auto">
          {entries.map((e) => (
            <li key={e.value}>
              <ImageRow url={e.value} ok={e.ok} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ImageRow({ url, ok }: { url: string; ok: boolean }) {
  const t = useT();
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const problem = !ok
    ? t("Keine Bildadresse. Sie muss mit https:// oder http:// anfangen.")
    : state === "failed"
      ? t("Dieses Bild lässt sich hier nicht laden.")
      : null;

  return (
    <div className="flex items-center gap-3">
      <div className={`w-14 h-9 shrink-0 rounded-lg overflow-hidden border ${problem ? "border-red-500/50" : "border-[var(--mf-bdr)]/10"} bg-[var(--mf-elev)]/5`}>
        {ok && state !== "failed" && (
          <img
            src={url}
            alt=""
            decoding="async"
            onLoad={() => setState("loaded")}
            onError={() => setState("failed")}
            className={`w-full h-full object-cover transition-opacity ${state === "loaded" ? "opacity-100" : "opacity-0"}`}
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs text-[var(--mf-fg)]/60" title={url}>{url}</div>
        {problem && <div role="alert" className="text-xs text-red-400">{problem}</div>}
      </div>
    </div>
  );
}

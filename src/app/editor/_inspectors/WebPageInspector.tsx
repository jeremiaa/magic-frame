"use client";

import React from "react";
import type { WidgetLayoutItem } from "../_types";
import { useT } from "@/lib/i18n/LocaleProvider";
import { extractEmbedUrl, isGoogleCalendarEmbed, safeWebUrl } from "@/components/widgets/WebPageWidget";

type Props = {
  widget: WidgetLayoutItem;
  updateConfig: (i: string, key: string, value: any) => void;
};

const INPUT =
  "w-full bg-[var(--mf-surface)] border border-[var(--mf-bdr)]/10 text-[var(--mf-fg)] text-sm rounded-lg px-3 h-10 focus:outline-none focus:border-sky-500";
const HINT = "text-xs text-[var(--mf-fg)]/40 mt-1.5 px-1 leading-relaxed";
const CHECKBOX =
  "appearance-none w-5 h-5 border border-[var(--mf-bdr)]/20 rounded bg-[var(--mf-surface)] checked:bg-sky-500 checked:border-sky-500 transition-colors shrink-0";

export default function WebPageInspector({ widget, updateConfig }: Props) {
  const t = useT();
  const cfg = (widget.config as any) ?? {};
  const set = (key: string, value: any) => updateConfig(widget.i, key, value);

  const url: string = cfg.url || "";
  const invalid = url.trim() !== "" && !safeWebUrl(url);
  // In einer https-Seite laden Browser keine http-Adresse, ohne jede Meldung.
  const mixed = safeWebUrl(url)?.startsWith("http:") && window.location.protocol === "https:";
  const zoom = Number(cfg.zoom) || 100;
  const refresh = Number(cfg.refreshMinutes) || 0;

  return (
    <div className="space-y-5">
      <div>
        <label className="text-sm font-medium text-[var(--mf-fg)]/80 block mb-2">{t("Adresse")}</label>
        <input
          value={url}
          onChange={(e) => {
            const v = e.target.value;
            set("url", /<iframe/i.test(v) ? extractEmbedUrl(v) : v);
          }}
          placeholder={t("https://… oder ein <iframe>-Einbettungscode")}
          spellCheck={false}
          className={INPUT}
        />
        {invalid ? (
          <p className="text-xs text-amber-400 mt-1.5 px-1">{t("Nur http- und https-Adressen sind erlaubt.")}</p>
        ) : mixed ? (
          <p className="text-xs text-amber-400 mt-1.5 px-1 leading-relaxed">{t("Auf Displays, die Magic Frame über https öffnen, bleibt eine http-Adresse leer. Browser laden sie dort nicht.")}</p>
        ) : (
          <p className={HINT}>
            {t("Ein eingefügter <iframe>-Code wird auf seine Adresse gekürzt. Viele Seiten verbieten die Einbettung und bleiben leer (z. B. Google-Suche, die meisten Nachrichtenseiten). Gedacht für Seiten, die sich einbetten lassen, etwa einen Google-Kalender.")}
          </p>
        )}
      </div>

      <div>
        <label className="text-sm font-medium text-[var(--mf-fg)]/80 mb-2 flex justify-between">
          <span>{t("Zoom")}</span>
          <span className="text-sky-400">{zoom}%</span>
        </label>
        <input
          type="range"
          min={25}
          max={200}
          step={5}
          value={zoom}
          onChange={(e) => set("zoom", parseInt(e.target.value, 10))}
          className="w-full h-2 rounded-lg appearance-none cursor-pointer accent-sky-500 bg-[var(--mf-elev)]/10"
        />
        <p className={HINT}>{t("Unter 100 % passt mehr von der Seite in die Kachel, über 100 % wird alles größer.")}</p>
      </div>

      <div>
        <label className="text-sm font-medium text-[var(--mf-fg)]/80 block mb-2">{t("Neu laden alle")}</label>
        <select value={refresh} onChange={(e) => set("refreshMinutes", parseInt(e.target.value, 10))} className={INPUT}>
          <option value={0}>{t("Nie")}</option>
          <option value={5}>5 {t("Minuten")}</option>
          <option value={15}>15 {t("Minuten")}</option>
          <option value={30}>30 {t("Minuten")}</option>
          <option value={60}>1 {t("Stunde")}</option>
          <option value={360}>6 {t("Stunden")}</option>
        </select>
        <p className={HINT}>{t("Für Seiten, die sich nicht selbst aktualisieren.")}</p>
      </div>

      <div className="space-y-3">
        {isGoogleCalendarEmbed(safeWebUrl(url)) && (
          <label className="flex items-start gap-2.5 cursor-pointer group">
            <input type="checkbox" checked={cfg.hideGoogleFooter === true} onChange={(e) => set("hideGoogleFooter", e.target.checked)} className={CHECKBOX} />
            <span>
              <span className="text-sm text-[var(--mf-fg)]/80 group-hover:text-[var(--mf-fg)] block">{t("Google-Fußzeile ausblenden")}</span>
              <span className="text-xs text-[var(--mf-fg)]/40 block mt-0.5">{t("Blendet „+ Google Kalender“ und das Google-Logo unter dem Kalender aus.")}</span>
            </span>
          </label>
        )}
        <label className="flex items-start gap-2.5 cursor-pointer group">
          <input type="checkbox" checked={cfg.darkMode === true} onChange={(e) => set("darkMode", e.target.checked)} className={CHECKBOX} />
          <span>
            <span className="text-sm text-[var(--mf-fg)]/80 group-hover:text-[var(--mf-fg)] block">{t("Dunkel darstellen")}</span>
            <span className="text-xs text-[var(--mf-fg)]/40 block mt-0.5">{t("Kehrt helle Seiten um, damit sie zum dunklen Display passen. Farben bleiben erkennbar, Fotos wirken verfremdet.")}</span>
          </span>
        </label>
        <label className="flex items-start gap-2.5 cursor-pointer group">
          <input type="checkbox" checked={cfg.interactive === true} onChange={(e) => set("interactive", e.target.checked)} className={CHECKBOX} />
          <span>
            <span className="text-sm text-[var(--mf-fg)]/80 group-hover:text-[var(--mf-fg)] block">{t("Antippen erlauben")}</span>
            <span className="text-xs text-[var(--mf-fg)]/40 block mt-0.5">{t("Aus: Berührungen gehen nicht an die Seite, niemand verirrt sich beim Antippen auf eine andere Seite.")}</span>
          </span>
        </label>
      </div>
    </div>
  );
}

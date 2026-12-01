"use client";

// "Weihnachten und Silvester" in den View-Einstellungen: Schnee, Rahmen und
// Feuerwerk je Ansicht, mit einer Vorschau, die genau dieselben Bausteine
// zeigt wie der Bildschirm. Alles steht anfangs auf Aus.

import { useEffect, useState, type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { intlDateLocale } from "@/lib/i18n/locales";
import FestiveLayer from "@/components/festive/FestiveLayer";
import {
  festiveIsOn,
  inChristmasSeason,
  readFestive,
  seasonEnd,
  seasonStart,
  type FestiveSettings as Festive,
} from "@/lib/festive/schedule";

const SELECT =
  "w-full bg-[var(--mf-surface)] border border-[var(--mf-bdr)]/20 text-[var(--mf-fg)] text-sm rounded-lg p-2";

/** Wie lange der Probelauf dauert: 5 s Countdown, Gruß, ein Stück Finale. */
const REHEARSAL_MS = 19_000;

function PreviewTile({ x, y, w, h, children }: { x: number; y: number; w: number; h: number; children?: ReactNode }) {
  return (
    <div
      className="absolute flex items-center justify-center text-white"
      style={{
        left: `${x}%`,
        top: `${y}%`,
        width: `${w}%`,
        height: `${h}%`,
        borderRadius: 10,
        background: "rgba(0,0,0,.38)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)",
        border: "1px solid rgba(255,255,255,.06)",
      }}
    >
      {children}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-3 cursor-pointer group">
      <div className="relative shrink-0">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="sr-only peer" />
        <div className="w-9 h-5 bg-[var(--mf-elev)]/10 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-sky-500" />
      </div>
      <span className="text-sm text-[var(--mf-fg)]/80 group-hover:text-[var(--mf-fg)] transition-colors">{label}</span>
    </label>
  );
}

export default function FestiveSettings({
  settings,
  setSettings,
}: {
  settings: any;
  setSettings: (s: any) => void;
}) {
  const { t, locale } = useLocale();
  const stored = settings?.festive;
  const f = readFestive(stored);
  const on = festiveIsOn(f);
  const portrait = settings?.orientation === "portrait";

  const update = (patch: Partial<Festive>) => {
    const next: Festive = { ...f, ...patch };
    // Alles aus → der Schlüssel verschwindet wieder, die Ansicht ist wie vorher.
    const { festive: _drop, ...rest } = settings ?? {};
    setSettings(festiveIsOn(next) ? { ...rest, festive: next } : rest);
  };

  // Probelauf: die Uhr der Vorschau springt auf 23:59:55 an Silvester.
  const [offsetMs, setOffsetMs] = useState(0);
  useEffect(() => {
    if (!offsetMs) return;
    const id = setTimeout(() => setOffsetMs(0), REHEARSAL_MS);
    return () => clearTimeout(id);
  }, [offsetMs]);
  const rehearse = () => {
    const now = new Date();
    const target = new Date(now.getFullYear(), 11, 31, 23, 59, 55, 0);
    setOffsetMs(target.getTime() - now.getTime() || 1);
  };

  const fmt = (d: Date) =>
    new Intl.DateTimeFormat(intlDateLocale(locale), { day: "numeric", month: "long" }).format(d);
  const now = new Date();
  const decoOn = f.snow !== "off" || f.frame !== "off";
  let status = "";
  if (on) {
    if (f.when === "always") status = t("Läuft das ganze Jahr, bis du es ausschaltest.");
    else if (!decoOn) status = t("Feuerwerk an Silvester ab 18 Uhr.");
    else if (inChristmasSeason(now)) status = t("Jetzt zu sehen, bis zum {date}.").replace("{date}", fmt(seasonEnd(now)));
    else status = t("Zu sehen ab dem {date} (erster Advent).").replace("{date}", fmt(seasonStart(now)));
  }

  return (
    <div className="flex flex-col gap-3 border-t border-[var(--mf-bdr)]/10 pt-4" data-festive-settings>
      <label className="text-sm font-medium text-[var(--mf-fg)]/80 flex items-center gap-2">
        <Sparkles size={14} className="text-amber-400" />
        {t("Weihnachten und Silvester")}
      </label>

      {on && (
        <div className="flex flex-col gap-1.5">
          <div
            className={`relative overflow-hidden rounded-xl border border-[var(--mf-bdr)]/15 bg-black ${portrait ? "mx-auto" : ""}`}
            style={portrait ? { width: 180, height: 320 } : { width: "100%", aspectRatio: "16 / 9" }}
            data-festive-preview
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/wallpapers/mf-10.jpg" alt="" className="absolute inset-0 w-full h-full object-cover" />
            <FestiveLayer settings={f} placement="back" preview offsetMs={offsetMs} />
            <div className="absolute inset-0" style={{ zIndex: 20 }}>
              <PreviewTile x={4} y={7} w={30} h={24}>
                <span className="font-light" style={{ fontSize: portrait ? 22 : 26 }}>18:42</span>
              </PreviewTile>
              <PreviewTile x={portrait ? 4 : 66} y={portrait ? 34 : 7} w={30} h={portrait ? 24 : 50} />
              <PreviewTile x={4} y={portrait ? 61 : 63} w={92} h={portrait ? 33 : 30} />
            </div>
            <FestiveLayer settings={f} placement="front" preview offsetMs={offsetMs} />
          </div>
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] text-[var(--mf-fg)]/50 leading-snug">{status}</p>
            {f.fireworks !== "off" && (
              <button
                type="button"
                onClick={rehearse}
                disabled={offsetMs !== 0}
                className="shrink-0 text-[11px] font-medium text-sky-400 hover:text-sky-300 disabled:text-[var(--mf-fg)]/40 transition-colors"
              >
                {offsetMs !== 0 ? t("Gleich ist Mitternacht …") : t("Mitternacht ausprobieren")}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-2">
        <span className="text-xs text-[var(--mf-fg)]/60">{t("Schnee")}</span>
        <select value={f.snow} onChange={(e) => update({ snow: e.target.value as Festive["snow"] })} className={SELECT}>
          <option value="off">{t("Aus")}</option>
          <option value="soft">{t("Sanft")}</option>
          <option value="crystals">{t("Kristalle")}</option>
        </select>

        {f.snow !== "off" && (
          <>
            <span className="text-xs text-[var(--mf-fg)]/60">{t("Menge")}</span>
            <select
              value={f.snowAmount}
              onChange={(e) => update({ snowAmount: e.target.value as Festive["snowAmount"] })}
              className={SELECT}
            >
              <option value="few">{t("Wenig")}</option>
              <option value="some">{t("Mittel")}</option>
              <option value="many">{t("Viel")}</option>
            </select>
          </>
        )}

        <span className="text-xs text-[var(--mf-fg)]/60">{t("Rahmen")}</span>
        <select value={f.frame} onChange={(e) => update({ frame: e.target.value as Festive["frame"] })} className={SELECT}>
          <option value="off">{t("Aus")}</option>
          <option value="lights-warm">{t("Lichterkette warmweiß")}</option>
          <option value="lights-color">{t("Lichterkette bunt")}</option>
          <option value="garland">{t("Tannengrün")}</option>
          <option value="frost">{t("Eisblumen")}</option>
          <option value="gold">{t("Goldrand")}</option>
        </select>

        <span className="text-xs text-[var(--mf-fg)]/60">{t("Feuerwerk")}</span>
        <select
          value={f.fireworks}
          onChange={(e) => update({ fireworks: e.target.value as Festive["fireworks"] })}
          className={SELECT}
        >
          <option value="off">{t("Aus")}</option>
          <option value="gold">{t("Gold")}</option>
          <option value="color">{t("Bunt")}</option>
        </select>

        {on && (
          <>
            <span className="text-xs text-[var(--mf-fg)]/60">{t("Wann")}</span>
            <select value={f.when} onChange={(e) => update({ when: e.target.value as Festive["when"] })} className={SELECT}>
              <option value="season">{t("Nur in der Festzeit")}</option>
              <option value="always">{t("Immer")}</option>
            </select>
          </>
        )}
      </div>

      {(f.fireworks !== "off" || f.snow !== "off") && (
        <div className="flex flex-col gap-2 pt-1">
          {f.fireworks !== "off" && (
            <Toggle checked={f.countdown} onChange={(v) => update({ countdown: v })} label={t("Countdown um Mitternacht")} />
          )}
          <Toggle checked={f.front} onChange={(v) => update({ front: v })} label={t("Auch vor den Kacheln")} />
        </div>
      )}

      {on && (
        <p className="text-[11px] text-[var(--mf-fg)]/40 leading-snug">
          {f.when === "season"
            ? t("Festzeit heißt: vom ersten Advent bis zum 6. Januar, danach von selbst wieder aus. Feuerwerk gibt es nur an Silvester ab 18 Uhr, mit Höhepunkt um Mitternacht.")
            : t("Feuerwerk steigt dann ab und zu, an Silvester ab 18 Uhr öfter, mit Höhepunkt um Mitternacht.")}{" "}
          {f.front
            ? t("Schnee und Feuerwerk ziehen auch über die Kacheln.")
            : t("Schnee und Feuerwerk bleiben hinter den Kacheln, der Inhalt bleibt frei.")}{" "}
          {t("Berührungen gehen immer durch.")}
        </p>
      )}
    </div>
  );
}

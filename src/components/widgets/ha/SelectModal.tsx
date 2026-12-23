"use client";

import { createPortal } from "react-dom";
import { Icon } from "../WidgetIcon";
import { useT } from "@/lib/i18n/LocaleProvider";

/**
 * Optionen einer Auswahl (select.*, input_select.*) zum Antippen (#91). Über dem
 * ganzen Bildschirm, denn die Kachel ist oft nur eine Zeile hoch. Das Portal
 * braucht es, weil position: fixed sonst an der Kachel hinge (wie im
 * CameraWidget).
 */
export default function SelectModal({ title, options, current, isLight, onSelect, onClose }: {
  title: string;
  options: string[];
  current: string;
  isLight: boolean;
  onSelect: (option: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const shade = (alpha: number) => (isLight ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`);
  return createPortal(
    <div
      className="fixed z-[2000] flex items-center justify-center p-4"
      style={{ top: 0, left: 0, width: "100%", height: "100%", backgroundColor: "rgba(0,0,0,0.6)" }}
      // React reicht Klicks aus einem Portal an die Kachel weiter, nicht an die Seite.
      onClick={(e) => { e.stopPropagation(); onClose(); }}
    >
      <div
        role="dialog"
        aria-label={title}
        className="w-full max-w-[420px] max-h-full flex flex-col rounded-3xl overflow-hidden shadow-2xl"
        style={{ backgroundColor: isLight ? "#ffffff" : "#1a1a1a", color: isLight ? "#111111" : "#ffffff" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center gap-3 py-3 pl-6 pr-3">
          <span className="flex-1 min-w-0 truncate text-lg font-bold">{title}</span>
          <button type="button" onClick={onClose} aria-label={t("Schließen")}
            className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center" style={{ backgroundColor: shade(0.08) }}>
            <Icon icon="lucide:x" className="text-xl" />
          </button>
        </div>
        <div className="overflow-y-auto flex flex-col gap-1.5 px-3 pb-3">
          {options.map((option) => (
            <button key={option} type="button" onClick={() => onSelect(option)} aria-pressed={option === current}
              className="shrink-0 min-h-[3.25rem] px-4 py-2 rounded-2xl flex items-center gap-3 text-left text-base"
              style={{ backgroundColor: shade(option === current ? 0.16 : 0.05) }}>
              <span className="flex-1 min-w-0 break-words">{option}</span>
              {option === current && <Icon icon="lucide:check" className="shrink-0 text-xl" />}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

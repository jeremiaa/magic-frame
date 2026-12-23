"use client";

import React from "react";
import { useHaConnectionLost } from "@/lib/ha/useHaLiveStates";
import { intlDateLocale } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/LocaleProvider";

/**
 * Sagt klein und leise, dass die Werte auf dieser Ansicht alt sind.
 *
 * Fällt Home Assistant aus, bleiben die letzten Werte stehen, und das sieht genau
 * so aus wie ein Haus, in dem gerade nichts passiert. Kurze Aussetzer (Neustart,
 * Update) bleiben still, deshalb erst nach anderthalb Minuten.
 */
const AFTER_MS = 90_000;

export default function HaConnectionHint() {
  const { t, locale } = useLocale();
  const lost = useHaConnectionLost(AFTER_MS);
  if (!lost) return null;

  const since = new Date(lost.since);
  const sameDay = since.toDateString() === new Date().toDateString();
  const when = new Intl.DateTimeFormat(intlDateLocale(locale), {
    ...(sameDay ? {} : { day: "numeric", month: "short" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(since);

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9000] max-w-[90vw] pointer-events-none" role="status">
      <div className="rounded-full bg-black/60 px-3.5 py-1.5 text-xs text-white/80 backdrop-blur-md border border-white/10 truncate">
        {(lost.refused
          ? t("Home Assistant lehnt seit {time} den Token ab.")
          : t("Home Assistant ist seit {time} nicht erreichbar.")
        ).replace("{time}", when)}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { intlDateLocale, uses12HourClock } from "@/lib/i18n/locales";
import { stateText, valueText, type StateLike } from "./state-text";

/**
 * Zustand einer Entität als Text, in Sprache und Zeitzone dieses Bildschirms.
 * Zeichnet einmal je Minute neu: Aus „morgen 06:30“ wird um Mitternacht „06:30“,
 * auch wenn Home Assistant nichts Neues schickt.
 */
export function useStateText() {
  const { locale } = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => {
    const options = { locale: intlDateLocale(locale), hour12: uses12HourClock(locale), now };
    return {
      stateText: (entity: StateLike | null | undefined) => stateText(entity, options),
      valueText: (entity: StateLike | null | undefined, decimals?: number) => valueText(entity, options, decimals),
    };
  }, [locale, now]);
}

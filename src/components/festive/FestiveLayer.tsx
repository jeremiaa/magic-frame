"use client";

// Weihnachten und Silvester auf dem Bildschirm.
//
// Die Ansicht setzt zwei Ebenen: "back" liegt zwischen Hintergrund und Kacheln,
// "front" über den Kacheln. Was wohin gehört:
//
//   back   Schnee (sonst alles), Feuerwerk (außer "Auch vor den Kacheln")
//   front  Rahmen, vordere Schneeflocken und Feuerwerk mit "Auch vor den
//          Kacheln", der Countdown — und das Feuerwerk der ersten drei Minuten
//          des neuen Jahres, das gehört allen.
//
// Beide Ebenen sind durchsichtig für Finger und Maus (pointer-events: none).
// Ist nichts eingeschaltet, rendert keine Ebene auch nur ein Element.

import { Component, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  countdownNumber,
  decorationsActive,
  festiveIsOn,
  fireworksPhase,
  greetingAge,
  msUntilNextCheck,
  readFestive,
  type FireworksPhase,
  type FrameStyle,
} from "@/lib/festive/schedule";
import Snowfall from "./Snowfall";
import StringLights from "./StringLights";
import FirGarland from "./FirGarland";
import FrostFrame from "./FrostFrame";
import GoldFrame from "./GoldFrame";
import Fireworks, { type FireworksMode } from "./Fireworks";
import Countdown from "./Countdown";
import { FILL, FestiveStyles, useReducedMotion } from "./shared";

/**
 * Fängt jeden Fehler eines Effekts ab: dann verschwindet nur der Effekt, die
 * Ansicht läuft weiter. Gedacht für alte Bildschirm-Browser (Tizen, alte
 * Tablets), auf denen sich nicht alles vorher prüfen lässt.
 */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[festive] effect switched off after an error", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Die Uhr der Effekte: tickt nur so oft wie nötig (sonst alle 30 s). */
function useFestiveNow(active: boolean, offsetMs: number): Date {
  const [now, setNow] = useState(() => new Date(Date.now() + offsetMs));
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const d = new Date(Date.now() + offsetMs);
      setNow(d);
      timer = setTimeout(tick, msUntilNextCheck(d));
    };
    tick();
    return () => clearTimeout(timer);
  }, [active, offsetMs]);
  return now;
}

function Frame({ style, animate }: { style: FrameStyle; animate: boolean }) {
  switch (style) {
    case "lights-warm":
      return <StringLights palette="warm" animate={animate} />;
    case "lights-color":
      return <StringLights palette="color" animate={animate} />;
    case "garland":
      return <FirGarland animate={animate} />;
    case "frost":
      return <FrostFrame animate={animate} />;
    case "gold":
      return <GoldFrame animate={animate} />;
    default:
      return null;
  }
}

export default function FestiveLayer({
  settings,
  placement,
  preview = false,
  offsetMs = 0,
}: {
  /** `settings.festive` der Ansicht, ungeprüft. */
  settings: unknown;
  placement: "back" | "front";
  /** Vorschau im Editor: unabhängig vom Datum, Feuerwerk im Sekundentakt. */
  preview?: boolean;
  /** Verschiebt die Uhr — für den Probelauf "Mitternacht" in der Vorschau. */
  offsetMs?: number;
}) {
  const s = useMemo(() => readFestive(settings), [settings]);
  const on = festiveIsOn(s);
  const now = useFestiveNow(on, offsetMs);
  const reduced = useReducedMotion();
  if (!on) return null;

  const rehearsal = preview && offsetMs !== 0;
  const deco = preview || decorationsActive(s, now);
  let phase: FireworksMode = fireworksPhase(s, now);
  if (preview && !rehearsal) phase = s.fireworks !== "off" ? "preview" : "off";
  if (reduced) phase = "off";
  const finale = (phase as FireworksPhase) === "finale";
  const fwFront = s.front || finale;
  const fwOn = phase !== "off" && phase !== "countdown" && s.fireworks !== "off";
  const counting = s.fireworks !== "off" && s.countdown && (!preview || rehearsal);
  const number = counting ? countdownNumber(now) : 0;
  const greet = counting ? greetingAge(now) : -1;

  // Jeder Effekt mit eigener Sicherung: scheitert das Feuerwerk, bleibt der Schnee.
  const kids: ReactNode[] = [];
  const add = (key: string, node: ReactNode) => kids.push(<Quiet key={key}>{node}</Quiet>);
  if (placement === "back") {
    if (deco && s.snow !== "off" && !reduced)
      add("snow", <Snowfall style={s.snow} amount={s.snowAmount} depth={s.front ? "back" : "all"} />);
    if (fwOn && !fwFront && s.fireworks !== "off") add("fw", <Fireworks style={s.fireworks} mode={phase} />);
  } else {
    if (deco && s.frame !== "off") add("frame", <Frame style={s.frame} animate={!reduced} />);
    if (deco && s.snow !== "off" && s.front && !reduced)
      add("snow", <Snowfall style={s.snow} amount={s.snowAmount} depth="near" />);
    if (fwOn && fwFront && s.fireworks !== "off") add("fw", <Fireworks style={s.fireworks} mode={phase} />);
    if (number > 0 || greet >= 0) add("count", <Countdown number={number} greetAge={greet} year={now.getFullYear()} />);
  }
  if (!kids.length) return null;

  return (
    <div data-festive={placement} style={{ ...FILL, zIndex: placement === "back" ? 10 : 25 }}>
      <FestiveStyles />
      {kids}
    </div>
  );
}

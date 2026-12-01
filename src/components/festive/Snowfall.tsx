"use client";

// Schneefall nur mit CSS-Animationen: jede Flocke ist ein kleines Element, das
// der Compositor verschiebt. Pro Bild läuft kein JavaScript.
//
// Jede Flocke hat genau EINE Animation — Fallen, Pendeln und Drehen stecken in
// denselben Keyframes. Der Browser rechnet jede laufende Animation in jedem
// Bild nach; mit getrennten Animationen für Fallen, Pendeln und Drehen kostete
// „Viel" rund 265 davon und fast ein Zehntel der Hauptzeit (auf einem
// schnellen Mac — auf einem Pi ein Vielfaches). Die Keyframes rechnen darum in
// Pixeln und werden je Bildschirmgröße einmal erzeugt.
//
// Drei Tiefen geben dem Schnee Raum: hinten klein und langsam, in der Mitte
// deutlich, vorn groß und weich wie unscharf fotografiert. Steht "Auch vor den
// Kacheln" aus, fällt alles hinter den Kacheln; sonst wandert die vordere
// Tiefe über die Kacheln, und die beiden anderen bleiben dahinter.

import { memo, useMemo } from "react";
import type { SnowAmount, SnowStyle } from "@/lib/festive/schedule";
import { FILL, rng, unitOf, useBox } from "./shared";

export type SnowDepth = "all" | "back" | "near";
type Layer = "far" | "mid" | "near";
const LAYERS: Layer[] = ["far", "mid", "near"];
const VARIANTS = 3;

type Flake = {
  id: number;
  x: number; // % der Breite
  s: number; // px
  anim: string;
  dur: number;
  delay: number;
  opacity: number;
  layer: Layer;
  crystal: number; // -1 = weiche Flocke, sonst Kristall-Form 0..2
};

const BASE: Record<SnowAmount, number> = { few: 32, some: 58, many: 96 };

// Ein Hauch Dunkel am Rand: weiße Flocken bleiben auch vor hellem Himmel sichtbar.
const SOFT_BG =
  "radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,255,255,.9) 34%, rgba(255,255,255,.35) 52%, rgba(40,50,70,.12) 62%, rgba(40,50,70,0) 72%)";
const NEAR_BG =
  "radial-gradient(circle, rgba(255,255,255,.8) 0%, rgba(255,255,255,.42) 40%, rgba(255,255,255,0) 72%)";

const animName = (h: number, u: number, layer: Layer, v: number) => `mff-snow-${h}-${u}-${layer}${v}`;

/** Fallweg mit sanftem Pendeln und langsamer Drehung, als eine Keyframe-Folge in px. */
function keyframes(h: number, u: number): string {
  const travel = h + 0.07 * u; // bis sicher unter den Rand, auch für die größten Flocken
  const amp: Record<Layer, number> = { far: 0.006 * u, mid: 0.012 * u, near: 0.022 * u };
  const turn: Record<Layer, number> = { far: 120, mid: 260, near: 200 };
  const N = 16;
  let css = "";
  for (const layer of LAYERS) {
    for (let v = 0; v < VARIANTS; v++) {
      const dir = v % 2 ? -1 : 1;
      const f = [1.5, 2.25, 3][v]; // Pendelschläge je Fall
      const phase = v * 1.3;
      const drift = (v - 1) * 0.03 * u; // leichter Wind nach links, gerade, nach rechts
      let steps = "";
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        const x = amp[layer] * (Math.sin(2 * Math.PI * f * t + phase) - Math.sin(phase)) + drift * t;
        const y = travel * t;
        const r = dir * turn[layer] * t;
        steps += `${(t * 100).toFixed(2)}%{transform:translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${r.toFixed(1)}deg)}`;
      }
      css += `@keyframes ${animName(h, u, layer, v)}{${steps}}`;
    }
  }
  return css;
}

function buildFlakes(h: number, u: number, ratio: number, style: SnowStyle, amount: SnowAmount, seed: number): Flake[] {
  const r = rng(seed * 7919 + (style === "crystals" ? 31 : 17));
  // Gleich dicht je Fläche: ein Hochformat-Tablet hat so viel Himmel wie ein Querformat.
  const factor = Math.max(0.6, Math.min(1.6, ratio / (16 / 9)));
  const count = Math.round(BASE[amount] * factor);
  const out: Flake[] = [];
  for (let i = 0; i < count; i++) {
    const roll = r();
    const layer: Layer = roll < 0.45 ? "far" : roll < 0.8 ? "mid" : "near";
    const between = (a: number, b: number) => a + (b - a) * r();
    let s: number;
    let dur: number;
    let opacity: number;
    if (layer === "far") {
      s = Math.max(2.5, u * between(0.004, 0.0065));
      dur = between(24, 34);
      opacity = between(0.45, 0.65);
    } else if (layer === "mid") {
      s = Math.max(3.5, u * between(0.007, 0.012));
      dur = between(16, 23);
      opacity = between(0.65, 0.9);
    } else {
      s = Math.max(6, u * between(0.014, 0.024));
      dur = between(10, 14);
      opacity = between(0.35, 0.55);
    }
    let crystal = -1;
    if (style === "crystals" && layer !== "far" && r() < (layer === "mid" ? 0.45 : 0.6)) {
      crystal = Math.floor(r() * 3);
      s *= layer === "mid" ? 2.2 : 1.7;
      opacity = layer === "mid" ? between(0.75, 0.95) : between(0.5, 0.7);
    }
    out.push({
      id: i,
      x: between(-2, 100),
      s: Math.round(s * 10) / 10,
      anim: animName(h, u, layer, Math.floor(r() * VARIANTS)),
      dur,
      delay: r() * dur,
      opacity,
      layer,
      crystal,
    });
  }
  return out;
}

const ARMS: Record<number, string> = {
  0: "M0 0V-10M0 -4L-2.6 -6.4M0 -4L2.6 -6.4M0 -7L-1.9 -8.8M0 -7L1.9 -8.8",
  1: "M0 0V-10M-2 -10.4L0 -8.4L2 -10.4M0 -5L-2.3 -6.4M0 -5L2.3 -6.4",
  2: "M0 0V-10M0 -3L-1.6 -4.6M0 -3L1.6 -4.6M0 -5.5L-2.4 -7.9M0 -5.5L2.4 -7.9M0 -8L-1.3 -9.3M0 -8L1.3 -9.3",
};

/** Ein Schneekristall: sechs Arme mit Ästchen, dazu ein feiner Lichtsaum. */
const Crystal = memo(function Crystal({ kind }: { kind: number }) {
  const d = ARMS[kind] ?? ARMS[0];
  const arms = [0, 60, 120, 180, 240, 300].map((deg) => (
    <path key={deg} d={d} transform={`rotate(${deg})`} />
  ));
  return (
    <svg viewBox="-12 -12 24 24" width="100%" height="100%" style={{ display: "block", overflow: "visible" }}>
      <g stroke="rgba(255,255,255,.28)" strokeWidth={2.6} strokeLinecap="round" fill="none">
        {arms}
      </g>
      <g stroke="#fff" strokeWidth={1.05} strokeLinecap="round" fill="none">
        {arms}
      </g>
      {kind === 1 && <circle r={1.5} fill="none" stroke="#fff" strokeWidth={0.9} />}
    </svg>
  );
});

export default function Snowfall({
  style,
  amount,
  depth,
  seed = 1,
}: {
  style: SnowStyle;
  amount: SnowAmount;
  depth: SnowDepth;
  seed?: number;
}) {
  const [ref, box] = useBox<HTMLDivElement>();
  const u = unitOf(box.w, box.h);
  // Höhe auf 20 px: Leisten, die kurz ein- und ausfahren, bauen nichts neu.
  const h = box.h > 0 ? Math.ceil(box.h / 20) * 20 : 0;
  // Seitenverhältnis grob (auf Zehntel): Drehen des Tablets baut neu, Leisten nicht.
  const ratio = box.w > 0 && box.h > 0 ? Math.round((Math.max(box.w, box.h) / Math.min(box.w, box.h)) * 10) / 10 : 16 / 9;
  const css = useMemo(() => (u > 0 && h > 0 && style !== "off" ? keyframes(h, u) : ""), [h, u, style]);
  const all = useMemo(
    () => (u > 0 && h > 0 && style !== "off" ? buildFlakes(h, u, ratio, style, amount, seed) : []),
    [h, u, ratio, style, amount, seed],
  );
  const flakes = depth === "all" ? all : all.filter((f) => (depth === "near" ? f.layer === "near" : f.layer !== "near"));

  return (
    <div ref={ref} className="mff-anim" data-festive-snow={depth} style={FILL}>
      {css && <style dangerouslySetInnerHTML={{ __html: css }} />}
      {flakes.map((f) => (
        <div
          key={f.id}
          style={{
            position: "absolute",
            left: `${f.x}%`,
            top: -f.s,
            width: f.s,
            height: f.s,
            opacity: f.opacity,
            animation: `${f.anim} ${f.dur.toFixed(2)}s linear ${(-f.delay).toFixed(2)}s infinite`,
            willChange: "transform",
          }}
        >
          {f.crystal >= 0 ? (
            <Crystal kind={f.crystal} />
          ) : (
            <div
              style={{
                width: "100%",
                height: "100%",
                borderRadius: "50%",
                background: f.layer === "near" ? NEAR_BG : SOFT_BG,
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

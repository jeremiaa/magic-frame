"use client";

// Eisblumen: Frost kriecht aus den Ecken und an den Rändern entlang, wie an
// einem kalten Fenster. Die Kristalle wachsen nach einem festen Zufall, werden
// einmal gezeichnet und bleiben stehen; nur ein paar Glanzpunkte blinken.
// Zur Mitte hin wird der Frost schnell dünn, damit die Kacheln lesbar bleiben.

import { useEffect, useMemo, useRef } from "react";
import { FILL, rng, unitOf, useBox } from "./shared";

type Corner = "tl" | "tr" | "bl" | "br";
const CORNERS: Corner[] = ["tl", "tr", "bl", "br"];

function drawCorner(canvas: HTMLCanvasElement, c: number, u: number, seed: number): void {
  const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  canvas.width = Math.round(c * dpr);
  canvas.height = Math.round(c * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, c, c);
  const r = rng(seed);

  // Hauch in der Ecke.
  const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, c * 0.9);
  haze.addColorStop(0, "rgba(232,242,255,.34)");
  haze.addColorStop(0.3, "rgba(232,242,255,.13)");
  haze.addColorStop(1, "rgba(232,242,255,0)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, c, c);

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const step = Math.max(1.5, 0.004 * u);
  const fadeAt = (x: number, y: number) => Math.max(0, 1 - Math.sqrt(x * x + y * y) / (c * 0.98));

  // Eine Eisblume wächst wie eine Feder: ein leicht gebogener Stiel, an dem
  // dicht an dicht kurze Fiedern im Winkel von rund 60° abstehen — zur Spitze
  // hin kürzer. Die Fiedern des Hauptstiels tragen selbst noch feinere.
  const feather = (x: number, y: number, ang: number, len: number, depth: number) => {
    const steps = Math.max(3, Math.round(len / step));
    const sl = len / steps;
    const bend = (r() - 0.5) * (depth === 0 ? 1.1 : 0.5); // Krümmung über die ganze Länge
    const barbGap = Math.max(2, (depth === 0 ? 0.0075 : 0.0055) * u);
    const barbLen = len * (depth === 0 ? 0.26 : 0.34);
    let cx = x;
    let cy = y;
    let a = ang;
    let sinceBarb = 0;
    let side = r() < 0.5 ? 1 : -1;
    const barbs: [number, number, number, number][] = [];
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let i = 0; i < steps; i++) {
      a += bend / steps + (r() - 0.5) * 0.05;
      cx += Math.cos(a) * sl;
      cy += Math.sin(a) * sl;
      ctx.lineTo(cx, cy);
      sinceBarb += sl;
      if (sinceBarb >= barbGap && i < steps - 1) {
        sinceBarb = 0;
        const t = i / steps;
        const bl = barbLen * Math.pow(1 - t, 0.7) * (0.65 + r() * 0.35);
        // Fiedern meist paarweise, manchmal nur auf einer Seite.
        barbs.push([cx, cy, a + side * (0.95 + r() * 0.2), bl]);
        if (r() < 0.7) barbs.push([cx, cy, a - side * (0.95 + r() * 0.2), bl * (0.75 + r() * 0.25)]);
        side = -side;
      }
    }
    const f = fadeAt(x, y);
    const alpha = (depth === 0 ? 0.42 : 0.3) * Math.pow(f, 0.8);
    ctx.strokeStyle = `rgba(238,246,255,${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.6, (depth === 0 ? 0.0013 : 0.0009) * u);
    ctx.stroke();

    // Fiedern als ein Pfad: viele kurze Striche, ein stroke.
    ctx.beginPath();
    const sub: [number, number, number, number][] = [];
    for (const [bx, by, ba, bl] of barbs) {
      const ex = bx + Math.cos(ba) * bl;
      const ey = by + Math.sin(ba) * bl;
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + Math.cos(ba + 0.12) * bl * 0.5, by + Math.sin(ba + 0.12) * bl * 0.5, ex, ey);
      if (depth === 0 && bl > 0.03 * u && r() < 0.35) sub.push([bx, by, ba, bl]);
    }
    ctx.strokeStyle = `rgba(238,246,255,${(alpha * 0.7).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.45, 0.0007 * u);
    ctx.stroke();
    for (const [bx, by, ba, bl] of sub) feather(bx, by, ba, bl, 1);
  };

  // Keime entlang beider Kanten, dicht an der Ecke, dünn nach außen; dazu ein
  // paar lange Federn direkt aus der Ecke.
  for (let edge = 0; edge < 2; edge++) {
    const n = 17;
    for (let i = 0; i < n; i++) {
      const pos = c * 0.92 * Math.pow(r(), 1.35);
      const len = c * (0.12 + 0.3 * r()) * Math.pow(1 - pos / c, 0.7);
      const spread = (r() - 0.5) * 1.0;
      if (edge === 0) feather(pos, 0, Math.PI / 2 + spread * 0.8 - 0.25, len, 0);
      else feather(0, pos, spread * 0.8 + 0.25, len, 0);
    }
  }
  for (let i = 0; i < 5; i++) feather(0, 0, Math.PI / 4 + (r() - 0.5) * 0.9, c * (0.34 + r() * 0.24), 0);
}

function Corner({ corner, c, u, animate }: { corner: Corner; c: number; u: number; animate: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const seed = { tl: 11, tr: 23, bl: 37, br: 53 }[corner];
  // Glanzpunkte: fester Zufall, unabhängig vom Zeichnen (das läuft erst im Effekt).
  const glints = useMemo(() => {
    const r = rng(seed * 3);
    return Array.from({ length: 5 }, () => ({
      x: c * (0.04 + Math.pow(r(), 1.4) * 0.34),
      y: c * (0.04 + Math.pow(r(), 1.4) * 0.34),
      dur: 3 + r() * 4,
      delay: r() * 7,
      s: Math.max(6, 0.012 * u) * (0.7 + r() * 0.6),
    }));
  }, [seed, c, u]);

  useEffect(() => {
    if (ref.current) drawCorner(ref.current, c, u, seed);
  }, [c, u, seed]);

  const flipX = corner === "tr" || corner === "br";
  const flipY = corner === "bl" || corner === "br";
  return (
    <div
      style={{
        position: "absolute",
        width: c,
        height: c,
        left: flipX ? undefined : 0,
        right: flipX ? 0 : undefined,
        top: flipY ? undefined : 0,
        bottom: flipY ? 0 : undefined,
        transform: `scale(${flipX ? -1 : 1},${flipY ? -1 : 1})`,
      }}
    >
      <canvas ref={ref} style={{ position: "absolute", left: 0, top: 0, width: c, height: c }} />
      {animate &&
        glints.map((g, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: g.x - g.s / 2,
              top: g.y - g.s / 2,
              width: g.s,
              height: g.s,
              borderRadius: "50%",
              background: "radial-gradient(circle, rgba(255,255,255,.95) 0%, rgba(220,236,255,.4) 25%, rgba(220,236,255,0) 60%)",
              animation: `mff-glint ${g.dur.toFixed(2)}s ease-in-out ${(-g.delay).toFixed(2)}s infinite`,
              willChange: "opacity, transform",
            }}
          />
        ))}
    </div>
  );
}

export default function FrostFrame({ animate }: { animate: boolean }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const u = unitOf(box.w, box.h);
  const c = Math.round(0.36 * u);
  const edge = Math.max(8, 0.045 * u);
  return (
    <div ref={ref} className="mff-anim" data-festive-frame="frost" style={FILL}>
      {u > 0 && (
        <>
          <div
            style={{
              ...FILL,
              boxShadow: `inset 0 0 ${edge.toFixed(1)}px ${(edge * 0.15).toFixed(1)}px rgba(222,236,255,.2)`,
            }}
          />
          {CORNERS.map((k) => (
            <Corner key={k} corner={k} c={c} u={u} animate={animate} />
          ))}
        </>
      )}
    </div>
  );
}

"use client";

// Lichterkette oben am Bildschirmrand: ein dunkler Draht hängt in Bögen, daran
// kleine Birnchen, die sanft funkeln. Die Bögen hängen nur so tief, wie der
// Rand der Ansicht frei ist (rund 3 % der kurzen Seite) — die Kacheln darunter
// bleiben lesbar.

import { useMemo } from "react";
import { FILL, rng, shade, unitOf, useBox } from "./shared";

export type LightsPalette = "warm" | "color";

const WARM = "255,206,140";
const COLORS = ["255,82,82", "70,220,120", "80,160,255", "255,190,70", "240,110,220"];

export type Swag = { x0: number; x1: number; cx: number; cy: number; y0: number };

/** Bögen über die ganze Breite: Anfang, Ende und Kontrollpunkt einer Quadratkurve. */
export function swagsFor(w: number, u: number, width: number, sag: number, top: number): Swag[] {
  const n = Math.max(2, Math.round(w / (width * u)));
  const sw = w / n;
  const out: Swag[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = i * sw;
    const x1 = (i + 1) * sw;
    out.push({ x0, x1, cx: (x0 + x1) / 2, cy: top + 2 * sag * u, y0: top });
  }
  return out;
}

export function pointOn(s: Swag, t: number): { x: number; y: number; angle: number } {
  const a = 1 - t;
  const x = a * a * s.x0 + 2 * a * t * s.cx + t * t * s.x1;
  const y = a * a * s.y0 + 2 * a * t * s.cy + t * t * s.y0;
  const dx = 2 * a * (s.cx - s.x0) + 2 * t * (s.x1 - s.cx);
  const dy = 2 * a * (s.cy - s.y0) + 2 * t * (s.y0 - s.cy);
  return { x, y, angle: Math.atan2(dy, dx) };
}

export function swagPath(swags: Swag[]): string {
  if (!swags.length) return "";
  let d = `M${swags[0].x0.toFixed(1)} ${swags[0].y0.toFixed(1)}`;
  for (const s of swags) d += ` Q${s.cx.toFixed(1)} ${s.cy.toFixed(1)} ${s.x1.toFixed(1)} ${s.y0.toFixed(1)}`;
  return d;
}

type Bulb = { x: number; y: number; rot: number; col: string; dur: number; delay: number; anim: string };

export default function StringLights({ palette, animate }: { palette: LightsPalette; animate: boolean }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const u = unitOf(box.w, box.h);
  const geo = useMemo(() => {
    if (!u || !box.w) return null;
    const top = -0.003 * u;
    const swags = swagsFor(box.w, u, 0.28, 0.03, top);
    const r = rng(palette === "warm" ? 101 : 202);
    const per = Math.max(3, Math.round((swags[0].x1 - swags[0].x0) / (0.052 * u)));
    const bulbs: Bulb[] = [];
    let ci = Math.floor(r() * COLORS.length);
    for (const s of swags) {
      for (let k = 0; k < per; k++) {
        const p = pointOn(s, (k + 0.5) / per);
        const col = palette === "warm" ? WARM : COLORS[ci++ % COLORS.length];
        const sparkle = r() < 0.12;
        const dur = sparkle ? 3.5 + r() * 3.5 : 2.4 + r() * 3.2;
        bulbs.push({
          x: p.x,
          y: p.y,
          rot: (p.angle * 180) / Math.PI * 0.65,
          col,
          dur,
          delay: r() * dur,
          anim: sparkle ? "mff-sparkle" : "mff-twinkle",
        });
      }
    }
    return { swags, bulbs, path: swagPath(swags) };
  }, [u, box.w, palette]);

  const bw = Math.max(3, 0.0068 * u);
  const bh = bw * 1.5;
  const sw = bw * 0.62;
  const sh = bw * 0.55;
  const glow = bw * 7.5;

  return (
    <div ref={ref} className="mff-anim" data-festive-frame={`lights-${palette}`} style={FILL}>
      {geo && (
        <>
          <svg
            width={box.w}
            height={Math.ceil(0.06 * u)}
            style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}
          >
            <path d={geo.path} fill="none" stroke="rgba(14,14,14,.82)" strokeWidth={Math.max(1, 0.0017 * u)} />
            <path
              d={geo.path}
              fill="none"
              stroke="rgba(255,255,255,.08)"
              strokeWidth={Math.max(0.6, 0.0008 * u)}
              transform="translate(0,-0.8)"
            />
          </svg>
          {geo.bulbs.map((b, i) => (
            <div
              key={i}
              style={{
                position: "absolute",
                left: b.x,
                top: b.y,
                width: 0,
                height: 0,
                transform: `rotate(${b.rot.toFixed(1)}deg)`,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  animation: animate
                    ? `${b.anim} ${b.dur.toFixed(2)}s ease-in-out ${(-b.delay).toFixed(2)}s infinite`
                    : undefined,
                  willChange: animate ? "opacity" : undefined,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    left: -glow / 2,
                    top: sh + bh / 2 - glow / 2,
                    width: glow,
                    height: glow,
                    borderRadius: "50%",
                    background: `radial-gradient(circle, rgba(${b.col},.55) 0%, rgba(${b.col},.2) 30%, rgba(${b.col},0) 68%)`,
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    left: -bw / 2,
                    top: sh * 0.82,
                    width: bw,
                    height: bh,
                    borderRadius: "50% 50% 50% 50% / 42% 42% 58% 58%",
                    background: `radial-gradient(circle at 45% 38%, rgba(255,255,255,.96) 0%, rgb(${b.col}) 44%, rgb(${shade(b.col, 0.62)}) 100%)`,
                  }}
                />
              </div>
              <div
                style={{
                  position: "absolute",
                  left: -sw / 2,
                  top: 0,
                  width: sw,
                  height: sh,
                  borderRadius: 1,
                  background: "#222",
                }}
              />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

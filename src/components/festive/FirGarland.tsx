"use client";

// Tannengrün: eine Girlande in Bögen am oberen Rand, mit warmen Lichtern und ein
// paar Kugeln. Die Zweige werden EINMAL auf ein Canvas gezeichnet (Tausende
// kurzer Nadelstriche, ein paar Millisekunden) und bleiben dann stehen; nur die
// Lichter funkeln, über CSS. Danach kostet die Girlande nichts mehr.

import { useEffect, useMemo, useRef } from "react";
import { FILL, rng, unitOf, useBox } from "./shared";
import { pointOn, swagsFor, type Swag } from "./StringLights";

type Light = { x: number; y: number; dur: number; delay: number; anim: string };

const NEEDLES: { k: number; len: [number, number]; col: string; w: number }[] = [
  { k: 3, len: [0.012, 0.019], col: "rgba(14,42,24,.96)", w: 1.15 },
  { k: 3, len: [0.01, 0.017], col: "rgba(24,66,38,.95)", w: 1.05 },
  { k: 2, len: [0.008, 0.014], col: "rgba(42,96,55,.92)", w: 0.95 },
  { k: 1, len: [0.006, 0.011], col: "rgba(92,146,92,.55)", w: 0.85 },
];

function drawGarland(canvas: HTMLCanvasElement, w: number, ch: number, u: number, swags: Swag[]) {
  const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(ch * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, ch);
  const r = rng(4242);
  const lw = Math.max(0.8, u / 1080);

  // Seil abtasten, leicht unruhig wie echte Zweige.
  const pts: { x: number; y: number; a: number }[] = [];
  const ph1 = r() * 6;
  const ph2 = r() * 6;
  for (const s of swags) {
    const n = Math.ceil((s.x1 - s.x0) / 2);
    for (let i = 0; i <= n; i++) {
      const p = pointOn(s, i / n);
      const wob = u * (0.0028 * Math.sin(p.x * 0.045 + ph1) + 0.0018 * Math.sin(p.x * 0.13 + ph2));
      pts.push({ x: p.x - Math.sin(p.angle) * wob, y: p.y + Math.cos(p.angle) * wob, a: p.angle });
    }
  }

  // Körper mit weichem Schatten: hinter den Nadeln, damit nichts durchscheint.
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.5)";
  ctx.shadowBlur = 0.012 * u;
  ctx.shadowOffsetY = 0.004 * u;
  ctx.strokeStyle = "rgba(10,30,17,.95)";
  ctx.lineWidth = 0.017 * u;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  ctx.restore();

  // Nadeln in vier Schichten, von dunkel hinten nach hell vorn.
  ctx.lineCap = "round";
  for (const pass of NEEDLES) {
    ctx.strokeStyle = pass.col;
    ctx.lineWidth = pass.w * lw;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += pass.k === 1 ? 2 : 1) {
      const p = pts[i];
      for (let j = 0; j < pass.k; j++) {
        const side = r() < 0.5 ? -1 : 1;
        // Nadeln stehen schräg vom Zweig ab und hängen ein wenig nach unten.
        const ang = p.a + side * (0.45 + r() * 0.8) + 0.22;
        const len = u * (pass.len[0] + (pass.len[1] - pass.len[0]) * r());
        const off = (r() - 0.5) * 0.008 * u;
        const sx = p.x - Math.sin(p.a) * off;
        const sy = p.y + Math.cos(p.a) * off;
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
      }
    }
    ctx.stroke();
  }

  // Ein Hauch Schnee auf der Oberseite.
  ctx.fillStyle = "rgba(255,255,255,.55)";
  for (let i = 0; i < pts.length; i += 3) {
    if (r() < 0.45) continue;
    const p = pts[i];
    const off = -(0.004 + r() * 0.007) * u;
    const x = p.x - Math.sin(p.a) * off + (r() - 0.5) * 0.004 * u;
    const y = p.y + Math.cos(p.a) * off;
    ctx.globalAlpha = 0.35 + r() * 0.4;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.6, (0.0011 + r() * 0.0012) * u), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Kugeln am tiefsten Punkt jedes zweiten Bogens: rot und gold im Wechsel.
  const balls = [
    { hi: "255,140,140", base: "166,20,34", dark: "70,6,14" },
    { hi: "255,236,170", base: "201,150,44", dark: "92,62,12" },
  ];
  swags.forEach((s, i) => {
    if (i % 2 === (swags.length > 2 ? 1 : 0)) return;
    const low = pointOn(s, 0.5);
    const rad = 0.0085 * u;
    const thread = 0.016 * u;
    const bx = low.x;
    const by = low.y + thread + rad;
    const c = balls[Math.floor(i / 2) % balls.length];
    ctx.strokeStyle = "rgba(210,180,120,.7)";
    ctx.lineWidth = Math.max(0.6, 0.0009 * u);
    ctx.beginPath();
    ctx.moveTo(bx, low.y);
    ctx.lineTo(bx, by - rad);
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.45)";
    ctx.shadowBlur = 0.008 * u;
    ctx.shadowOffsetY = 0.003 * u;
    const g = ctx.createRadialGradient(bx - rad * 0.35, by - rad * 0.4, rad * 0.1, bx, by, rad);
    g.addColorStop(0, `rgb(${c.hi})`);
    g.addColorStop(0.45, `rgb(${c.base})`);
    g.addColorStop(1, `rgb(${c.dark})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Kappe und Glanzpunkt.
    ctx.fillStyle = "rgba(214,182,110,.95)";
    ctx.fillRect(bx - rad * 0.28, by - rad - rad * 0.22, rad * 0.56, rad * 0.3);
    ctx.fillStyle = "rgba(255,255,255,.7)";
    ctx.beginPath();
    ctx.ellipse(bx - rad * 0.38, by - rad * 0.42, rad * 0.2, rad * 0.12, -0.6, 0, Math.PI * 2);
    ctx.fill();
  });
}

export default function FirGarland({ animate }: { animate: boolean }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const u = unitOf(box.w, box.h);
  const geo = useMemo(() => {
    if (!u || !box.w) return null;
    const swags = swagsFor(box.w, u, 0.32, 0.028, 0.004 * u);
    const r = rng(777);
    const lights: Light[] = [];
    for (const s of swags) {
      const n = Math.max(3, Math.round((s.x1 - s.x0) / (0.05 * u)));
      for (let k = 0; k < n; k++) {
        const p = pointOn(s, (k + 0.2 + r() * 0.6) / n);
        const off = (r() - 0.5) * 0.012 * u;
        const sparkle = r() < 0.15;
        const dur = sparkle ? 3.5 + r() * 3 : 2.2 + r() * 3.4;
        lights.push({
          x: p.x - Math.sin(p.angle) * off,
          y: p.y + Math.cos(p.angle) * off,
          dur,
          delay: r() * dur,
          anim: sparkle ? "mff-sparkle" : "mff-twinkle",
        });
      }
    }
    return { swags, lights, ch: Math.ceil(0.1 * u) };
  }, [u, box.w]);

  useEffect(() => {
    if (geo && canvasRef.current) drawGarland(canvasRef.current, box.w, geo.ch, u, geo.swags);
  }, [geo, box.w, u]);

  const core = Math.max(1.6, 0.0026 * u);
  const glow = Math.max(10, 0.03 * u);

  return (
    <div ref={ref} className="mff-anim" data-festive-frame="garland" style={FILL}>
      {geo && (
        <>
          <canvas
            ref={canvasRef}
            style={{ position: "absolute", left: 0, top: 0, width: box.w, height: geo.ch }}
          />
          {geo.lights.map((l, i) => (
            <div
              key={i}
              style={{
                position: "absolute",
                left: l.x - glow / 2,
                top: l.y - glow / 2,
                width: glow,
                height: glow,
                animation: animate ? `${l.anim} ${l.dur.toFixed(2)}s ease-in-out ${(-l.delay).toFixed(2)}s infinite` : undefined,
                willChange: animate ? "opacity" : undefined,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: glow,
                  height: glow,
                  borderRadius: "50%",
                  background:
                    "radial-gradient(circle, rgba(255,214,150,.6) 0%, rgba(255,190,110,.22) 30%, rgba(255,190,110,0) 66%)",
                }}
              />
              <div
                style={{
                  position: "absolute",
                  left: glow / 2 - core,
                  top: glow / 2 - core,
                  width: core * 2,
                  height: core * 2,
                  borderRadius: "50%",
                  background: "radial-gradient(circle, #fffaf0 0%, #ffe2ad 55%, rgba(255,200,120,.6) 100%)",
                }}
              />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

"use client";

// Feuerwerk auf einem Canvas. Anders als Schnee und Lichter braucht es echtes
// Rechnen (Schwerkraft, Luftwiderstand, Funkenschweife) — darum läuft die
// Schleife NUR, solange etwas am Himmel ist. Zwischen zwei Raketen ruht alles.
//
// Auf schwachen Geräten wird es von selbst sparsamer: dauern die Bilder zu
// lange, bekommen die nächsten Explosionen weniger Funken. Die Auflösung ist
// gedeckelt (höchstens 1,5-fach und rund 2,4 Megapixel) — glühende Funken sehen
// auch leicht weich gezeichnet gut aus, und ein 4K-Fernseher bleibt flüssig.

import { useEffect, useRef } from "react";
import type { FireworksPhase, FireworksStyle } from "@/lib/festive/schedule";
import { FILL } from "./shared";

export type FireworksMode = FireworksPhase | "preview";

type Rgb = [number, number, number];
type Kind = "peony" | "ring" | "willow" | "twotone";

const GOLD: Rgb[] = [
  [255, 207, 107],
  [255, 230, 179],
  [255, 246, 224],
  [255, 179, 71],
  [232, 240, 255],
];
const COLOR: Rgb[] = [
  [255, 75, 92],
  [61, 220, 132],
  [77, 163, 255],
  [181, 123, 255],
  [255, 207, 107],
  [255, 122, 198],
  [94, 240, 255],
];

/** Abstand zwischen Salven (s), Raketen je Salve, erste Salve, Größe. */
const PLAN: Record<FireworksMode, { gap: [number, number]; salvo: [number, number]; first: [number, number]; size: number }> = {
  off: { gap: [0, 0], salvo: [0, 0], first: [0, 0], size: 0 },
  countdown: { gap: [0, 0], salvo: [0, 0], first: [0, 0], size: 0 },
  calm: { gap: [40, 90], salvo: [1, 2], first: [3, 8], size: 0.9 },
  busy: { gap: [8, 18], salvo: [1, 3], first: [1, 3], size: 1 },
  finale: { gap: [0.35, 0.9], salvo: [1, 2], first: [0, 0.05], size: 1.12 },
  after: { gap: [5, 12], salvo: [1, 2], first: [1, 3], size: 1 },
  preview: { gap: [1.3, 2.1], salvo: [1, 1], first: [0.3, 0.6], size: 0.95 },
};

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  c: number; // Index in die Farbtabelle
  drag: number;
  g: number;
  trail: number[];
  tl: number;
  flicker: boolean;
};
type Rocket = { x0: number; y0: number; x1: number; y1: number; t: number; T: number; trail: number[]; kind: Kind; c: number; c2: number };
type Flash = { x: number; y: number; age: number; c: number; r: number };

export default function Fireworks({ style, mode }: { style: FireworksStyle; mode: FireworksMode }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<FireworksMode>(mode);
  const rescheduleRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    modeRef.current = mode;
    rescheduleRef.current?.();
  }, [mode]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const palette = style === "gold" ? GOLD : COLOR;
    const css = palette.map((c) => `rgb(${c[0]},${c[1]},${c[2]})`);
    const ROCKET = palette.length; // eigene Farbe für den Aufstieg
    css.push("rgb(255,214,160)");

    let W = 0;
    let H = 0;
    let U = 0;
    let scale = 1;
    const resize = () => {
      W = wrap.clientWidth;
      H = wrap.clientHeight;
      U = Math.min(W, H);
      const dpr = window.devicePixelRatio || 1;
      scale = Math.max(0.4, Math.min(dpr, 1.5, Math.sqrt(2.4e6 / Math.max(1, W * H))));
      canvas.width = Math.max(1, Math.round(W * scale));
      canvas.height = Math.max(1, Math.round(H * scale));
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    };
    resize();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(resize);
      ro.observe(wrap);
    } else window.addEventListener("resize", resize);

    // Weicher Lichtpunkt je Farbe, einmal vorgezeichnet: drawImage ist billig.
    const sprites = css.map((col, i) => {
      const s = document.createElement("canvas");
      s.width = s.height = 64;
      const g = s.getContext("2d");
      if (g) {
        const c = i < palette.length ? palette[i] : [255, 214, 160];
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},1)`);
        grad.addColorStop(0.22, `rgba(${c[0]},${c[1]},${c[2]},.38)`);
        grad.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
      }
      return s;
    });

    let rockets: Rocket[] = [];
    let parts: Particle[] = [];
    let flashes: Flash[] = [];
    let raf = 0;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let quality = 1;
    let slow = 0;
    const R = Math.random;
    const between = (a: number, b: number) => a + (b - a) * R();
    const anyColor = () => Math.floor(R() * palette.length);

    const pickKind = (): Kind => {
      const x = R();
      if (style === "gold") return x < 0.4 ? "willow" : x < 0.75 ? "peony" : x < 0.9 ? "ring" : "twotone";
      return x < 0.45 ? "peony" : x < 0.65 ? "ring" : x < 0.9 ? "twotone" : "willow";
    };

    const launch = (delay: number) => {
      const m = modeRef.current;
      const finale = m === "finale";
      const x0 = W * between(0.12, 0.88);
      const kind = pickKind();
      let c = anyColor();
      let c2 = anyColor();
      if (c2 === c) c2 = (c + 2) % palette.length;
      if (kind === "willow") c = 0; // Gold-Weide bleibt gold
      rockets.push({
        x0,
        y0: H + 0.02 * U,
        x1: x0 + U * between(-0.05, 0.05),
        y1: H * (finale ? between(0.08, 0.5) : between(0.12, 0.38)),
        t: -delay,
        T: m === "preview" ? between(0.75, 0.95) : between(1.0, 1.4),
        trail: [],
        kind,
        c,
        c2,
      });
    };

    const explode = (r: Rocket) => {
      const plan = PLAN[modeRef.current] ?? PLAN.calm;
      const small = U < 400 ? 0.6 : 1;
      const V = U * between(0.3, 0.4) * Math.max(0.8, plan.size);
      const base = r.kind === "ring" ? 56 : r.kind === "willow" ? 80 : 90;
      const n = Math.max(16, Math.round(base * Math.max(0.8, plan.size) * quality * small));
      const add = (vx: number, vy: number, c: number, life: number, drag: number, g: number, tl: number, flicker: boolean) =>
        parts.push({ x: r.x1, y: r.y1, vx, vy, age: 0, life, c, drag, g, trail: [], tl, flicker });
      if (r.kind === "ring") {
        const tilt = between(-0.5, 0.5);
        const ct = Math.cos(tilt);
        const st = Math.sin(tilt);
        for (let i = 0; i < n; i++) {
          const th = (i / n) * Math.PI * 2 + between(-0.02, 0.02);
          const ex = Math.cos(th) * V * 0.9;
          const ey = Math.sin(th) * V * 0.9 * 0.6;
          add(ex * ct - ey * st, ex * st + ey * ct, r.c, between(1.2, 1.5), 1.5, 0.15 * U, 3, false);
        }
      } else if (r.kind === "willow") {
        for (let i = 0; i < n; i++) {
          const th = R() * Math.PI * 2;
          const v = V * between(0.45, 0.75);
          add(Math.cos(th) * v, Math.sin(th) * v, r.c, between(2.6, 3.4), 2.4, 0.11 * U, 9, true);
        }
      } else {
        const inner = r.kind === "twotone" ? Math.round(n * 0.35) : 0;
        for (let i = 0; i < n; i++) {
          const th = R() * Math.PI * 2;
          const isInner = i < inner;
          const v = isInner ? V * between(0.35, 0.5) : V * (0.55 + 0.45 * Math.sqrt(R()));
          add(Math.cos(th) * v, Math.sin(th) * v, isInner ? r.c2 : r.c, between(1.3, 1.9), 1.5, 0.16 * U, 4, R() < 0.3);
        }
      }
      flashes.push({ x: r.x1, y: r.y1, age: 0, c: r.c, r: U * 0.16 });
    };

    const step = (dt: number) => {
      const next: Rocket[] = [];
      for (const r of rockets) {
        r.t += dt;
        if (r.t < 0) {
          next.push(r);
          continue;
        }
        if (r.t >= r.T) {
          explode(r);
          continue;
        }
        const k = 1 - Math.pow(1 - r.t / r.T, 2);
        const x = r.x0 + (r.x1 - r.x0) * k;
        const y = r.y0 + (r.y1 - r.y0) * k;
        r.trail.push(x, y);
        if (r.trail.length > 14) r.trail.splice(0, 2);
        next.push(r);
      }
      rockets = next;
      const alive: Particle[] = [];
      for (const p of parts) {
        p.age += dt;
        if (p.age >= p.life) continue;
        const k = Math.exp(-p.drag * dt);
        p.vx *= k;
        p.vy = p.vy * k + p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.trail.push(p.x, p.y);
        if (p.trail.length > p.tl * 2) p.trail.splice(0, 2);
        alive.push(p);
      }
      parts = alive;
      flashes = flashes.filter((f) => (f.age += dt) < 0.3);
    };

    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const lw = Math.max(1, U / 900) * 1.3;
      const glow = Math.max(4, U * 0.012);

      for (const f of flashes) {
        ctx.globalAlpha = 0.2 * (1 - f.age / 0.3);
        ctx.drawImage(sprites[f.c], f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }

      ctx.strokeStyle = css[ROCKET];
      ctx.lineWidth = lw;
      for (const r of rockets) {
        if (r.t < 0 || r.trail.length < 4) continue;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(r.trail[0], r.trail[1]);
        for (let i = 2; i < r.trail.length; i += 2) ctx.lineTo(r.trail[i], r.trail[i + 1]);
        ctx.stroke();
        const hx = r.trail[r.trail.length - 2];
        const hy = r.trail[r.trail.length - 1];
        ctx.globalAlpha = 0.8;
        ctx.drawImage(sprites[ROCKET], hx - glow, hy - glow, glow * 2, glow * 2);
      }

      let lastC = -1;
      for (const p of parts) {
        const q = 1 - p.age / p.life;
        let a = Math.pow(q, 1.3);
        if (p.flicker && q < 0.55 && R() < 0.45) a *= 0.2;
        if (a < 0.02 || p.trail.length < 4) continue;
        if (p.c !== lastC) {
          ctx.strokeStyle = css[p.c];
          lastC = p.c;
        }
        ctx.globalAlpha = a;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(p.trail[0], p.trail[1]);
        for (let i = 2; i < p.trail.length; i += 2) ctx.lineTo(p.trail[i], p.trail[i + 1]);
        ctx.stroke();
        ctx.globalAlpha = a * 0.5;
        ctx.drawImage(sprites[p.c], p.x - glow, p.y - glow, glow * 2, glow * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    let broken = false;
    const frame = (ts: number) => {
      raf = 0;
      if (broken) return;
      const dt = last ? Math.min(0.05, (ts - last) / 1000) : 1 / 60;
      last = ts;
      // Zu langsam? Die nächsten Explosionen bekommen weniger Funken.
      if (dt > 0.03) {
        if (++slow > 20) {
          quality = Math.max(0.35, quality * 0.8);
          slow = 0;
        }
      } else if (slow > 0) slow--;
      try {
        step(dt);
        draw();
      } catch (e) {
        // Ein alter Browser kann etwas nicht: dann eben kein Feuerwerk — die Ansicht läuft weiter.
        broken = true;
        if (timer) clearTimeout(timer);
        console.warn("[festive] fireworks switched off after an error", e);
        return;
      }
      if (rockets.length || parts.length || flashes.length) raf = requestAnimationFrame(frame);
      else {
        last = 0;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
    const ensureLoop = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const schedule = (first: boolean) => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (broken) return;
      const plan = PLAN[modeRef.current] ?? PLAN.off;
      if (!plan.salvo[1] || document.hidden) return;
      const [a, b] = first ? plan.first : plan.gap;
      timer = setTimeout(() => {
        const p = PLAN[modeRef.current] ?? PLAN.off;
        const n = Math.round(between(p.salvo[0], p.salvo[1]));
        for (let i = 0; i < n; i++) launch(i * between(0.15, 0.45));
        if (n) ensureLoop();
        schedule(false);
      }, between(a, b) * 1000);
    };
    rescheduleRef.current = () => schedule(true);
    schedule(true);

    const onVisibility = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
        timer = undefined;
        cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
        rockets = [];
        parts = [];
        flashes = [];
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      } else schedule(true);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      rescheduleRef.current = null;
      if (timer) clearTimeout(timer);
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", resize);
    };
  }, [style]);

  return (
    <div ref={wrapRef} data-festive-fireworks={mode} style={FILL}>
      <canvas ref={canvasRef} style={{ position: "absolute", left: 0, top: 0 }} />
    </div>
  );
}

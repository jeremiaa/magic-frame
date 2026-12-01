"use client";

// Gemeinsames für die Festtags-Effekte.
//
// Alles hier läuft auf dem Bildschirm, auch auf alten Geräten (Tizen-Browser
// der Küchen-TV, Fire-Tablets, Pi). Darum:
//  - Positionen als top/left/right/bottom statt `inset` (Chromium 76 kennt es nicht),
//  - Bewegung nur über transform und opacity — die laufen im Compositor und
//    kosten kein JavaScript pro Bild,
//  - nichts fängt Berührungen ab (pointer-events: none ganz oben).

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

export const FILL: CSSProperties = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  pointerEvents: "none",
  overflow: "hidden",
};

/** Kleinere Seite, auf 20 px gerundet: winzige Größenwechsel bauen nichts neu. */
export function unitOf(w: number, h: number): number {
  const m = Math.min(w, h);
  return m > 0 ? Math.max(20, Math.round(m / 20) * 20) : 0;
}

/** Misst einen Kasten. ResizeObserver, wo es ihn gibt (iOS 12 hat keinen). */
export function useBox<T extends HTMLElement>(): [RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const w = Math.round(el.clientWidth);
        const h = Math.round(el.clientHeight);
        setBox((p) => (p.w === w && p.h === h ? p : { w, h }));
      });
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => {
        ro.disconnect();
        cancelAnimationFrame(raf);
      };
    }
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(raf);
    };
  }, []);
  return [ref, box];
}

/** Fester Zufall (mulberry32): dieselbe Ansicht sieht nach jedem Neuladen gleich aus. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bewegung reduzieren (Bedienungshilfe des Geräts) — dann bleibt nur Stilles. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    // Safari < 14 kennt nur addListener.
    if (mq.addEventListener) mq.addEventListener("change", update);
    else mq.addListener(update);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", update);
      else mq.removeListener(update);
    };
  }, []);
  return reduced;
}

const CSS = `
@keyframes mff-twinkle { 0%, 100% { opacity: 1 } 50% { opacity: .42 } }
@keyframes mff-sparkle { 0%, 84%, 100% { opacity: 1 } 89% { opacity: .18 } 93% { opacity: 1 } 96% { opacity: .5 } }
@keyframes mff-glint { 0%, 100% { opacity: 0; transform: scale(.3) } 50% { opacity: 1; transform: scale(1) } }
@keyframes mff-count { 0% { opacity: 0; transform: scale(1.3) } 16% { opacity: 1; transform: scale(1) } 72% { opacity: 1; transform: scale(.97) } 100% { opacity: 0; transform: scale(.9) } }
@keyframes mff-greet { 0% { opacity: 0; transform: scale(.86) } 10% { opacity: 1; transform: scale(1) } 82% { opacity: 1; transform: scale(1.02) } 100% { opacity: 0; transform: scale(1.04) } }
@keyframes mff-fade-in { from { opacity: 0 } to { opacity: 1 } }
@media (prefers-reduced-motion: reduce) { .mff-anim, .mff-anim * { animation: none !important; } }
`;

/** Die Keyframes. Darf mehrfach im Dokument stehen — gleiche Namen, gleicher Inhalt. */
export function FestiveStyles() {
  return <style dangerouslySetInnerHTML={{ __html: CSS }} />;
}

/** Gedämpfter Farbton als "r,g,b" mit Faktor (für Schatten im Glas). */
export function shade(rgb: string, f: number): string {
  return rgb
    .split(",")
    .map((c) => Math.max(0, Math.min(255, Math.round(Number(c) * f))))
    .join(",");
}

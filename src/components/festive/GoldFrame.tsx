"use client";

// Goldrand: zwei feine Linien rund um den Bildschirm, ein kleiner Stern in jeder
// Ecke, und ein Lichtpunkt, der langsam um den Rahmen wandert. Ruhig genug für
// den ganzen Dezember, festlich genug für Silvester.

import { useId } from "react";
import { FILL, unitOf, useBox } from "./shared";

export default function GoldFrame({ animate }: { animate: boolean }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const gid = `mff-gold-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { w, h } = box;
  const u = unitOf(w, h);
  const i1 = Math.round(0.012 * u);
  const i2 = i1 + Math.max(3, Math.round(0.007 * u));
  const rx1 = 0.018 * u;
  const rx2 = Math.max(0, rx1 - (i2 - i1));
  const sw1 = Math.max(1, 0.0022 * u);
  const sw2 = Math.max(0.6, 0.0011 * u);
  const star = Math.max(5, 0.011 * u);
  const glint = Math.max(14, 0.05 * u);
  // Eigene Keyframes je Größe: der Lichtpunkt läuft genau auf der äußeren Linie.
  const key = `mff-goldrun-${w}x${h}`;
  const per = 2 * (w - 2 * i1) + 2 * (h - 2 * i1);
  const f1 = per > 0 ? ((w - 2 * i1) / per) * 100 : 25;
  const f2 = per > 0 ? f1 + ((h - 2 * i1) / per) * 100 : 50;
  const f3 = per > 0 ? f2 + f1 : 75;
  const kf =
    `@keyframes ${key} {` +
    `0% { transform: translate3d(${i1}px,${i1}px,0) }` +
    `${f1.toFixed(3)}% { transform: translate3d(${w - i1}px,${i1}px,0) }` +
    `${f2.toFixed(3)}% { transform: translate3d(${w - i1}px,${h - i1}px,0) }` +
    `${f3.toFixed(3)}% { transform: translate3d(${i1}px,${h - i1}px,0) }` +
    `100% { transform: translate3d(${i1}px,${i1}px,0) } }`;

  const corners = [
    [i1 + (i2 - i1) / 2, i1 + (i2 - i1) / 2],
    [w - i1 - (i2 - i1) / 2, i1 + (i2 - i1) / 2],
    [i1 + (i2 - i1) / 2, h - i1 - (i2 - i1) / 2],
    [w - i1 - (i2 - i1) / 2, h - i1 - (i2 - i1) / 2],
  ];

  return (
    <div ref={ref} className="mff-anim" data-festive-frame="gold" style={FILL}>
      {u > 0 && (
        <>
          <svg width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }}>
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#8a6a2e" />
                <stop offset="0.22" stopColor="#f6dc8f" />
                <stop offset="0.45" stopColor="#b8862f" />
                <stop offset="0.7" stopColor="#f3d27a" />
                <stop offset="1" stopColor="#8a6a2e" />
              </linearGradient>
            </defs>
            <rect
              x={i1}
              y={i1}
              width={w - 2 * i1}
              height={h - 2 * i1}
              rx={rx1}
              fill="none"
              stroke="rgba(255,214,140,.22)"
              strokeWidth={sw1 * 4}
            />
            <rect x={i1} y={i1} width={w - 2 * i1} height={h - 2 * i1} rx={rx1} fill="none" stroke={`url(#${gid})`} strokeWidth={sw1} />
            <rect
              x={i2}
              y={i2}
              width={w - 2 * i2}
              height={h - 2 * i2}
              rx={rx2}
              fill="none"
              stroke={`url(#${gid})`}
              strokeWidth={sw2}
              opacity={0.6}
            />
            {corners.map(([cx, cy], i) => (
              <path
                key={i}
                transform={`translate(${cx.toFixed(1)},${cy.toFixed(1)})`}
                d={`M0 ${-star}L${star * 0.28} ${-star * 0.28}L${star} 0L${star * 0.28} ${star * 0.28}L0 ${star}L${-star * 0.28} ${star * 0.28}L${-star} 0L${-star * 0.28} ${-star * 0.28}Z`}
                fill={`url(#${gid})`}
              />
            ))}
          </svg>
          {animate && (
            <>
              <style dangerouslySetInnerHTML={{ __html: kf }} />
              {[0, 0.5].map((off) => (
                <div
                  key={off}
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: 0,
                    height: 0,
                    animation: `${key} 26s linear ${(-26 * off).toFixed(1)}s infinite`,
                    willChange: "transform",
                  }}
                >
                  <div
                    style={{
                      position: "absolute",
                      left: -glint / 2,
                      top: -glint / 2,
                      width: glint,
                      height: glint,
                      borderRadius: "50%",
                      background:
                        "radial-gradient(circle, rgba(255,250,230,.95) 0%, rgba(255,222,150,.5) 14%, rgba(255,210,130,0) 55%)",
                    }}
                  />
                </div>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}

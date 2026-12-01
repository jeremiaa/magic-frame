"use client";

// Die letzten zehn Sekunden des Jahres, groß und ruhig in der Mitte — und um
// Mitternacht die neue Jahreszahl mit einem Gruß. Steht zwölf Sekunden, dann
// gehört der Bildschirm wieder den Kacheln (und dem Feuerwerk).

import type { CSSProperties } from "react";
import { useT } from "@/lib/i18n/LocaleProvider";
import { GREETING_MS } from "@/lib/festive/schedule";
import { FILL, unitOf, useBox } from "./shared";

export default function Countdown({ number, greetAge, year }: { number: number; greetAge: number; year: number }) {
  const t = useT();
  const [ref, box] = useBox<HTMLDivElement>();
  const u = unitOf(box.w, box.h);
  const center: CSSProperties = {
    ...FILL,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    fontFamily: "var(--font-geist-sans), system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  };
  return (
    <div ref={ref} className="mff-anim" data-festive-countdown={number > 0 ? number : "greeting"} style={FILL}>
      {u > 0 && (
        <>
          <div
            style={{
              ...FILL,
              background: "radial-gradient(circle at 50% 50%, rgba(0,0,0,.32) 0%, rgba(0,0,0,.12) 30%, rgba(0,0,0,0) 58%)",
              animation: "mff-fade-in .6s ease-out both",
            }}
          />
          {number > 0 ? (
            <div key={number} style={{ ...center, animation: "mff-count 1s ease-out both" }}>
              <div
                style={{
                  fontSize: Math.round(0.26 * u),
                  fontWeight: 200,
                  lineHeight: 1,
                  color: "#fff",
                  letterSpacing: "-0.02em",
                  fontVariantNumeric: "tabular-nums",
                  textShadow: "0 0 .06em rgba(255,255,255,.55), 0 0 .3em rgba(255,200,120,.35)",
                }}
              >
                {number}
              </div>
            </div>
          ) : greetAge >= 0 ? (
            <div
              key="greeting"
              style={{
                ...center,
                animation: `mff-greet ${GREETING_MS / 1000}s ease-out ${(-greetAge / 1000).toFixed(2)}s both`,
              }}
            >
              <div
                style={{
                  fontSize: Math.round(0.19 * u),
                  fontWeight: 200,
                  lineHeight: 1,
                  color: "#f7d58b",
                  letterSpacing: "0.04em",
                  textShadow: "0 0 .05em rgba(255,236,190,.7), 0 0 .28em rgba(255,190,90,.45)",
                }}
              >
                {year}
              </div>
              <div
                style={{
                  marginTop: Math.round(0.03 * u),
                  fontSize: Math.max(12, Math.round(0.048 * u)),
                  fontWeight: 300,
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  color: "rgba(255,255,255,.92)",
                  textShadow: "0 0 .4em rgba(0,0,0,.5)",
                }}
              >
                {t("Frohes neues Jahr")}
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

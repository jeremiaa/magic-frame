"use client";

import { useEffect, useState } from "react";

/** So lange bleibt das vorige Bild höchstens darunter liegen. */
const KEEP_MS = 10_000;

/**
 * Die weiche, gezoomte Kopie, die hinter einem eingepassten Bild die Balken füllt.
 *
 * Ein <div> mit Hintergrundbild statt eines <img>, und die Unschärfe aus einer
 * eigenen CSS-Klasse statt aus Tailwind (#157): Manche alten Android-WebViews
 * malen ein unscharfes <img> schwarz. Und älteres Chromium verwirft die Filter
 * von Tailwind 4 ganz, dort war die Kopie scharf (gemessen mit Chromium 106).
 *
 * Ein <img> zeigt das alte Bild, bis das neue geladen ist, ein Hintergrundbild
 * nicht. Bei einer langsamen Quelle wären die Balken so lange schwarz. Deshalb
 * bleibt das vorige Bild darunter liegen, bis das neue es verdeckt.
 */
export default function BlurFill({ url }: { url: string }) {
  const [layers, setLayers] = useState<string[]>([url]);
  const top = layers[layers.length - 1];
  if (top !== url) setLayers([top, url]);

  useEffect(() => {
    if (layers.length < 2) return;
    const id = setTimeout(() => setLayers((l) => l.slice(-1)), KEEP_MS);
    return () => clearTimeout(id);
  }, [layers]);

  return (
    <>
      {layers.map((u) => (
        <div
          key={u}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full mf-blur-fill"
          // JSON.stringify statt "…" von Hand: So überlebt auch eine Adresse, in
          // der selbst ein Anführungszeichen steht.
          style={{ backgroundImage: `url(${JSON.stringify(u)})` }}
        />
      ))}
    </>
  );
}

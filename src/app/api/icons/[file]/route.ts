import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

// Icon data for displays, in the shape of the Iconify API:
//
//   GET /api/icons/mdi.json?icons=lightbulb,home-outline
//
// A display asks here first and only then api.iconify.design (see
// src/components/widgets/WidgetIcon.tsx). MDI and Lucide ship with Magic Frame,
// so their icons show on a wall panel without internet, even when the server
// has none either (#148). Icons from other sets, and MDI or Lucide icons newer
// than the ones shipped, the server fetches from Iconify once and keeps.
//
// Open without a login like everything else a display loads: the data is the
// same for every installation and says nothing about this one. Through the
// tunnel it needs a login, as it is not on the gate's list (server-tunnel.js).

type IconData = {
  body: string;
  width?: number;
  height?: number;
  left?: number;
  top?: number;
  rotate?: number;
  hFlip?: boolean;
  vFlip?: boolean;
  hidden?: boolean;
};
type AliasData = Omit<IconData, "body"> & { parent: string };
type IconSet = {
  prefix: string;
  icons: Record<string, IconData>;
  aliases?: Record<string, AliasData>;
  width?: number;
  height?: number;
  left?: number;
  top?: number;
  not_found?: string[];
};

const SHIPPED: Record<string, string> = {
  mdi: "node_modules/@iconify-json/mdi/icons.json",
  lucide: "node_modules/@iconify-json/lucide/icons.json",
};
const ICONIFY = "https://api.iconify.design";
const PREFIX = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_NAMES = 100;
// Iconify has no icon of that name: ask again after an hour.
const MISSING_TTL = 60 * 60 * 1000;
// Iconify could not be reached: leave it alone for a minute.
const OFFLINE_PAUSE = 60 * 1000;
// Icons kept from Iconify, all sets together. Past this, start over.
const MAX_FETCHED = 5000;

const shipped = new Map<string, IconSet | null>();
const fetched = new Map<string, IconSet>();
let fetchedCount = 0;
const missingSince = new Map<string, number>();
let offlineUntil = 0;

function shippedSet(prefix: string): IconSet | null {
  if (!SHIPPED[prefix]) return null;
  if (shipped.has(prefix)) return shipped.get(prefix) ?? null;
  let set: IconSet | null = null;
  try {
    set = JSON.parse(readFileSync(path.join(process.cwd(), SHIPPED[prefix]), "utf8"));
  } catch (err) {
    console.error(`Icons: could not read the shipped ${prefix} set`, err);
  }
  shipped.set(prefix, set);
  return set;
}

/** The icon with its size written out, so it no longer leans on its set's defaults. */
function sized(icon: IconData, set: IconSet): IconData {
  const out: IconData = {
    ...icon,
    width: icon.width ?? set.width ?? 16,
    height: icon.height ?? set.height ?? 16,
  };
  const left = icon.left ?? set.left;
  const top = icon.top ?? set.top;
  if (left) out.left = left;
  if (top) out.top = top;
  return out;
}

/** Copies a name from `set` into `out`; for an alias also the icon it points to. */
function take(set: IconSet, name: string, out: IconSet, depth = 0): boolean {
  if (out.icons[name] || out.aliases?.[name]) return true;
  const icon = set.icons[name];
  if (icon) {
    out.icons[name] = sized(icon, set);
    return true;
  }
  const alias = set.aliases?.[name];
  if (alias && depth < 5 && take(set, alias.parent, out, depth + 1)) {
    (out.aliases ??= {})[name] = alias;
    return true;
  }
  return false;
}

const knownMissing = (prefix: string, name: string) =>
  (missingSince.get(`${prefix}:${name}`) ?? -Infinity) + MISSING_TTL > Date.now();

/** Asks Iconify for what is not here yet and keeps the answer. */
async function fromIconify(prefix: string, names: string[]): Promise<void> {
  const ask = names.filter((n) => !knownMissing(prefix, n));
  if (!ask.length || Date.now() < offlineUntil) return;
  let data: IconSet | null = null;
  try {
    const res = await fetch(`${ICONIFY}/${prefix}.json?icons=${ask.join(",")}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (res.status === 404) data = { prefix, icons: {}, not_found: ask };
    else if (res.ok) data = await res.json();
  } catch {
    // No internet on the server, or Iconify is down.
  }
  if (!data || data.prefix !== prefix || typeof data.icons !== "object") {
    offlineUntil = Date.now() + OFFLINE_PAUSE;
    return;
  }
  if (fetchedCount > MAX_FETCHED) {
    fetched.clear();
    fetchedCount = 0;
  }
  const keep = fetched.get(prefix) ?? { prefix, icons: {} };
  fetched.set(prefix, keep);
  for (const name of ask) {
    const before = Object.keys(keep.icons).length;
    if (take(data, name, keep)) {
      fetchedCount += Object.keys(keep.icons).length - before;
    } else {
      if (missingSince.size > MAX_FETCHED) missingSince.clear();
      missingSince.set(`${prefix}:${name}`, Date.now());
    }
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const prefix = PREFIX.exec((await params).file)?.[1];
  const names = [...new Set((req.nextUrl.searchParams.get("icons") ?? "").split(","))].filter(Boolean);
  if (!prefix || !names.length || names.length > MAX_NAMES || !names.every((n) => NAME.test(n))) {
    // 400, not 404: Iconify reads a 404 as "no such icons" and would stop there.
    return new Response(null, { status: 400 });
  }

  const out: IconSet = { prefix, icons: {} };
  const local = shippedSet(prefix);
  const collect = () =>
    names.filter((name) => {
      if (local && take(local, name, out)) return false;
      const kept = fetched.get(prefix);
      return !(kept && take(kept, name, out));
    });

  let left = collect();
  if (left.length) {
    await fromIconify(prefix, left);
    left = collect();
  }
  const unsure = left.filter((name) => !knownMissing(prefix, name));
  if (left.length === names.length && unsure.length) {
    // Nothing here, and Iconify could not be asked: the display then asks
    // Iconify itself, as it always did — it may have internet where the
    // server has none.
    return new Response(null, { status: 503 });
  }
  if (left.length) out.not_found = left;
  return Response.json(out, {
    headers: { "Cache-Control": left.length ? "no-store" : "public, max-age=86400" },
  });
}

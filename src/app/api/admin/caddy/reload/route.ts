import { NextResponse } from "next/server";
import {
  verifyAdmin,
  ForbiddenError,
  forbiddenResponse,
  UnauthorizedError,
  unauthorizedResponse,
} from "@/lib/auth/dal";
import { getCaddyConfig } from "@/lib/caddy/store";
import { generateCaddyfile } from "@/lib/caddy/generate";
import { writeAndReload, caddyAbsent, CADDY_ABSENT_ERROR } from "@/lib/caddy/admin";
import { isAddonMode } from "@/lib/runtime/addon";

export const dynamic = "force-dynamic";

/** Erzwingt einen Reload mit der aktuellen Config (z. B. nach DDNS-Token-Update). */
export async function POST() {
  try {
    await verifyAdmin();
    if (isAddonMode()) {
      return NextResponse.json(
        { error: "Im Home-Assistant-Add-on übernimmt der Supervisor Proxy und HTTPS." },
        { status: 400 },
      );
    }
    if (await caddyAbsent()) {
      return NextResponse.json({ error: CADDY_ABSENT_ERROR }, { status: 400 });
    }
    const cfg = await getCaddyConfig();
    const { caddyfile, warnings } = await generateCaddyfile(cfg);
    const r = await writeAndReload(caddyfile);
    return NextResponse.json({ ...r, warnings });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return unauthorizedResponse();
    if (err instanceof ForbiddenError) return forbiddenResponse();
    return NextResponse.json({ error: err?.message || "failed" }, { status: 500 });
  }
}

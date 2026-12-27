import { NextRequest, NextResponse } from "next/server";
import { isInternal } from "@/lib/auth/internal";
import { runDdnsTick } from "@/lib/ddns/runner";

export const dynamic = "force-dynamic";

/** Der Takt von server.js, jede Minute. Von aussen nicht auszulösen, siehe isInternal. */
export async function POST(req: NextRequest) {
  if (!isInternal(req.headers)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  try {
    return NextResponse.json(await runDdnsTick());
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "failed" }, { status: 500 });
  }
}

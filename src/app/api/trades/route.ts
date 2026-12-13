import { NextRequest, NextResponse } from "next/server";
import { getTrades, isSolanaAddress } from "@/lib/geckoterminal";

export const dynamic = "force-dynamic";

// Latest trades in one trading pool: /api/trades?pool=...
export async function GET(request: NextRequest) {
  const pool = new URL(request.url).searchParams.get("pool");
  if (!isSolanaAddress(pool)) {
    return NextResponse.json({ error: "Invalid pool address" }, { status: 400 });
  }
  const trades = await getTrades(pool, 20);
  return NextResponse.json({ pool, trades }, { headers: { "Cache-Control": "no-store" } });
}

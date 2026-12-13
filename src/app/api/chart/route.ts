import { NextRequest, NextResponse } from "next/server";
import { getCandles, isSolanaAddress, TIMEFRAMES, type Timeframe } from "@/lib/geckoterminal";

export const dynamic = "force-dynamic";

// Price candles for one trading pool: /api/chart?pool=...&tf=5m
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const pool = searchParams.get("pool");
  const tf = (searchParams.get("tf") ?? "5m") as Timeframe;
  const limit = Number(searchParams.get("limit")) || undefined;

  if (!isSolanaAddress(pool)) {
    return NextResponse.json({ error: "Invalid pool address" }, { status: 400 });
  }
  if (!(tf in TIMEFRAMES)) {
    return NextResponse.json({ error: "Invalid timeframe" }, { status: 400 });
  }

  const candles = await getCandles(pool, tf, limit);
  return NextResponse.json({ pool, tf, candles }, { headers: { "Cache-Control": "no-store" } });
}

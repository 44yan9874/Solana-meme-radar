import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getTokenInfo } from "@/lib/tokenInfo";
import { isOffensiveName } from "@/lib/nameFilter";

// Every coin the liquidity collector is watching, with its pool size now
// compared with ~1 hour and ~6 hours ago. Built from liquidity_snapshots.

export const dynamic = "force-dynamic";

const MIN = 60_000;
const HOUR = 60 * MIN;
const PAGE = 1000;
const MAX_PAGES = 10;

type Snap = { token_address: string; liquidity_usd: number | string; recorded_at: string };

// The snapshot closest to a moment in time, if one is near enough.
function closest(list: Snap[], at: number, within: number) {
  let best: Snap | null = null;
  let gap = Infinity;
  for (const s of list) {
    const d = Math.abs(new Date(s.recorded_at).getTime() - at);
    if (d < gap) {
      gap = d;
      best = s;
    }
  }
  return best && gap <= within ? Number(best.liquidity_usd) : null;
}

const change = (now: number | null, before: number | null) =>
  now !== null && before !== null && before > 0 ? Number((((now - before) / before) * 100).toFixed(1)) : null;

export async function GET() {
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });

  const since = new Date(Date.now() - 6.5 * HOUR).toISOString();
  const snaps: Snap[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabase
      .from("liquidity_snapshots")
      .select("token_address, liquidity_usd, recorded_at")
      .gte("recorded_at", since)
      .order("recorded_at", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) return NextResponse.json({ error: "Liquidity data unavailable" }, { status: 500 });
    snaps.push(...((data ?? []) as Snap[]));
    if (!data || data.length < PAGE) break;
  }

  const byToken = new Map<string, Snap[]>();
  for (const s of snaps) byToken.set(s.token_address, [...(byToken.get(s.token_address) ?? []), s]);

  const now = Date.now();
  const rows = [...byToken.entries()]
    .map(([address, list]) => {
      // list is newest first
      const latest = list[0];
      const latestAt = new Date(latest.recorded_at).getTime();
      const liquidityNow = Number(latest.liquidity_usd);
      const liquidity1h = closest(list, now - HOUR, 20 * MIN);
      const liquidity6h = closest(list, now - 6 * HOUR, 45 * MIN);
      const oldest = list[list.length - 1];
      return {
        address,
        liquidityNow,
        updatedAt: latest.recorded_at,
        stale: now - latestAt > 30 * MIN,
        change1h: change(liquidityNow, liquidity1h),
        change6h: change(liquidityNow, liquidity6h),
        trackedSince: oldest.recorded_at,
        // newest first, for a small trend line (oldest -> newest)
        trend: list
          .slice(0, 72)
          .reverse()
          .map((s) => Number(s.liquidity_usd)),
      };
    })
    // Only coins still being watched.
    .filter((r) => !r.stale);

  const info = await getTokenInfo(rows.slice(0, 120).map((r) => r.address));
  const result = rows.map((r) => {
    const i = info.get(r.address);
    return {
      ...r,
      name: i?.name ?? null,
      symbol: i?.symbol ?? null,
      imageUrl: i?.imageUrl ?? null,
      marketCap: i?.marketCap ?? null,
      priceChange1h: i?.change1h ?? null,
      dexUrl: i?.dexUrl ?? `https://dexscreener.com/solana/${r.address}`,
      offensiveName: isOffensiveName(i?.name, i?.symbol),
    };
  });

  return NextResponse.json({ coins: result, snapshots: snaps.length });
}

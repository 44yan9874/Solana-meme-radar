import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

// Counts, recent alerts and data-source health for the dashboard.
// All numbers come from our own Supabase tables, plus the SOL price.

export const dynamic = "force-dynamic";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const HOUR = 60 * 60 * 1000;

type SolPair = {
  chainId?: string;
  pairAddress?: string;
  baseToken?: { address?: string };
  priceUsd?: string;
  priceChange?: { h24?: number };
  liquidity?: { usd?: number };
};

async function latestTime(table: string, column: string, filter?: [string, string]) {
  if (!supabase) return null;
  let query = supabase.from(table).select(column).order(column, { ascending: false }).limit(1);
  if (filter) query = query.not(filter[0], "is", filter[1]);
  const { data } = await query.maybeSingle();
  const row = data as Record<string, string> | null;
  return row?.[column] ?? null;
}

async function countSince(table: string, column: string, sinceMs: number, status?: string) {
  if (!supabase) return null;
  let query = supabase
    .from(table)
    .select("*", { count: "exact", head: true })
    .gte(column, new Date(Date.now() - sinceMs).toISOString());
  if (status) query = query.eq("status", status);
  const { count } = await query;
  return count ?? null;
}

async function getSolPrice() {
  try {
    const response = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${SOL_MINT}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const pairs = (await response.json()) as SolPair[];
    const best = pairs
      .filter((p) => p.chainId === "solana" && p.baseToken?.address === SOL_MINT && p.priceUsd)
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
    if (!best) return null;
    return {
      priceUsd: Number(best.priceUsd),
      change24h: best.priceChange?.h24 ?? null,
      pool: best.pairAddress ?? null,
    };
  } catch {
    return null;
  }
}

function isRecent(iso: string | null, minutes: number) {
  return !!iso && Date.now() - new Date(iso).getTime() < minutes * 60_000;
}

export async function GET() {
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
  }

  // New launches per hour for the last 12 hours (oldest first).
  const hourlyLaunches = Promise.all(
    Array.from({ length: 12 }, (_, i) => {
      const from = new Date(Date.now() - (12 - i) * HOUR).toISOString();
      const to = new Date(Date.now() - (11 - i) * HOUR).toISOString();
      return supabase!
        .from("launches")
        .select("*", { count: "exact", head: true })
        .gte("created_at", from)
        .lt("created_at", to)
        .then(({ count }) => count ?? 0);
    })
  );

  // Recent background radar runs (newest first from the database).
  const runs = supabase
    .from("radar_runs")
    .select("ran_at, checked, passed, high_count")
    .order("ran_at", { ascending: false })
    .limit(36);

  const [
    launchesLastHour,
    launches24h,
    graduated24h,
    alerts24h,
    alertsResult,
    lastLaunch,
    lastLiquidity,
    lastXCheck,
    sol,
  ] = await Promise.all([
    countSince("launches", "created_at", HOUR),
    countSince("launches", "created_at", 24 * HOUR),
    countSince("launches", "graduated_at", 24 * HOUR, "GRADUATED"),
    countSince("radar_alerts", "alerted_at", 24 * HOUR),
    supabase
      .from("radar_alerts")
      .select("token_address, symbol, score, alerted_at")
      .order("alerted_at", { ascending: false })
      .limit(30),
    latestTime("launches", "created_at"),
    latestTime("liquidity_snapshots", "recorded_at"),
    latestTime("social_snapshots", "recorded_at", ["tier", "null"]),
    getSolPrice(),
  ]);
  const earlyAlerts = supabase
    .from("early_alerts")
    .select("token_address, symbol, first_score, first_seen_at")
    .order("first_seen_at", { ascending: false })
    .limit(30);
  // Coins the rug check stopped in the last 24 hours (needs supabase/rug_blocks.sql).
  const rugBlocksQuery = supabase
    .from("rug_blocks")
    .select("token_address, symbol, alert_kind, reasons, blocked_at")
    .gte("blocked_at", new Date(Date.now() - 24 * HOUR).toISOString())
    .order("blocked_at", { ascending: false })
    .limit(30);
  const [launchesPerHour, runsResult, earlyResult, rugBlocksResult] = await Promise.all([
    hourlyLaunches,
    runs,
    earlyAlerts,
    rugBlocksQuery,
  ]);
  const rugBlocks = rugBlocksResult.error
    ? null
    : (rugBlocksResult.data ?? []).map((b) => ({
        token_address: b.token_address,
        symbol: b.symbol,
        kind: b.alert_kind,
        reasons: b.reasons ?? [],
        blocked_at: b.blocked_at,
      }));
  // Main (🟢) and early (🟡) alerts together, newest first.
  const allAlerts = [
    ...(alertsResult.data ?? []).map((a) => ({ ...a, kind: "confirmed" as const })),
    ...(earlyResult.data ?? []).map((a) => ({
      token_address: a.token_address,
      symbol: a.symbol,
      score: a.first_score,
      alerted_at: a.first_seen_at,
      kind: "early" as const,
    })),
  ]
    .sort((a, b) => Date.parse(b.alerted_at) - Date.parse(a.alerted_at))
    .slice(0, 40);
  const runList = [...(runsResult.data ?? [])].reverse();

  return NextResponse.json({
    launchesLastHour,
    launches24h,
    graduated24h,
    alerts24h,
    recentAlerts: allAlerts,
    rugBlocks,
    sources: {
      pumpfun: lastLaunch,
      liquidity: lastLiquidity,
      x: lastXCheck,
      telegram: alertsResult.data?.[0]?.alerted_at ?? null,
    },
    history: {
      launchesPerHour,
      checked: runList.map((r) => r.checked),
      passed: runList.map((r) => r.passed),
      high: runList.map((r) => r.high_count),
    },
    online: {
      pumpfun: isRecent(lastLaunch, 15),
      liquidity: isRecent(lastLiquidity, 15),
      x: isRecent(lastXCheck, 24 * 60),
    },
    sol,
  });
}

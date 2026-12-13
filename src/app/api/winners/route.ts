import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getTokenInfo } from "@/lib/tokenInfo";
import { isOffensiveName } from "@/lib/nameFilter";

// 🏆 Results: every SMR alert, how many went 2x / 3x / 5x / 10x after the
// alert, and the full history of the ones that went 3x or more.
// All-time, honest: the stats include every alert, not just winners.

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

const n = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

// Best multiple after the alert: the follow-up checker's minute-by-minute
// peak, or the results tracker's candle-based peak, whichever is higher.
function bestMultiple(r: Row) {
  const fromPeak = n(r.peak_multiple);
  const fromPct = n(r.peak_pct) !== null ? 1 + (n(r.peak_pct) as number) / 100 : null;
  const best = Math.max(fromPeak ?? 0, fromPct ?? 0);
  return best > 0 ? best : null;
}

export async function GET() {
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });

  const [early, main] = await Promise.all([
    supabase.from("early_alerts").select("*").order("first_seen_at", { ascending: false }).limit(5000),
    supabase
      .from("radar_results")
      .select("*")
      .eq("alerted", true)
      .order("first_seen_at", { ascending: false })
      .limit(5000),
  ]);
  if (early.error && main.error) {
    return NextResponse.json({ error: "Results unavailable" }, { status: 500 });
  }

  const now = Date.now();
  const alerts = [
    ...((early.data ?? []) as Row[]).map((r) => ({ r, kind: "early" as const })),
    ...((main.data ?? []) as Row[]).map((r) => ({ r, kind: "main" as const })),
  ].map(({ r, kind }) => {
    const best = bestMultiple(r);
    const alertedAt = String(r.first_seen_at);
    const peakAt = (r.peak_at as string | null) ?? (r.hit_3x_at as string | null) ?? null;
    return {
      address: String(r.token_address),
      symbol: (r.symbol as string | null) ?? null,
      name: (r.name as string | null) ?? null,
      kind,
      alertedAt,
      score: n(r.first_score),
      ageAtAlert: n(r.age_minutes),
      marketCapAtAlert: n(r.market_cap_at_first),
      priceAtAlert: n(r.price_at_first),
      bestMultiple: best,
      minutesToPeak: peakAt ? Math.max(0, Math.round((Date.parse(peakAt) - Date.parse(alertedAt)) / 60_000)) : null,
      rugged: !!r.rugged,
      // Only alerts at least an hour old are counted in the stats.
      measured: now - Date.parse(alertedAt) >= 60 * 60_000,
    };
  });

  const measured = alerts.filter((a) => a.measured);
  const share = (min: number) =>
    measured.length ? measured.filter((a) => (a.bestMultiple ?? 0) >= min).length / measured.length : null;
  const bests = measured.map((a) => a.bestMultiple ?? 1).sort((a, b) => a - b);
  const median = bests.length ? bests[Math.floor(bests.length / 2)] : null;

  const winners = alerts
    .filter((a) => (a.bestMultiple ?? 0) >= 3)
    .sort((a, b) => Date.parse(b.alertedAt) - Date.parse(a.alertedAt));

  // Where the winners are now, plus logos.
  const info = await getTokenInfo(winners.slice(0, 120).map((w) => w.address));
  const withNow = winners.map((w) => {
    const i = info.get(w.address);
    return {
      ...w,
      name: w.name ?? i?.name ?? null,
      symbol: w.symbol ?? i?.symbol ?? null,
      imageUrl: i?.imageUrl ?? null,
      dexUrl: i?.dexUrl ?? `https://dexscreener.com/solana/${w.address}`,
      nowMultiple: i?.priceUsd && w.priceAtAlert ? Number((i.priceUsd / w.priceAtAlert).toFixed(2)) : null,
      offensiveName: isOffensiveName(w.name ?? i?.name, w.symbol ?? i?.symbol),
    };
  });

  return NextResponse.json({
    stats: {
      alerts: alerts.length,
      measured: measured.length,
      earlyAlerts: alerts.filter((a) => a.kind === "early").length,
      mainAlerts: alerts.filter((a) => a.kind === "main").length,
      hit2x: share(2),
      hit3x: share(3),
      hit5x: share(5),
      hit10x: share(10),
      medianBest: median,
      rugged: measured.length ? measured.filter((a) => a.rugged).length / measured.length : null,
      since: alerts.length ? alerts.reduce((m, a) => (a.alertedAt < m ? a.alertedAt : m), alerts[0].alertedAt) : null,
    },
    winners: withNow,
  });
}

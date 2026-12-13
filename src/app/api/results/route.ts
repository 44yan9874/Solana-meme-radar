import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

// How coins did after the radar scored them (from the radar_results table).

export const dynamic = "force-dynamic";

const DAYS = 7;

type Row = {
  token_address: string;
  symbol: string | null;
  name: string | null;
  first_seen_at: string;
  first_score: number | null;
  max_score?: number | null;
  alerted?: boolean;
  price_at_first: string | number | null;
  market_cap_at_first: string | number | null;
  liquidity_at_first: string | number | null;
  change_1h: string | number | null;
  change_6h: string | number | null;
  change_24h: string | number | null;
  peak_pct: string | number | null;
  low_pct: string | number | null;
  liquidity_now: string | number | null;
  rugged: boolean;
  hit_2x_at?: string | null;
  hit_3x_at?: string | null;
  hit_5x_at?: string | null;
};

const n = (v: unknown) => {
  if (v === null || v === undefined) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

function median(values: number[]) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function summarise(rows: ReturnType<typeof clean>[]) {
  const window = (key: "change1h" | "change6h" | "change24h") => {
    const values = rows.map((r) => r[key]).filter((v): v is number => v !== null);
    return {
      count: values.length,
      upShare: values.length ? values.filter((v) => v > 0).length / values.length : null,
      // "2x or more" at that point in time
      doubledShare: values.length ? values.filter((v) => v >= 100).length / values.length : null,
      median: median(values),
    };
  };
  const peaks = rows.map((r) => r.peakPct).filter((v): v is number => v !== null);
  // Only coins we've checked at least once can count towards hit rates.
  const checked = rows.filter((r) => r.change1h !== null || r.peakPct !== null || r.rugged);
  const hitShare = (key: "hit2xAt" | "hit3xAt" | "hit5xAt") =>
    checked.length ? checked.filter((r) => r[key]).length / checked.length : null;
  return {
    coins: rows.length,
    after1h: window("change1h"),
    after6h: window("change6h"),
    after24h: window("change24h"),
    medianPeak: median(peaks),
    // Reached +50% at some point after being spotted
    hit50Share: peaks.length ? peaks.filter((v) => v >= 50).length / peaks.length : null,
    rugShare: rows.length ? rows.filter((r) => r.rugged).length / rows.length : null,
    hit2xShare: hitShare("hit2xAt"),
    hit3xShare: hitShare("hit3xAt"),
    hit5xShare: hitShare("hit5xAt"),
    hit3xCount: checked.filter((r) => r.hit3xAt).length,
    checkedCount: checked.length,
    // Went 3x without rugging first is what we're after.
    rugBefore3xShare: checked.length
      ? checked.filter((r) => r.rugged && !r.hit3xAt).length / checked.length
      : null,
  };
}

function clean(r: Row) {
  return {
    address: r.token_address,
    symbol: r.symbol,
    name: r.name,
    firstSeenAt: r.first_seen_at,
    score: r.first_score,
    maxScore: r.max_score ?? r.first_score,
    alerted: r.alerted ?? true,
    marketCapAtFirst: n(r.market_cap_at_first),
    liquidityAtFirst: n(r.liquidity_at_first),
    change1h: n(r.change_1h),
    change6h: n(r.change_6h),
    change24h: n(r.change_24h),
    peakPct: n(r.peak_pct),
    lowPct: n(r.low_pct),
    liquidityNow: n(r.liquidity_now),
    rugged: r.rugged,
    hit2xAt: r.hit_2x_at ?? null,
    hit3xAt: r.hit_3x_at ?? null,
    hit5xAt: r.hit_5x_at ?? null,
    // minutes from being spotted to reaching 3x
    minutesTo3x: r.hit_3x_at
      ? Math.round((Date.parse(r.hit_3x_at) - Date.parse(r.first_seen_at)) / 60_000)
      : null,
  };
}

const BANDS = [
  { label: "Under 45", min: -Infinity, max: 45 },
  { label: "45–59", min: 45, max: 60 },
  { label: "60–64", min: 60, max: 65 },
  { label: "65–74 (alerts)", min: 65, max: 75 },
  { label: "75+", min: 75, max: Infinity },
];

// Early alerts all score 60+, so they get their own score bands.
const EARLY_BANDS = [
  { label: "60–69", min: -Infinity, max: 70 },
  { label: "70–79", min: 70, max: 80 },
  { label: "80+", min: 80, max: Infinity },
];

// /api/results            -> main radar coins
// /api/results?source=early -> 🟡 early alerts
export async function GET(request: NextRequest) {
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
  }
  const early = new URL(request.url).searchParams.get("source") === "early";
  const table = early ? "early_alerts" : "radar_results";
  const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from(table)
    .select("*")
    .gte("first_seen_at", since)
    .order("first_seen_at", { ascending: false })
    .limit(1000);

  if (error) {
    return NextResponse.json(
      { error: error.message.includes(table) ? "missing-table" : "Results unavailable", table },
      { status: 500 }
    );
  }

  const rows = ((data ?? []) as Row[]).map(clean);
  const bands = (early ? EARLY_BANDS : BANDS).map((b) => ({
    label: b.label,
    ...summarise(rows.filter((r) => (r.score ?? 0) >= b.min && (r.score ?? 0) < b.max)),
  }));

  return NextResponse.json({
    days: DAYS,
    source: early ? "early" : "radar",
    overall: summarise(rows),
    alerted: summarise(rows.filter((r) => r.alerted)),
    bands,
    rows: rows.slice(0, 200),
  });
}

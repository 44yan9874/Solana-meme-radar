import type { SupabaseClient } from "@supabase/supabase-js";

// Results tracker, run by scripts/radar-alerts.ts every ~5 minutes.
//  1. Records each coin the radar scores, the first time it's seen
//     (price, market cap, liquidity, score).
//  2. 1h, 6h and 24h later, checks what happened: price change, best and
//     worst point in between (from GeckoTerminal candles), and whether the
//     pool was pulled (a rug).

// A scored coin from the radar (address, symbol, name, pairAddress,
// priceUsd, marketCap, liquidity, score, ...).
type RadarCoin = { score: number; [key: string]: unknown };

type ResultRow = {
  token_address: string;
  pair_address: string | null;
  first_seen_at: string;
  price_at_first: number | string | null;
  liquidity_at_first: number | string | null;
  peak_pct: number | string | null;
  low_pct: number | string | null;
  checked_1h_at: string | null;
  checked_6h_at: string | null;
  checked_24h_at: string | null;
};

const HOUR = 60 * 60 * 1000;
const CHECKPOINTS = [
  { hours: 1, column: "1h", path: "minute", aggregate: 5, limit: 30 },
  { hours: 6, column: "6h", path: "minute", aggregate: 15, limit: 40 },
  { hours: 24, column: "24h", path: "hour", aggregate: 1, limit: 30 },
] as const;
// GeckoTerminal allows ~30 calls a minute; stay well under it.
const MAX_CHECKS_PER_RUN = 8;
const GT_GAP_MS = 2_200;
// Pool shrank to under this share of its starting size = treated as rugged.
const RUG_LIQUIDITY_SHARE = 0.2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const pct = (now: number, base: number) => Number((((now - base) / base) * 100).toFixed(2));

export async function trackResults(
  supabase: SupabaseClient,
  coins: RadarCoin[],
  alerted: Set<string>
) {
  await recordSightings(supabase, coins, alerted);
  await runCheckpoints(supabase, "radar_results");
  // 🟡 Early alerts are followed up the same way (table may not exist yet).
  await runCheckpoints(supabase, "early_alerts");
}

async function recordSightings(supabase: SupabaseClient, coins: RadarCoin[], alerted: Set<string>) {
  if (coins.length === 0) return;
  const addresses = coins.map((c) => String(c.address));

  const { data: existing, error } = await supabase
    .from("radar_results")
    .select("token_address, max_score, alerted")
    .in("token_address", addresses);
  if (error) {
    console.error("Results read failed:", error.message);
    return;
  }
  const known = new Map((existing ?? []).map((r) => [r.token_address as string, r]));

  const fresh = coins
    .filter((c) => !known.has(String(c.address)) && num(c.priceUsd))
    .map((c) => ({
      token_address: String(c.address),
      symbol: c.symbol ? String(c.symbol) : null,
      name: c.name ? String(c.name) : null,
      pair_address: c.pairAddress ? String(c.pairAddress) : null,
      first_score: c.score,
      max_score: c.score,
      alerted: alerted.has(String(c.address)),
      price_at_first: num(c.priceUsd),
      market_cap_at_first: num(c.marketCap),
      liquidity_at_first: num(c.liquidity),
    }));
  if (fresh.length) {
    const { error: insertError } = await supabase
      .from("radar_results")
      .upsert(fresh, { onConflict: "token_address", ignoreDuplicates: true });
    if (insertError) console.error("Results insert failed:", insertError.message);
    else console.log(`Results: started tracking ${fresh.length} coin(s)`);
  }

  // Keep the highest score seen, and mark coins that got an alert.
  for (const c of coins) {
    const row = known.get(String(c.address));
    if (!row) continue;
    const higher = c.score > (row.max_score ?? 0);
    const nowAlerted = alerted.has(String(c.address)) && !row.alerted;
    if (higher || nowAlerted) {
      await supabase
        .from("radar_results")
        .update({
          ...(higher ? { max_score: c.score } : {}),
          ...(nowAlerted ? { alerted: true } : {}),
        })
        .eq("token_address", String(c.address));
    }
  }
}

async function runCheckpoints(supabase: SupabaseClient, table: "radar_results" | "early_alerts") {
  const since = new Date(Date.now() - 26 * HOUR).toISOString();
  const { data, error } = await supabase
    .from(table)
    .select(
      "token_address, pair_address, first_seen_at, price_at_first, liquidity_at_first, peak_pct, low_pct, checked_1h_at, checked_6h_at, checked_24h_at"
    )
    .gte("first_seen_at", since)
    .order("first_seen_at", { ascending: true })
    .limit(500);
  if (error) {
    console.error(`Results read failed (${table}):`, error.message);
    return;
  }

  // Which rows have a checkpoint due? Handle the latest due one per row.
  const due: { row: ResultRow; cp: (typeof CHECKPOINTS)[number]; also: string[] }[] = [];
  for (const row of (data ?? []) as ResultRow[]) {
    const age = Date.now() - new Date(row.first_seen_at).getTime();
    const pending = CHECKPOINTS.filter(
      (cp) => age >= cp.hours * HOUR && !row[`checked_${cp.column}_at` as keyof ResultRow]
    );
    if (pending.length) {
      const latest = pending[pending.length - 1];
      due.push({ row, cp: latest, also: pending.slice(0, -1).map((p) => p.column) });
    }
  }
  if (!due.length) return;

  const batch = due.slice(0, MAX_CHECKS_PER_RUN);
  const market = await currentMarket(batch.map((d) => d.row.token_address));

  for (const { row, cp, also } of batch) {
    const base = num(row.price_at_first);
    const firstMs = new Date(row.first_seen_at).getTime();
    const endMs = firstMs + cp.hours * HOUR;
    const update: Record<string, unknown> = { [`checked_${cp.column}_at`]: new Date().toISOString() };
    // Checkpoints we skipped (e.g. job was down) are marked done too.
    for (const col of also) update[`checked_${col}_at`] = new Date().toISOString();

    const now = market.get(row.token_address);
    const liqNow = now?.liquidity;
    if (liqNow !== undefined) update.liquidity_now = liqNow;
    // A coin that graduated from Pump.fun moved to a new pool: follow it.
    const pool = now?.pair ?? row.pair_address;
    if (now?.pair && now.pair !== row.pair_address) update.pair_address = now.pair;

    let priceAt: number | null = null;
    let peak: number | null = null;
    let low: number | null = null;

    if (base && pool) {
      await sleep(GT_GAP_MS);
      const candles = await getCandles(pool, cp.path, cp.aggregate, cp.limit);
      const inWindow = candles.filter((c) => c.t * 1000 >= firstMs - 5 * 60_000 && c.t * 1000 <= endMs);
      if (inWindow.length) {
        priceAt = inWindow[inWindow.length - 1].c;
        peak = Math.max(...inWindow.map((c) => c.h));
        low = Math.min(...inWindow.map((c) => c.l));
      }
    }

    // No candles in the window, but the check is on time: use today's price.
    const late = Date.now() - endMs;
    if (priceAt === null && now?.price && late < 20 * 60_000) priceAt = now.price;

    const liqFirst = num(row.liquidity_at_first);
    const pulled =
      liqNow !== undefined && liqFirst !== null && liqFirst > 0 && liqNow < liqFirst * RUG_LIQUIDITY_SHARE;

    if (base && priceAt !== null) {
      update[`change_${cp.column}`] = pct(priceAt, base);
      for (const col of also) update[`change_${col}`] = null;
    } else if (pulled) {
      // No candles but the pool is gone: count it as a total loss.
      update[`change_${cp.column}`] = -100;
    }
    if (base && peak !== null) {
      const prevPeak = num(row.peak_pct);
      const p = pct(peak, base);
      update.peak_pct = prevPeak === null ? p : Math.max(prevPeak, p);
    }
    if (base && low !== null) {
      const prevLow = num(row.low_pct);
      const l = pct(low, base);
      update.low_pct = prevLow === null ? l : Math.min(prevLow, l);
    }
    const change = update[`change_${cp.column}`];
    if (pulled || (typeof change === "number" && change <= -90)) update.rugged = true;

    // No price found (data source busy)? Try again next run, unless we're
    // already well past the checkpoint.
    if (change === undefined && late < 30 * 60_000) {
      delete update[`checked_${cp.column}_at`];
      for (const col of also) delete update[`checked_${col}_at`];
      if (Object.keys(update).length === 0) continue;
    }

    const { error: updateError } = await supabase
      .from(table)
      .update(update)
      .eq("token_address", row.token_address);
    if (updateError) console.error("Results update failed:", updateError.message);
  }
  console.log(`Results (${table}): checked ${batch.length} coin(s), ${due.length - batch.length} still waiting`);
}

async function getCandles(pool: string, path: string, aggregate: number, limit: number) {
  try {
    const response = await fetch(
      `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${path}?aggregate=${aggregate}&limit=${limit}&currency=usd`
    );
    if (!response.ok) return [];
    const data = (await response.json()) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
    return (data.data?.attributes?.ohlcv_list ?? [])
      .map(([t, o, h, l, c]) => ({ t, o, h, l, c }))
      .filter((c) => [c.t, c.h, c.l, c.c].every(Number.isFinite))
      .sort((a, b) => a.t - b.t);
  } catch {
    return [];
  }
}

// Pool size, price and best pool for each coin right now (DEX Screener).
async function currentMarket(mints: string[]) {
  const out = new Map<string, { liquidity: number; price: number | null; pair: string | null }>();
  try {
    const response = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${mints.join(",")}`);
    if (!response.ok) return out;
    const pairs = (await response.json()) as {
      baseToken?: { address?: string };
      liquidity?: { usd?: number };
      priceUsd?: string;
      pairAddress?: string;
    }[];
    for (const p of Array.isArray(pairs) ? pairs : []) {
      const mint = p.baseToken?.address;
      if (!mint) continue;
      const liq = p.liquidity?.usd ?? 0;
      const cur = out.get(mint);
      if (!cur || liq > cur.liquidity) {
        out.set(mint, { liquidity: liq, price: Number(p.priceUsd) || null, pair: p.pairAddress ?? null });
      }
    }
    // Coins with no pair at all any more have no liquidity.
    for (const mint of mints) if (!out.has(mint)) out.set(mint, { liquidity: 0, price: null, pair: null });
  } catch {
    // Leave unknown.
  }
  return out;
}

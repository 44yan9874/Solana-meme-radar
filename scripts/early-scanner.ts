import type { SupabaseClient } from "@supabase/supabase-js";
import { isOffensiveName } from "../src/lib/nameFilter";
import { analyseLaunch, type LaunchAnalysis } from "../src/lib/launchAnalysis";
import { logRugBlock, rugCheck, type RugResult } from "../src/lib/rugCheck";
import { esc, money, sendTelegram, telegramConfigured } from "./telegram";

// 🟡 EARLY alerts: Pump.fun coins in their first 30 minutes that show real
// early demand, before the big move. Run about once a minute from
// scripts/watch-launches.ts.
//
// Early coins are far riskier than the main radar's coins: most fail.
// The gates below throw out the obvious junk (copycats, serial launchers,
// no socials, sellers winning) before anything is scored.

export const EARLY = {
  minAgeMin: 2,
  maxAgeMin: 30,
  minMarketCapUsd: 5_000,
  // Past this it isn't early any more (also keeps out big established
  // tokens that show up in the feed).
  maxMarketCapUsd: 150_000,
  minBuys5m: 15,
  // buys must be at least this many times the sells in the last 5 minutes
  minBuySellRatio: 1.3,
  minVolume5mUsd: 1_500,
  // copycats: another coin with the same name launched earlier in this
  // window. Not thrown out (sometimes a copy is the one people trade), but
  // they lose points and the alert warns about it.
  copycatWindowH: 6,
  copycatPenalty: 15,
  // a creator with this many launches in the window is a serial launcher
  maxLaunchesPerCreator: 3,
  alertScore: Number(process.env.EARLY_ALERT_SCORE || 60),
  // Insiders (creator + wallets buying in the launch block) holding this
  // much of the supply, or the creator alone holding this much: no alert.
  maxInsiderPct: 40,
  maxCreatorPct: 20,
  maxAlertsPerScan: 3,
};

const MIN = 60_000;
const HOUR = 60 * MIN;

type LaunchRow = {
  mint: string;
  name: string | null;
  symbol: string | null;
  creator: string | null;
  uri: string | null;
  status: string;
  initial_buy_sol: number | string | null;
  created_at: string;
};

type Pair = {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  volume?: { m5?: number; h1?: number };
  priceChange?: { m5?: number; h1?: number };
  txns?: { m5?: { buys?: number; sells?: number }; h1?: { buys?: number; sells?: number } };
  info?: { websites?: { url?: string }[]; socials?: { type?: string; url?: string }[] };
};

type Socials = { twitter: string | null; telegram: string | null; website: string | null };

const normalise = (t: string | null) => (t ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export class EarlyScanner {
  private context: {
    copies: Map<string, number>;
    serialCreators: Set<string>;
    loadedAt: number;
  } | null = null;
  private alerted = new Set<string>();
  // Coins the rug check blocked, and when they may be checked again.
  private blockedUntil = new Map<string, number>();
  private socialsCache = new Map<string, Socials>();
  stats = { scans: 0, candidates: 0, passedGates: 0, blockedInsiders: 0, blockedRug: 0, alerts: 0 };

  // dryRun: log what would be alerted, save and send nothing.
  constructor(
    private supabase: SupabaseClient,
    private dryRun = false
  ) {}

  // Which coins are copycats or from serial launchers (last few hours).
  private async loadContext() {
    if (this.context && Date.now() - this.context.loadedAt < 10 * MIN) return this.context;
    const since = new Date(Date.now() - EARLY.copycatWindowH * HOUR).toISOString();
    const rows: LaunchRow[] = [];
    for (let page = 0; page < 12; page++) {
      const { data, error } = await this.supabase
        .from("launches")
        .select("mint, name, symbol, creator, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) throw error;
      rows.push(...((data ?? []) as LaunchRow[]));
      if (!data || data.length < 1000) break;
    }

    // How many coins share each name; every coin after the first is a copy.
    const byName = new Map<string, string[]>();
    const perCreator = new Map<string, number>();
    for (const r of rows) {
      const key = `${normalise(r.name)}|${normalise(r.symbol)}`;
      byName.set(key, [...(byName.get(key) ?? []), r.mint]);
      if (r.creator) perCreator.set(r.creator, (perCreator.get(r.creator) ?? 0) + 1);
    }
    const copies = new Map<string, number>();
    for (const mints of byName.values()) {
      if (mints.length < 2) continue;
      mints.slice(1).forEach((m) => copies.set(m, mints.length - 1));
    }
    const serialCreators = new Set(
      [...perCreator].filter(([, n]) => n >= EARLY.maxLaunchesPerCreator).map(([c]) => c)
    );
    this.context = { copies, serialCreators, loadedAt: Date.now() };

    // Coins already alerted (in earlier runs) are never alerted again.
    const { data: done } = await this.supabase
      .from("early_alerts")
      .select("token_address")
      .gte("first_seen_at", new Date(Date.now() - 2 * HOUR).toISOString());
    for (const d of done ?? []) this.alerted.add(d.token_address as string);

    return this.context;
  }

  async scan() {
    this.stats.scans++;
    const ctx = await this.loadContext();

    const now = Date.now();
    const { data, error } = await this.supabase
      .from("launches")
      .select("mint, name, symbol, creator, uri, status, initial_buy_sol, created_at")
      .gte("created_at", new Date(now - EARLY.maxAgeMin * MIN).toISOString())
      .lte("created_at", new Date(now - EARLY.minAgeMin * MIN).toISOString())
      // Only real launches: rows made from a graduation of a coin we never
      // saw launch have no creator (and a made-up "created" time).
      .not("creator", "is", null)
      .limit(1000);
    if (error) throw error;

    // Cheap checks first, so we only look up coins worth looking at.
    const rows = ((data ?? []) as LaunchRow[]).filter(
      (r) =>
        !this.alerted.has(r.mint) &&
        !(r.creator && ctx.serialCreators.has(r.creator)) &&
        (this.blockedUntil.get(r.mint) ?? 0) < now
    );
    this.stats.candidates += rows.length;
    if (!rows.length) return;

    const pairs = await dexPairs(rows.map((r) => r.mint));
    const passed: { row: LaunchRow; pair: Pair }[] = [];
    for (const row of rows) {
      const pair = pairs.get(row.mint);
      if (pair && passesGates(pair)) passed.push({ row, pair });
    }
    this.stats.passedGates += passed.length;

    const scored: {
      row: LaunchRow;
      pair: Pair;
      socials: Socials;
      score: number;
      ageMin: number;
      copies: number;
      launch: LaunchAnalysis | null;
    }[] = [];
    for (const { row, pair } of passed) {
      const socials = await this.socialsFor(row, pair);
      // No X, Telegram or website at all: the rugs we checked all looked like this.
      if (!socials.twitter && !socials.telegram && !socials.website) continue;
      const ageMin = Math.floor((now - new Date(row.created_at).getTime()) / MIN);
      // Who bought at the very start? (Helius; cached per coin.)
      const launch = await analyseLaunch(this.supabase, row.mint);
      if (launch?.complete) {
        const creator = launch.creatorPct ?? 0;
        const insiders = (launch.bundlePct ?? 0) + creator;
        if (insiders >= EARLY.maxInsiderPct || creator >= EARLY.maxCreatorPct) {
          this.stats.blockedInsiders++;
          if (this.dryRun) {
            console.log(`[dry] blocked ${pair.baseToken?.symbol}: insiders ${insiders}% (creator ${creator}%)`);
          }
          continue;
        }
      }
      const copies = ctx.copies.get(row.mint) ?? 0;
      const score = earlyScore(pair, socials, ageMin, row) - (copies ? EARLY.copycatPenalty : 0);
      scored.push({ row, pair, socials, ageMin, copies, launch, score: Math.max(0, score) });
    }

    // Best first. The rug check runs on each one, just before alerting,
    // until we have enough coins that pass.
    const toAlert: (typeof scored[number] & { rug: RugResult })[] = [];
    for (const s of scored.filter((x) => x.score >= EARLY.alertScore).sort((a, b) => b.score - a.score)) {
      if (toAlert.length >= EARLY.maxAlertsPerScan) break;
      const rug = await rugCheck(this.supabase, {
        mint: s.row.mint,
        kind: "early",
        dexId: s.pair.dexId ?? null,
        pairAddress: s.pair.pairAddress ?? null,
        priceThen: Number(s.pair.priceUsd) || null,
        liquidityThen: s.pair.liquidity?.usd ?? null,
      });
      if (!rug.pass) {
        this.stats.blockedRug++;
        // Look again in 5 minutes (e.g. holders may grow); a dumped dev stays blocked anyway.
        this.blockedUntil.set(s.row.mint, Date.now() + 5 * MIN);
        console.log(`Rug check blocked ${s.pair.baseToken?.symbol ?? s.row.symbol}: ${rug.reasons.join("; ")}`);
        if (!this.dryRun) await logRugBlock(this.supabase, "early", s.row.mint, s.pair.baseToken?.symbol ?? s.row.symbol, rug);
        continue;
      }
      toAlert.push({ ...s, rug });
    }

    if (this.dryRun) {
      for (const s of scored.sort((a, b) => b.score - a.score).slice(0, 8)) {
        console.log(
          `[dry] ${s.score >= EARLY.alertScore ? "WOULD ALERT" : "below bar  "} ${s.score} ` +
            `${s.pair.baseToken?.symbol} age ${s.ageMin}m MC ${money(s.pair.marketCap)} ` +
            `5m ${s.pair.txns?.m5?.buys}b/${s.pair.txns?.m5?.sells}s ${money(s.pair.volume?.m5)} ` +
            `${s.pair.priceChange?.m5 ?? "-"}% ${s.pair.dexId} socials ${[s.socials.twitter && "X", s.socials.telegram && "TG", s.socials.website && "web"].filter(Boolean).join("+")} ` +
            `${s.copies ? `copies ${s.copies} ` : ""}${s.pair.url ?? ""}`
        );
      }
      console.log(`[dry] scan: ${rows.length} candidates, ${passed.length} passed gates, ${scored.length} with socials`);
      for (const s of toAlert) this.alerted.add(s.row.mint);
      return;
    }

    for (const s of toAlert) {
      this.alerted.add(s.row.mint);
      const price = Number(s.pair.priceUsd) || null;
      const { error: insertError } = await this.supabase.from("early_alerts").insert({
        token_address: s.row.mint,
        symbol: s.pair.baseToken?.symbol ?? s.row.symbol,
        name: s.pair.baseToken?.name ?? s.row.name,
        pair_address: s.pair.pairAddress ?? null,
        first_score: s.score,
        age_minutes: s.ageMin,
        buys_5m: s.pair.txns?.m5?.buys ?? null,
        sells_5m: s.pair.txns?.m5?.sells ?? null,
        volume_5m: s.pair.volume?.m5 ?? null,
        price_at_first: price,
        market_cap_at_first: s.pair.marketCap || s.pair.fdv || null,
        liquidity_at_first: s.pair.liquidity?.usd ?? null,
      });
      if (insertError) {
        // Already alerted by an overlapping run, or table missing.
        console.log("Early alert skipped:", s.row.symbol, insertError.message);
        continue;
      }
      this.stats.alerts++;
      if (telegramConfigured()) await sendTelegram(earlyMessage(s));
      console.log(`EARLY alert: ${s.row.symbol} (${s.score}) age ${s.ageMin}m MC ${money(s.pair.marketCap)}`);
    }
  }

  // Socials from DEX Screener, else from the coin's own metadata file.
  private async socialsFor(row: LaunchRow, pair: Pair): Promise<Socials> {
    const cached = this.socialsCache.get(row.mint);
    if (cached) return cached;
    const fromDex: Socials = {
      twitter: pair.info?.socials?.find((s) => ["twitter", "x"].includes((s.type ?? "").toLowerCase()))?.url ?? null,
      telegram: pair.info?.socials?.find((s) => (s.type ?? "").toLowerCase() === "telegram")?.url ?? null,
      website: pair.info?.websites?.find((w) => w.url)?.url ?? null,
    };
    let socials = fromDex;
    if (!fromDex.twitter && !fromDex.telegram && !fromDex.website && row.uri) {
      try {
        const response = await fetch(row.uri, { signal: AbortSignal.timeout(3000) });
        if (response.ok) {
          const meta = (await response.json()) as { twitter?: string; telegram?: string; website?: string };
          const clean = (v?: string) => (typeof v === "string" && /^https?:\/\//.test(v) ? v : null);
          socials = { twitter: clean(meta.twitter), telegram: clean(meta.telegram), website: clean(meta.website) };
        }
      } catch {
        // Metadata host slow or down: treat as no socials.
      }
    }
    this.socialsCache.set(row.mint, socials);
    return socials;
  }
}

function passesGates(p: Pair) {
  const buys = p.txns?.m5?.buys ?? 0;
  const sells = p.txns?.m5?.sells ?? 0;
  const mc = p.marketCap || p.fdv || 0;
  return (
    mc >= EARLY.minMarketCapUsd &&
    mc <= EARLY.maxMarketCapUsd &&
    buys >= EARLY.minBuys5m &&
    buys >= sells * EARLY.minBuySellRatio &&
    (p.volume?.m5 ?? 0) >= EARLY.minVolume5mUsd &&
    (p.priceChange?.m5 ?? 0) >= 0
  );
}

// 0-100. Speed of growth, buyers vs sellers, activity, money, socials, dev.
function earlyScore(p: Pair, s: Socials, ageMin: number, row: LaunchRow) {
  const mc = p.marketCap || p.fdv || 0;
  const perMin = mc / Math.max(ageMin, 1);
  const buys = p.txns?.m5?.buys ?? 0;
  const sells = p.txns?.m5?.sells ?? 0;
  const ratio = buys + sells > 0 ? buys / (buys + sells) : 0;
  const vol = p.volume?.m5 ?? 0;
  const dev = Number(row.initial_buy_sol) || 0;

  let score = 0;
  score += perMin >= 2000 ? 25 : perMin >= 1000 ? 18 : perMin >= 500 ? 10 : 4;
  score += ratio >= 0.75 ? 20 : ratio >= 0.65 ? 14 : ratio >= 0.6 ? 8 : 0;
  score += buys >= 80 ? 20 : buys >= 40 ? 14 : buys >= 20 ? 8 : 0;
  score += vol >= 15_000 ? 15 : vol >= 7_000 ? 10 : vol >= 3_000 ? 5 : 0;
  const socialCount = [s.twitter, s.telegram, s.website].filter(Boolean).length;
  score += socialCount >= 2 && s.twitter ? 15 : s.twitter ? 10 : 6;
  // Creator put some of their own money in (but not a whale-sized amount).
  score += dev >= 0.5 && dev <= 5 ? 5 : 0;
  return Math.min(100, score);
}

function earlyMessage(s: {
  row: LaunchRow;
  pair: Pair;
  socials: Socials;
  score: number;
  ageMin: number;
  copies: number;
  launch: LaunchAnalysis | null;
  rug: RugResult;
}) {
  const { row, pair, socials } = s;
  const name = pair.baseToken?.name ?? row.name ?? "New coin";
  const symbol = pair.baseToken?.symbol ?? row.symbol ?? "";
  const hidden = isOffensiveName(name, symbol);
  const change5m = pair.priceChange?.m5;
  const onCurve = pair.dexId === "pumpfun";
  const dev = Number(row.initial_buy_sol) || 0;

  const links = [
    `<a href="https://pump.fun/coin/${row.mint}">Pump.fun</a>`,
    pair.url ? `<a href="${esc(pair.url)}">DEX</a>` : "",
    socials.twitter ? `<a href="${esc(socials.twitter)}">X</a>` : "",
    socials.telegram ? `<a href="${esc(socials.telegram)}">Telegram</a>` : "",
    socials.website ? `<a href="${esc(socials.website)}">Web</a>` : "",
  ].filter(Boolean);

  return [
    `🟡 <b>EARLY</b> — high risk`,
    hidden
      ? `<b>[name hidden — offensive]</b> — early score <b>${s.score}/100</b>`
      : `<b>${esc(name)}</b> ($${esc(symbol)}) — early score <b>${s.score}/100</b>`,
    "",
    `⏱ ${s.ageMin} min old · MC ${money(pair.marketCap || pair.fdv)} · ${onCurve ? "still on Pump.fun" : "graduated"}`,
    `🔥 Last 5 min: ${pair.txns?.m5?.buys ?? 0} buys / ${pair.txns?.m5?.sells ?? 0} sells · ${money(pair.volume?.m5)} traded` +
      (typeof change5m === "number" ? ` · ${change5m > 0 ? "+" : ""}${change5m}%` : ""),
    dev > 0 ? `👤 Creator bought ${dev.toFixed(2)} SOL at launch` : `👤 Creator didn't buy at launch`,
    s.launch?.complete
      ? `🧺 Bought at launch: insiders ${((s.launch.bundlePct ?? 0) + (s.launch.creatorPct ?? 0)).toFixed(1)}%` +
        ` (creator ${(s.launch.creatorPct ?? 0).toFixed(1)}%)`
      : `🧺 Launch buyers: not checked`,
    `🛡 ${esc(s.rug.summary)}`,
    `🕒 Rechecked ${Math.max(0, Math.round((Date.now() - s.rug.checkedAt) / 1000))}s before sending`,
    ...(s.copies
      ? [`⚠ ${s.copies} other coin${s.copies === 1 ? "" : "s"} launched with this name — check the address`]
      : []),
    "",
    links.join(" · "),
    `<code>${esc(row.mint)}</code>`,
    "",
    "<i>Most early coins fail. Small size only. Not financial advice.</i>",
  ].join("\n");
}

async function dexPairs(mints: string[]) {
  const out = new Map<string, Pair>();
  for (let i = 0; i < mints.length; i += 30) {
    try {
      const response = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${mints.slice(i, i + 30).join(",")}`);
      if (!response.ok) continue;
      const pairs = (await response.json()) as Pair[];
      for (const p of Array.isArray(pairs) ? pairs : []) {
        const mint = p.baseToken?.address;
        if (!mint || p.chainId !== "solana") continue;
        const cur = out.get(mint);
        // Prefer the pool with the most trading in the last 5 minutes.
        if (!cur || (p.volume?.m5 ?? 0) > (cur.volume?.m5 ?? 0)) out.set(mint, p);
      }
    } catch {
      // Skip this batch.
    }
  }
  return out;
}

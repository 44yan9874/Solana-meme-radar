import type { SupabaseClient } from "@supabase/supabase-js";
import { analyseLaunch } from "./launchAnalysis";
import { getTop10HolderPercent } from "./holdersCore";

// RUG CHECK: the last safety check, run seconds before any alert is sent.
// Only coins that are about to be alerted get checked, so it costs very
// few Helius calls.
//
// It blocks the alert if:
//  - price or liquidity fell sharply since the coin was scored (stale data)
//  - the creator can still mint more coins or freeze people's wallets
//  - it's a Token-2022 coin with a trap (transfer fee, transfer hook,
//    permanent delegate, frozen-by-default, can't be sold)
//  - too few holders, or the top 10 wallets hold too much
//  - the creator has already dumped most of their bag
// Coins that didn't launch on Pump.fun (e.g. Meteora, like CuteCat) get
// stricter limits, because those launchpads don't lock anything down.
//
// All limits are here so they're easy to tune.

export type AlertKind = "early" | "radar";

export const RUG_LIMITS = {
  // Stale data: change since the coin was scored.
  maxPriceDropPct: 25,
  maxLiquidityDropPct: 25,
  // Fewest real holders (wallets with a balance).
  minHolders: { early: 25, radar: 100, radarNotPumpFun: 150 },
  // Most the 10 biggest ordinary wallets may hold (pools excluded).
  maxTop10Pct: { early: 45, radar: 40, radarNotPumpFun: 30 },
  // Creator bought at least this % at launch and has since sold this much of it.
  devDumpMinBagPct: 3,
  devDumpSoldPct: 80,
  // Pool size compared with market cap, for non-Pump.fun coins.
  minPoolToMarketCap: 0.1,
};

const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EP2HmpUjgXXt7rwmA8Hc";
// Pump.fun's bonding curve and its own DEX (PumpSwap).
const PUMP_DEXES = new Set(["pumpfun", "pumpswap"]);

// What we found out about the coin. null = couldn't check.
export type RugFacts = {
  dexId: string | null;
  priceThen: number | null;
  priceNow: number | null;
  liquidityThen: number | null;
  liquidityNow: number | null;
  marketCapNow: number | null;
  mintAuthority: string | null | undefined; // undefined = couldn't check
  freezeAuthority: string | null | undefined;
  token2022Traps: string[] | null;
  holders: number | null;
  top10Pct: number | null;
  devBagPct: number | null; // % of supply the creator bought at launch
  devHoldsPct: number | null; // % the creator holds now
};

export type RugResult = {
  pass: boolean;
  reasons: string[]; // why it was blocked
  summary: string; // one line for the alert message
  facts: RugFacts;
  checkedAt: number;
};

const pctDrop = (then: number | null, now: number | null) =>
  then && then > 0 && now !== null ? ((then - now) / then) * 100 : null;

// The decision, kept separate from the lookups so it can be tested.
export function decide(f: RugFacts, kind: AlertKind): Omit<RugResult, "facts" | "checkedAt"> {
  const L = RUG_LIMITS;
  const pumpFun = f.dexId ? PUMP_DEXES.has(f.dexId) : kind === "early";
  const strict = kind === "radar" && !pumpFun;
  const reasons: string[] = [];

  // 1. Stale data: did it crash since we scored it?
  const priceDrop = pctDrop(f.priceThen, f.priceNow);
  if (priceDrop !== null && priceDrop >= L.maxPriceDropPct) {
    reasons.push(`price fell ${Math.round(priceDrop)}% since scoring`);
  }
  const liqDrop = pctDrop(f.liquidityThen, f.liquidityNow);
  if (liqDrop !== null && liqDrop >= L.maxLiquidityDropPct) {
    reasons.push(`liquidity fell ${Math.round(liqDrop)}% since scoring`);
  }

  // 2. Can the creator print coins or freeze wallets?
  if (f.mintAuthority) reasons.push("creator can still mint more coins");
  if (f.freezeAuthority) reasons.push("creator can freeze wallets");
  if (strict && (f.mintAuthority === undefined || f.freezeAuthority === undefined)) {
    reasons.push("couldn't confirm mint/freeze are switched off");
  }

  // 3. Token-2022 traps.
  for (const trap of f.token2022Traps ?? []) reasons.push(trap);

  // 4. Holders.
  const minHolders = strict ? L.minHolders.radarNotPumpFun : L.minHolders[kind];
  if (f.holders !== null && f.holders < minHolders) {
    reasons.push(`only ${f.holders} holders (need ${minHolders})`);
  }
  const maxTop10 = strict ? L.maxTop10Pct.radarNotPumpFun : L.maxTop10Pct[kind];
  if (f.top10Pct !== null && f.top10Pct > maxTop10) {
    reasons.push(`top 10 wallets hold ${f.top10Pct}% (max ${maxTop10}%)`);
  }

  // 5. Has the creator already dumped?
  let devSoldPct: number | null = null;
  if (f.devBagPct !== null && f.devHoldsPct !== null && f.devBagPct >= L.devDumpMinBagPct) {
    devSoldPct = Math.max(0, Math.min(100, ((f.devBagPct - f.devHoldsPct) / f.devBagPct) * 100));
    if (devSoldPct >= L.devDumpSoldPct) {
      reasons.push(`creator already sold ${Math.round(devSoldPct)}% of their coins`);
    }
  }

  // 6. Extra for non-Pump.fun coins: pool must be a decent size.
  if (strict && f.liquidityNow !== null && f.marketCapNow) {
    const ratio = f.liquidityNow / f.marketCapNow;
    if (ratio < L.minPoolToMarketCap) {
      reasons.push(`pool only ${Math.round(ratio * 100)}% of market cap (not Pump.fun)`);
    }
  }

  // One readable line for the alert.
  const parts: string[] = [];
  const authOk = f.mintAuthority === null && f.freezeAuthority === null;
  parts.push(
    f.mintAuthority === undefined || f.freezeAuthority === undefined
      ? "mint/freeze not checked"
      : authOk
        ? "mint & freeze off ✅"
        : "mint/freeze ON ❌"
  );
  if (f.holders !== null) parts.push(`${f.holders >= 1000 ? "1000+" : f.holders} holders`);
  if (f.top10Pct !== null) parts.push(`top 10 hold ${f.top10Pct}%`);
  if (f.devHoldsPct !== null) {
    parts.push(
      `dev holds ${f.devHoldsPct.toFixed(1)}%` +
        (devSoldPct !== null && devSoldPct >= 1 ? ` (sold ${Math.round(devSoldPct)}%)` : "")
    );
  }
  if (!pumpFun) parts.push("not Pump.fun: stricter checks");

  return { pass: reasons.length === 0, reasons, summary: parts.join(" · ") };
}

// --- Lookups --------------------------------------------------------------

type RpcResult<T> = { result?: T; error?: { message?: string } };

async function rpc<T>(method: string, params: unknown): Promise<T | null> {
  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) return null;
  for (const wait of [0, 1200, 3000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const response = await fetch(`https://mainnet.helius-rpc.com/?api-key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 429) continue; // too many requests: wait, retry
      if (!response.ok) return null;
      const data = (await response.json()) as RpcResult<T>;
      if (data.error) return null;
      return data.result ?? null;
    } catch {
      // timeout or network blip: retry
    }
  }
  return null;
}

type MintInfo = {
  owner: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: number; // in whole coins
  extensions: { extension: string; state?: Record<string, unknown> }[];
};

async function mintInfo(mint: string): Promise<MintInfo | null> {
  const result = await rpc<{
    value: {
      owner: string;
      data?: {
        parsed?: {
          info?: {
            mintAuthority?: string | null;
            freezeAuthority?: string | null;
            supply?: string;
            decimals?: number;
            extensions?: { extension: string; state?: Record<string, unknown> }[];
          };
        };
      };
    } | null;
  }>("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  const info = result?.value?.data?.parsed?.info;
  if (!result?.value || !info) return null;
  return {
    owner: result.value.owner,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    supply: Number(info.supply ?? 0) / 10 ** (info.decimals ?? 0),
    extensions: info.extensions ?? [],
  };
}

// Token-2022 settings that can trap buyers.
export function token2022Traps(info: MintInfo): string[] {
  if (info.owner !== TOKEN_2022) return [];
  const traps: string[] = [];
  for (const ext of info.extensions) {
    const s = ext.state ?? {};
    switch (ext.extension) {
      case "transferFeeConfig": {
        const fee = s.newerTransferFee as { transferFeeBasisPoints?: number } | undefined;
        const older = s.olderTransferFee as { transferFeeBasisPoints?: number } | undefined;
        const bps = Math.max(fee?.transferFeeBasisPoints ?? 0, older?.transferFeeBasisPoints ?? 0);
        if (bps > 0) traps.push(`${bps / 100}% fee on every transfer`);
        break;
      }
      case "transferHook":
        if (s.programId) traps.push("transfer hook (can block selling)");
        break;
      case "permanentDelegate":
        if (s.delegate) traps.push("permanent delegate (can take coins from wallets)");
        break;
      case "defaultAccountState":
        if (String(s.accountState ?? "").toLowerCase() === "frozen") {
          traps.push("new wallets start frozen");
        }
        break;
      case "nonTransferable":
        traps.push("coin can't be transferred or sold");
        break;
      case "pausableConfig":
        if (s.authority) traps.push("creator can pause all trading");
        break;
    }
  }
  return traps;
}

// Number of wallets holding the coin (counts up to 1,000).
async function holderCount(mint: string): Promise<number | null> {
  const result = await rpc<{ token_accounts?: { owner?: string; amount?: number | string }[] }>(
    "getTokenAccounts",
    { mint, limit: 1000, page: 1, options: { showZeroBalance: false } }
  );
  if (!result?.token_accounts) return null;
  const owners = new Set(
    result.token_accounts.filter((a) => Number(a.amount ?? 0) > 0 && a.owner).map((a) => a.owner)
  );
  return owners.size;
}

// How much of the coin a wallet holds now, in whole coins.
async function walletBalance(wallet: string, mint: string): Promise<number | null> {
  const result = await rpc<{
    value: { account?: { data?: { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } } } }[];
  }>("getTokenAccountsByOwner", [wallet, { mint }, { encoding: "jsonParsed" }]);
  if (!result) return null;
  return result.value.reduce(
    (sum, a) => sum + (a.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0),
    0
  );
}

type FreshPair = { dexId?: string; priceUsd?: string; liquidity?: { usd?: number }; marketCap?: number; fdv?: number; pairAddress?: string };

async function freshPair(mint: string, pairAddress: string | null): Promise<FreshPair | null> {
  try {
    const response = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${mint}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const pairs = (await response.json()) as FreshPair[];
    if (!Array.isArray(pairs) || !pairs.length) return null;
    // Same pool as when it was scored, otherwise the biggest one.
    return (
      pairs.find((p) => pairAddress && p.pairAddress === pairAddress) ??
      [...pairs].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0]
    );
  } catch {
    return null;
  }
}

export type RugCheckInput = {
  mint: string;
  kind: AlertKind;
  dexId: string | null;
  pairAddress: string | null;
  priceThen: number | null;
  liquidityThen: number | null;
};

export async function rugCheck(
  supabase: SupabaseClient | null,
  input: RugCheckInput
): Promise<RugResult> {
  const [pair, info, holders, top10, launch] = await Promise.all([
    freshPair(input.mint, input.pairAddress),
    mintInfo(input.mint),
    holderCount(input.mint),
    getTop10HolderPercent(input.mint),
    analyseLaunch(supabase, input.mint),
  ]);

  let devHoldsPct: number | null = null;
  if (launch?.complete && launch.creator && info?.supply) {
    const balance = await walletBalance(launch.creator, input.mint);
    if (balance !== null) devHoldsPct = Number(((balance / info.supply) * 100).toFixed(2));
  }

  const facts: RugFacts = {
    dexId: pair?.dexId ?? input.dexId,
    priceThen: input.priceThen,
    priceNow: pair?.priceUsd ? Number(pair.priceUsd) : null,
    liquidityThen: input.liquidityThen,
    liquidityNow: pair?.liquidity?.usd ?? null,
    marketCapNow: pair ? pair.marketCap || pair.fdv || null : null,
    mintAuthority: info ? info.mintAuthority : undefined,
    freezeAuthority: info ? info.freezeAuthority : undefined,
    token2022Traps: info ? token2022Traps(info) : null,
    holders,
    top10Pct: top10,
    devBagPct: launch?.complete ? launch.creatorPct : null,
    devHoldsPct,
  };

  return { ...decide(facts, input.kind), facts, checkedAt: Date.now() };
}

// Saves every blocked coin (with why) so the limits can be tuned later.
// Needs supabase/rug_blocks.sql; if the table is missing it just logs once.
let logOff = false;
export async function logRugBlock(
  supabase: SupabaseClient | null,
  kind: AlertKind,
  mint: string,
  symbol: string | null,
  result: RugResult
) {
  if (!supabase || logOff) return;
  const { error } = await supabase.from("rug_blocks").upsert(
    {
      token_address: mint,
      alert_kind: kind,
      symbol,
      reasons: result.reasons,
      facts: result.facts,
      blocked_at: new Date(result.checkedAt).toISOString(),
    },
    { onConflict: "token_address,alert_kind" }
  );
  if (error) {
    logOff = true;
    console.log("Blocked-coin log off (run supabase/rug_blocks.sql to switch it on):", error.message);
  }
}

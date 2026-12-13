import type { SupabaseClient } from "@supabase/supabase-js";

// Looks at a coin's very first trades to spot:
//  - BUNDLES: wallets (other than the creator) that bought in the same
//    block as the launch. Usually the creator's own wallets, set up to dump.
//  - SNIPERS: wallets that bought within the first few blocks (~1-2 s).
//  - EARLY BUYERS: the first real buyers, kept for the smart-money list.
//
// A coin's launch never changes, so each coin is analysed once and the
// answer saved in the Supabase "coin_checks" table.
//
// Uses Helius: getTransactionsForAddress (oldest trades first, one call
// however busy the coin is) and the Parsed Events API (/v1/parsed-events/transactions), which
// replaced the retired /v0/transactions endpoint.

export type LaunchAnalysis = {
  complete: boolean; // false if we couldn't reach the coin's first trade
  creator: string | null;
  creationSlot: number | null;
  bundlePct: number | null; // % of supply bought in the launch block (not creator)
  sniperPct: number | null; // % bought within the first 3 blocks (not creator)
  creatorPct: number | null; // % the creator bought at launch
  bundleWallets: number;
  sniperWallets: number;
  earlyBuyers: string[]; // first real buyers (not creator, not bundle)
};

const FIRST_TRADES = 100;
const SNIPE_SLOTS = 3;

type Parsed = {
  signature: string;
  slot: number;
  feePayer?: string;
  transactionError?: unknown;
  tokenTransfers?: { fromUserAccount?: string; toUserAccount?: string; mint?: string; tokenAmount?: number }[];
};

function heliusRpc(apiKey: string) {
  return `https://mainnet.helius-rpc.com/?api-key=${apiKey}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function rpc<T>(apiKey: string, method: string, params: unknown[]): Promise<T | null> {
  let response: Response | null = null;
  // The free Helius plan allows only a few requests a second: if we're told
  // to slow down (429), wait and try again.
  for (const wait of [0, 1500, 4000]) {
    if (wait) await sleep(wait);
    response = await fetch(heliusRpc(apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
    });
    if (response.status !== 429) break;
  }
  if (!response || !response.ok) {
    console.error(`Helius ${method} failed: ${response?.status}`);
    return null;
  }
  const data = (await response.json()) as { result?: T; error?: { message?: string } };
  if (data.error) throw new Error(data.error.message || method);
  return data.result ?? null;
}

// The coin's first trades, oldest first.
async function oldestSignatures(apiKey: string, mint: string) {
  const result = await rpc<{ data?: { signature: string; slot: number; err: unknown }[] }>(
    apiKey,
    "getTransactionsForAddress",
    [mint, { sortOrder: "asc", limit: FIRST_TRADES, transactionDetails: "signatures" }]
  );
  return result?.data ?? null;
}

type ParsedEvent = {
  signature: string;
  parserStatus?: string;
  parsed?: {
    slot: number;
    feePayer?: string;
    transactionStatus?: string;
    error?: unknown;
    tokenTransfers?: {
      fromUserAccount?: string;
      toUserAccount?: string;
      rawTokenAmount?: number | string;
      decimals?: number;
      mint?: string;
    }[];
  };
};

async function parse(apiKey: string, signatures: string[]): Promise<Parsed[]> {
  let response: Response | null = null;
  for (const wait of [0, 1500, 4000]) {
    if (wait) await sleep(wait);
    response = await fetch(
      `https://mainnet.helius-rpc.com/v1/parsed-events/transactions?api-key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactions: signatures.slice(0, 100) }),
        cache: "no-store",
      }
    );
    if (response.status !== 429) break;
  }
  if (!response || !response.ok) {
    console.error("Helius parse failed:", response?.status);
    return [];
  }
  const data = (await response.json()) as ParsedEvent[];
  if (!Array.isArray(data)) return [];
  return data
    .filter((e) => e.parsed)
    .map((e) => ({
      signature: e.signature,
      slot: e.parsed!.slot,
      feePayer: e.parsed!.feePayer,
      transactionError: e.parsed!.error || (e.parsed!.transactionStatus && e.parsed!.transactionStatus !== "OK"),
      tokenTransfers: (e.parsed!.tokenTransfers ?? []).map((t) => ({
        fromUserAccount: t.fromUserAccount,
        toUserAccount: t.toUserAccount,
        mint: t.mint,
        tokenAmount: Number(t.rawTokenAmount ?? 0) / 10 ** (t.decimals ?? 0),
      })),
    }));
}

async function totalSupply(apiKey: string, mint: string) {
  const result = await rpc<{ value?: { uiAmount?: number } }>(apiKey, "getTokenSupply", [mint]);
  return result?.value?.uiAmount ?? null;
}

export async function analyseLaunchUncached(mint: string): Promise<LaunchAnalysis | null> {
  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) return null;

  const empty: LaunchAnalysis = {
    complete: false,
    creator: null,
    creationSlot: null,
    bundlePct: null,
    sniperPct: null,
    creatorPct: null,
    bundleWallets: 0,
    sniperWallets: 0,
    earlyBuyers: [],
  };

  const sigs = await oldestSignatures(apiKey, mint);
  if (!sigs || sigs.length === 0) return empty;

  const first = sigs.filter((s) => !s.err).slice(0, FIRST_TRADES);
  const parsed = await parse(apiKey, first.map((s) => s.signature));
  const supply = await totalSupply(apiKey, mint);
  if (process.env.DEBUG_LAUNCH) {
    console.log(`debug: ${sigs.length} oldest sigs, ${first.length} ok, ${parsed.length} parsed, supply ${supply}`);
  }
  if (!parsed.length || !supply) return empty;

  parsed.sort((a, b) => a.slot - b.slot);
  const creation = parsed[0];
  const creator = creation.feePayer ?? null;
  const creationSlot = creation.slot;

  // Pools (e.g. Pump.fun's bonding curve) hand tokens out to many buyers
  // and receive the whole supply at launch: they're not buyers.
  const sends = new Map<string, number>();
  const received = new Map<string, number>();
  for (const tx of parsed) {
    for (const t of tx.tokenTransfers ?? []) {
      if (t.mint !== mint) continue;
      if (t.fromUserAccount) sends.set(t.fromUserAccount, (sends.get(t.fromUserAccount) ?? 0) + 1);
      if (t.toUserAccount) received.set(t.toUserAccount, (received.get(t.toUserAccount) ?? 0) + (t.tokenAmount ?? 0));
    }
  }
  const pools = new Set<string>();
  for (const [account, n] of sends) if (n >= 3) pools.add(account);
  for (const [account, amount] of received) if (amount > supply * 0.5) pools.add(account);

  // Tokens each wallet ended up with in each trade (received minus sent).
  // Routers and aggregators pass tokens straight through, so they net to
  // zero and aren't counted twice.
  const bought = new Map<string, { amount: number; slot: number }>();
  for (const tx of parsed) {
    if (tx.transactionError) continue;
    const net = new Map<string, number>();
    for (const t of tx.tokenTransfers ?? []) {
      if (t.mint !== mint || !t.tokenAmount) continue;
      if (t.toUserAccount) net.set(t.toUserAccount, (net.get(t.toUserAccount) ?? 0) + t.tokenAmount);
      if (t.fromUserAccount) net.set(t.fromUserAccount, (net.get(t.fromUserAccount) ?? 0) - t.tokenAmount);
    }
    for (const [wallet, amount] of net) {
      if (amount <= 0 || pools.has(wallet)) continue;
      const prev = bought.get(wallet);
      bought.set(wallet, {
        amount: (prev?.amount ?? 0) + amount,
        slot: Math.min(prev?.slot ?? Infinity, tx.slot),
      });
    }
  }

  let bundle = 0;
  let snipe = 0;
  let creatorAmount = 0;
  let bundleWallets = 0;
  let sniperWallets = 0;
  const early: { wallet: string; slot: number }[] = [];
  for (const [wallet, b] of bought) {
    if (wallet === creator) {
      if (b.slot === creationSlot) creatorAmount += b.amount;
      continue;
    }
    if (b.slot === creationSlot) {
      bundle += b.amount;
      bundleWallets++;
    } else {
      if (b.slot <= creationSlot + SNIPE_SLOTS) {
        snipe += b.amount;
        sniperWallets++;
      }
      early.push({ wallet, slot: b.slot });
    }
  }

  const pct = (n: number) => Math.min(100, Number(((n / supply) * 100).toFixed(1)));
  return {
    complete: true,
    creator,
    creationSlot,
    bundlePct: pct(bundle),
    sniperPct: pct(bundle + snipe),
    creatorPct: pct(creatorAmount),
    bundleWallets,
    sniperWallets,
    earlyBuyers: early
      .sort((a, b) => a.slot - b.slot)
      .slice(0, 40)
      .map((e) => e.wallet),
  };
}

// Cached version: each coin is analysed once (results kept in coin_checks).
// Only complete answers are remembered; failed ones are retried later.
const memory = new Map<string, LaunchAnalysis>();

// One analysis at a time, with a short gap, to stay under Helius limits.
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => sleep(400),
    () => sleep(400)
  );
  return run;
}

export async function analyseLaunch(
  supabase: SupabaseClient | null,
  mint: string
): Promise<LaunchAnalysis | null> {
  const known = memory.get(mint);
  if (known) return known;

  if (supabase) {
    const { data } = await supabase.from("coin_checks").select("launch").eq("mint", mint).maybeSingle();
    if (data?.launch) {
      memory.set(mint, data.launch as LaunchAnalysis);
      return data.launch as LaunchAnalysis;
    }
  }

  let result: LaunchAnalysis | null = null;
  try {
    result = await oneAtATime(() => analyseLaunchUncached(mint));
  } catch (error) {
    console.error("Launch analysis failed:", mint, error instanceof Error ? error.message : error);
    return null; // try again next time
  }
  if (result?.complete) memory.set(mint, result);
  // Only save complete answers; incomplete ones are retried later.
  if (supabase && result?.complete) {
    await supabase
      .from("coin_checks")
      .upsert({ mint, launch: result, updated_at: new Date().toISOString() }, { onConflict: "mint" });
  }
  return result;
}

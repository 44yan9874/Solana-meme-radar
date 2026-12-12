
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
type DexPair = {
  chainId: string;
  liquidity?: {
    usd?: number;
  };
  pairCreatedAt?: number;
};

// Only track coins younger than this, matching the radar's own age limit.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Keep tracking coins saved in this window. Every young coin is saved each
// run (~5 min), so 30 minutes is enough, and it keeps the row count under
// Supabase's 1,000-row limit so no coin is dropped at random.
const TRACKING_WINDOW_MS = 30 * 60 * 1000;
// Most graduated coins to add each run, and the most coins checked per run.
const GRADUATED_LIMIT = 60;
const MAX_TRACKED = 100;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  throw new Error("Missing Supabase environment variables");
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function discoverSolanaTokens(): Promise<string[]> {
  const response = await fetch(
    "https://api.dexscreener.com/token-boosts/latest/v1"
  );

  if (!response.ok) {
    throw new Error(
      `Token discovery failed: ${response.status}`
    );
  }

  const tokens = (await response.json()) as Array<{
    chainId: string;
    tokenAddress: string;
  }>;

  return [
    ...new Set(
      tokens
        .filter((token) => token.chainId === "solana")
        .map((token) => token.tokenAddress)
        .filter(Boolean)
    ),
  ].slice(0, 20);
}

// Coins that graduated from Pump.fun in the last 24 hours, saved by
// scripts/watch-launches.ts. These are the freshest coins worth watching.
async function getGraduatedLaunches(): Promise<string[]> {
  const since = new Date(Date.now() - MAX_AGE_MS).toISOString();
  const { data, error } = await supabase
    .from("launches")
    .select("mint")
    .eq("status", "GRADUATED")
    .gte("graduated_at", since)
    .order("graduated_at", { ascending: false })
    .limit(GRADUATED_LIMIT);

  if (error) throw error;
  return (data ?? []).map((row) => row.mint).filter(Boolean);
}

async function main() {
  const cutoff = new Date(Date.now() - TRACKING_WINDOW_MS).toISOString();

  const { data, error } = await supabase
    .from("liquidity_snapshots")
    .select("token_address")
    .gte("recorded_at", cutoff)
    .order("recorded_at", { ascending: false })
    .limit(1000);

  if (error) throw error;

  
let discoveredAddresses: string[] = [];

try {
  discoveredAddresses = await discoverSolanaTokens();
  console.log("Discovered:", discoveredAddresses.length, "tokens");
} catch (error) {
  console.error("Token discovery failed:", error);
}

let graduatedAddresses: string[] = [];

try {
  graduatedAddresses = await getGraduatedLaunches();
  console.log("Graduated launches:", graduatedAddresses.length, "tokens");
} catch (error) {
  console.error("Reading graduated launches failed:", error);
}

const addresses = [
  ...new Set([
    ...discoveredAddresses,
    ...graduatedAddresses,
    ...(data ?? []).map((row) => row.token_address).filter(Boolean),
  ]),
].slice(0, MAX_TRACKED);


  console.log("Tracking", addresses.length, "tokens");

  let saved = 0;
  // Count why coins are skipped, so the log explains itself.
  const skipped = { dexError: 0, noLiquidity: 0, tooOld: 0, recentSnapshot: 0, failed: 0 };

  for (const address of addresses) {
    try {
      const response = await fetch(
        `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`
      );

      if (!response.ok) {
        console.error("DEX Screener error:", response.status);
        skipped.dexError++;
        continue;
      }

      const result = (await response.json()) as {
  pairs?: DexPair[];
};

const pairs = (result.pairs ?? [])
  .filter((pair) => pair.chainId === "solana")
  .sort(
    (a, b) =>
      (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0)
  );

      // Judge age by the coin's FIRST pair, like the radar does: a new big
      // pair on an old coin would otherwise make the coin look new.
      const createdTimes = pairs
        .map((pair) => pair.pairCreatedAt)
        .filter((t): t is number => typeof t === "number" && t > 0);
      const firstPairAt = createdTimes.length ? Math.min(...createdTimes) : null;

      if (firstPairAt !== null && Date.now() - firstPairAt > MAX_AGE_MS) {
        skipped.tooOld++;
        continue;
      }

      const liquidity = pairs[0]?.liquidity?.usd;

      if (typeof liquidity !== "number" || !Number.isFinite(liquidity) || liquidity < 0) {
        skipped.noLiquidity++;
        continue;
      }

      const { data: latest, error: readError } = await supabase
        .from("liquidity_snapshots")
        .select("recorded_at")
        .eq("token_address", address)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (readError) throw readError;

      // Guard against a doubled run only. Runs are ~5 min apart with jitter,
      // so a 5-min guard wrongly skipped coins whose last run was a few seconds early.
      if (latest?.recorded_at &&
          Date.now() - new Date(latest.recorded_at).getTime() < 4 * 60 * 1000) {
        skipped.recentSnapshot++;
        continue;
      }

      const { error: insertError } = await supabase
        .from("liquidity_snapshots")
        .insert({ token_address: address, liquidity_usd: liquidity });

      if (insertError) throw insertError;

      saved++;
    } catch (error) {
      console.error("Failed token:", address, error);
      skipped.failed++;
    }
  }

  console.log("Snapshots saved:", saved);
  console.log("Skipped - no trading pair/liquidity:", skipped.noLiquidity);
  console.log("Skipped - older than 24 hours:", skipped.tooOld);
  console.log("Skipped - saved less than 4 min ago:", skipped.recentSnapshot);
  console.log("Skipped - DEX Screener error:", skipped.dexError);
  console.log("Skipped - other failure:", skipped.failed);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
  
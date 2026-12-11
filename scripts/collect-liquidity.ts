
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
type DexPair = {
  chainId: string;
  liquidity?: {
    usd?: number;
  };
};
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

async function main() {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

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

const addresses = [
  ...new Set([
    ...discoveredAddresses,
    ...(data ?? []).map((row) => row.token_address).filter(Boolean),
  ]),
].slice(0, 100);


  console.log("Tracking", addresses.length, "tokens");

  let saved = 0;
  // Count why coins are skipped, so the log explains itself.
  const skipped = { dexError: 0, noLiquidity: 0, recentSnapshot: 0, failed: 0 };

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
  console.log("Skipped - saved less than 4 min ago:", skipped.recentSnapshot);
  console.log("Skipped - DEX Screener error:", skipped.dexError);
  console.log("Skipped - other failure:", skipped.failed);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
  
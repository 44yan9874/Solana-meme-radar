import "server-only";

// Name, logo and market numbers for many coins at once (DEX Screener,
// 30 coins per request). Each coin's biggest Solana pool is used.
export type TokenInfo = {
  name: string | null;
  symbol: string | null;
  imageUrl: string | null;
  priceUsd: number | null;
  marketCap: number | null;
  liquidity: number | null;
  change1h: number | null;
  dexUrl: string | null;
};

type Pair = {
  chainId?: string;
  url?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  priceChange?: { h1?: number };
  info?: { imageUrl?: string };
};

export async function getTokenInfo(mints: string[]) {
  const out = new Map<string, TokenInfo>();
  const batches: string[][] = [];
  for (let i = 0; i < mints.length; i += 30) batches.push(mints.slice(i, i + 30));

  await Promise.all(
    batches.map(async (batch) => {
      try {
        const response = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${batch.join(",")}`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const pairs = (await response.json()) as Pair[];
        if (!Array.isArray(pairs)) return;
        const best = new Map<string, Pair>();
        for (const p of pairs) {
          const mint = p.baseToken?.address;
          if (!mint || p.chainId !== "solana") continue;
          const cur = best.get(mint);
          if (!cur || (p.liquidity?.usd ?? 0) > (cur.liquidity?.usd ?? 0)) best.set(mint, p);
        }
        for (const [mint, p] of best) {
          out.set(mint, {
            name: p.baseToken?.name ?? null,
            symbol: p.baseToken?.symbol ?? null,
            imageUrl: p.info?.imageUrl ?? null,
            priceUsd: Number(p.priceUsd) || null,
            marketCap: p.marketCap || p.fdv || null,
            liquidity: p.liquidity?.usd ?? null,
            change1h: typeof p.priceChange?.h1 === "number" ? p.priceChange.h1 : null,
            dexUrl: p.url ?? null,
          });
        }
      } catch (error) {
        console.error("DEX Screener lookup failed:", error);
      }
    })
  );
  return out;
}

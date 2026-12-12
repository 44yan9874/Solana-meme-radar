import { NextResponse } from "next/server";
import {
  extractSocialLinks,
  calculateSocialScore,
  extractTwitterUsername,
  buildTwitterProfileUrl,
} from "@/social";

import { getSocialMetrics } from "@/lib/socialCache";
import { recordLiquiditySnapshot, getLiquidityDropPercent } from "@/lib/liquidity";
import { supabase } from "@/lib/supabase";
import { getTop10HolderPercent } from "@/lib/holders";
import {
  checkMarket,
  checkSafety,
  MONEY_FILTER,
  type FailReason,
} from "@/lib/moneyFilter";

export const dynamic = "force-dynamic";

type BoostedToken = {
  chainId?: string;
  tokenAddress: string;
  [key: string]: unknown;
};

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Coins to consider each refresh: recent Pump.fun graduates + boosted coins.
const GRADUATED_LIMIT = 60;
const BOOSTED_LIMIT = 20;
// Only the best few coins get the more expensive X check.
const FULL_SOCIAL_TOP = 5;

type DexPair = {
  chainId?: string;

  baseToken?: {
    name?: string;
    symbol?: string;
    address?: string;
  };

  info?: {
    websites?: {
      url?: string | null;
    }[];
    socials?: {
      type?: string | null;
      url?: string | null;
    }[];
  };

  priceUsd?: string;
  url?: string;
  marketCap?: number;
  fdv?: number;

  liquidity?: {
    usd?: number;
  };

  pairAddress?: string;

  volume?: {
    h1?: number;
    h24?: number;
  };

  priceChange?: {
    h1?: number;
    h24?: number;
  };

  txns?: {
    m5?: { buys?: number; sells?: number };
    h1?: { buys?: number; sells?: number };
    h24?: { buys?: number; sells?: number };
  };

  pairCreatedAt?: number;
};

export async function GET() {
  try {
    const candidates = await getCandidates();
    const pairsByMint = await getDexPairs(candidates);

    // Why coins were dropped, so the page can explain itself.
    const dropped: Record<FailReason | "too old" | "no pair", number> = {
      "no pair": 0,
      "too old": 0,
      "low liquidity": 0,
      "low volume": 0,
      "more sellers": 0,
      "price falling": 0,
      "liquidity pulled": 0,
      "whale-heavy": 0,
    };

    type Passed = {
      address: string;
      pairs: DexPair[];
      main: DexPair;
      ageMinutes: number;
    };
    const marketPassed: Passed[] = [];

    for (const address of candidates) {
      const pairs = pairsByMint.get(address) ?? [];
      const main = pairs[0];
      if (!main) {
        dropped["no pair"]++;
        continue;
      }

      // Judge age by the coin's FIRST pair: a new big pair on an old coin
      // would otherwise make the coin look new.
      const created = pairs
        .map((p) => p.pairCreatedAt)
        .filter((t): t is number => typeof t === "number" && t > 0);
      const firstPairAt = created.length ? Math.min(...created) : 0;
      if (!firstPairAt || Date.now() - firstPairAt > MAX_AGE_MS) {
        dropped["too old"]++;
        continue;
      }

      const fail = checkMarket(marketInput(main, null, null));
      if (fail) {
        dropped[fail]++;
        continue;
      }

      marketPassed.push({
        address,
        pairs,
        main,
        ageMinutes: Math.floor((Date.now() - firstPairAt) / 60000),
      });
    }

    const results: Array<{ score: number; [key: string]: unknown }> = [];

    // Check up to 5 coins at the same time instead of one by one.
    await runWithLimit(marketPassed, 5, async ({ address, main, ageMinutes }) => {
      try {
        const marketCap = main.marketCap || main.fdv || 0;
        const liquidity = main.liquidity?.usd || 0;
        const volume24h = main.volume?.h24 || 0;
        const change24h = main.priceChange?.h24 || 0;
        const buys24h = main.txns?.h24?.buys || 0;
        const sells24h = main.txns?.h24?.sells || 0;
        const buyPressure =
          buys24h + sells24h > 0 ? buys24h / (buys24h + sells24h) : 0;

        const [liquidityDropPercent, top10HolderPercent] = await Promise.all([
          getLiquidityDropPercent(address, liquidity),
          getTop10HolderPercent(address),
        ]);

        const fail = checkSafety(
          marketInput(main, liquidityDropPercent, top10HolderPercent)
        );
        if (fail) {
          dropped[fail]++;
          return;
        }

        await recordLiquiditySnapshot(address, liquidity);

        const socialLinks = extractSocialLinks(main);
        const twitterUsername = extractTwitterUsername(socialLinks.twitter);
        const social = await getSocialMetrics(
          address,
          twitterUsername,
          socialLinks.telegram,
          "profile"
        );

        const baseScore = calculateScore({
          marketCap,
          liquidity,
          volume24h,
          change24h,
          buys24h,
          sells24h,
          buyPressure,
          ageMinutes,
        });

        results.push({
          name: main.baseToken?.name || "Unknown",
          symbol: main.baseToken?.symbol || "UNKNOWN",
          address: main.baseToken?.address || address,
          priceUsd: main.priceUsd || "0",
          marketCap,
          liquidity,
          volume1h: main.volume?.h1 || 0,
          volume24h,
          change1h: main.priceChange?.h1 ?? null,
          change24h,
          buys24h,
          sells24h,
          buyPressure,
          ageMinutes,
          dexUrl: main.url || "#",
          liquidityDropPercent,
          top10HolderPercent,
          twitter: buildTwitterProfileUrl(twitterUsername),
          twitterUsername,
          telegram: socialLinks.telegram,
          website: socialLinks.website,
          baseScore,
          ...scoreWithSocial(baseScore, liquidity, liquidityDropPercent, socialLinks, social),
          // Kept for the second pass below.
          _socialLinks: socialLinks,
        });
      } catch (error) {
        console.error("Failed to process token:", error);
      }
    });

    results.sort((a, b) => b.score - a.score);

    // Second pass: the best few coins get the fuller (pricier) X check,
    // at most every 2 hours each, within the daily budget.
    await Promise.all(
      results.slice(0, FULL_SOCIAL_TOP).map(async (token) => {
        const links = token._socialLinks as ReturnType<typeof extractSocialLinks>;
        if (!token.twitterUsername) return;
        const social = await getSocialMetrics(
          token.address as string,
          token.twitterUsername as string,
          links.telegram,
          "full"
        );
        Object.assign(
          token,
          scoreWithSocial(
            token.baseScore as number,
            token.liquidity as number,
            token.liquidityDropPercent as number | null,
            links,
            social
          )
        );
      })
    );

    for (const token of results) delete token._socialLinks;
    results.sort((a, b) => b.score - a.score);

    return NextResponse.json({
      tokens: results,
      filter: {
        checked: candidates.length,
        passed: results.length,
        dropped,
        limits: MONEY_FILTER,
      },
    });
  } catch (error) {
    console.error(error);

    return NextResponse.json(
      {
        tokens: [],
        error: "Radar failed",
      },
      { status: 500 }
    );
  }
}

function marketInput(
  pair: DexPair,
  liquidityDropPercent: number | null,
  top10HolderPercent: number | null
) {
  return {
    liquidity: pair.liquidity?.usd || 0,
    volume1h: pair.volume?.h1 || 0,
    priceChange1h:
      typeof pair.priceChange?.h1 === "number" ? pair.priceChange.h1 : null,
    buys5m: pair.txns?.m5?.buys || 0,
    sells5m: pair.txns?.m5?.sells || 0,
    buys1h: pair.txns?.h1?.buys || 0,
    sells1h: pair.txns?.h1?.sells || 0,
    liquidityDropPercent,
    top10HolderPercent,
  };
}

function scoreWithSocial(
  baseScore: number,
  liquidity: number,
  liquidityDropPercent: number | null,
  socialLinks: ReturnType<typeof extractSocialLinks>,
  social: Awaited<ReturnType<typeof getSocialMetrics>>
) {
  const socialScore = calculateSocialScore(socialLinks, {
    twitterFollowers: social.twitterFollowers,
    twitterEngagement: social.twitterEngagement,
    telegramMembers: social.telegramMembers,
    mentions24h: social.mentions24h,
  });

  const combinedScore = Math.round(baseScore * 0.75 + socialScore.score * 0.25);

  // Liquidity protection for live trading tokens
  const liquidityCap =
    !Number.isFinite(liquidity) || liquidity <= 0 ? 10 :
    liquidity < 1_000 ? 20 :
    liquidity < 5_000 ? 35 :
    liquidity < 10_000 ? 55 :
    100;

  const score = Math.max(0, Math.min(combinedScore, liquidityCap));

  const liquidityDropPenalty =
    liquidityDropPercent === null ? 0 :
    liquidityDropPercent >= 50 ? 30 :
    liquidityDropPercent >= 30 ? 15 :
    liquidityDropPercent >= 15 ? 5 :
    0;

  return {
    score: Math.max(0, score - liquidityDropPenalty),
    liquidityDropPenalty,
    socialScore: socialScore.score,
    socialBreakdown: socialScore.breakdown,
    telegramMembers: social.telegramMembers,
    twitterFollowers: social.twitterFollowers,
    mentions24h: social.mentions24h,
    twitterAccountCreatedAt: social.twitterAccountCreatedAt,
    socialCheckedAt: social.checkedAt,
  };
}

// Recent Pump.fun graduates (from the launches table) + DEX Screener's
// boosted coins.
async function getCandidates(): Promise<string[]> {
  const graduated: string[] = [];
  if (supabase) {
    const { data, error } = await supabase
      .from("launches")
      .select("mint")
      .eq("status", "GRADUATED")
      .gte("graduated_at", new Date(Date.now() - MAX_AGE_MS).toISOString())
      .order("graduated_at", { ascending: false })
      .limit(GRADUATED_LIMIT);
    if (error) console.error("Launches read error:", error.message);
    for (const row of data ?? []) if (row.mint) graduated.push(row.mint);
  }

  let boosted: string[] = [];
  try {
    const response = await fetch(
      "https://api.dexscreener.com/token-boosts/latest/v1",
      { headers: { Accept: "application/json" }, cache: "no-store" }
    );
    if (response.ok) {
      const tokens = (await response.json()) as BoostedToken[];
      boosted = tokens
        .filter((t) => t.chainId === "solana" && t.tokenAddress)
        .map((t) => t.tokenAddress)
        .slice(0, BOOSTED_LIMIT);
    }
  } catch (error) {
    console.error("Boosted list failed:", error);
  }

  return [...new Set([...graduated, ...boosted])];
}

// Looks up coins 30 at a time (DEX Screener's limit) and returns each
// coin's Solana pairs, biggest liquidity first.
async function getDexPairs(mints: string[]) {
  const byMint = new Map<string, DexPair[]>();
  const batches: string[][] = [];
  for (let i = 0; i < mints.length; i += 30) batches.push(mints.slice(i, i + 30));

  await Promise.all(
    batches.map(async (batch) => {
      try {
        const response = await fetch(
          `https://api.dexscreener.com/tokens/v1/solana/${batch.join(",")}`,
          { cache: "no-store" }
        );
        if (!response.ok) return;
        const pairs = (await response.json()) as DexPair[];
        if (!Array.isArray(pairs)) return;
        for (const pair of pairs) {
          const mint = pair.baseToken?.address;
          if (!mint || pair.chainId !== "solana") continue;
          const list = byMint.get(mint) ?? [];
          list.push(pair);
          byMint.set(mint, list);
        }
      } catch (error) {
        console.error("DEX Screener lookup failed:", error);
      }
    })
  );

  for (const list of byMint.values()) {
    list.sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  }
  return byMint;
}

function calculateScore({
  marketCap,
  liquidity,
  volume24h,
  change24h,
  buys24h,
sells24h,
buyPressure,
  ageMinutes,
}: {
  marketCap: number;
  liquidity: number;
  volume24h: number;
  change24h: number;
  buys24h: number;
sells24h: number;
buyPressure: number;
  ageMinutes: number;
}) {
  let score = 0;

  // NEW LAUNCH — max 20
  if (ageMinutes > 0 && ageMinutes <= 10) {
    score += 20;
  } else if (ageMinutes <= 30) {
    score += 17;
  } else if (ageMinutes <= 60) {
    score += 14;
  } else if (ageMinutes <= 180) {
    score += 10;
  } else if (ageMinutes <= 720) {
    score += 5;
  }

  // MARKET CAP — max 20
  if (marketCap >= 25_000 && marketCap < 75_000) {
    score += 20;
  } else if (marketCap >= 75_000 && marketCap < 150_000) {
    score += 18;
  } else if (marketCap >= 150_000 && marketCap < 300_000) {
    score += 14;
  } else if (marketCap >= 300_000 && marketCap < 500_000) {
    score += 10;
  } else if (marketCap > 0 && marketCap < 25_000) {
    score += 6;
  }

  // LIQUIDITY — max 20
  if (liquidity >= 75_000) {
    score += 20;
  } else if (liquidity >= 40_000) {
    score += 18;
  } else if (liquidity >= 20_000) {
    score += 14;
  } else if (liquidity >= 10_000) {
    score += 9;
  } else if (liquidity >= 5_000) {
    score += 4;
  }

  // VOLUME — max 20
  if (volume24h >= 500_000) {
    score += 20;
  } else if (volume24h >= 250_000) {
    score += 18;
  } else if (volume24h >= 100_000) {
    score += 15;
  } else if (volume24h >= 50_000) {
    score += 11;
  } else if (volume24h >= 20_000) {
    score += 7;
  } else if (volume24h >= 5_000) {
    score += 3;
  }

  // MOMENTUM — max 20
  if (change24h >= 20 && change24h < 100) {
    score += 12;
  } else if (change24h >= 100 && change24h < 300) {
    score += 18;
  } else if (change24h >= 300 && change24h < 1000) {
    score += 20;
  } else if (change24h >= 1000) {
    score += 10;
  } else if (change24h > 0) {
    score += 6;
  }

  // BUY PRESSURE - max 10
const totalTxns = buys24h + sells24h;

if (totalTxns >= 20) {
  if (buyPressure >= 0.60 && buyPressure <= 0.75) {
    score += 10;
  } else if (buyPressure > 0.50 && buyPressure < 0.60) {
    score += 6;
  } else if (buyPressure > 0.75 && buyPressure <= 0.90) {
    score += 5;
  } else if (buyPressure < 0.40) {
    score -= 8;
  }
}

  // RISK PENALTIES
  if (liquidity < 5_000) {
    score -= 20;
  }

  if (marketCap > 0 && marketCap < 10_000) {
    score -= 10;
  }

  if (change24h <= -50) {
    score -= 15;
  } else if (change24h <= -25) {
    score -= 8;
  }

  return Math.max(0, Math.min(score, 100));
}

// Runs `worker` over `items`, at most `limit` at a time.
async function runWithLimit<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
) {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const item = items[next++];
        await worker(item);
      }
    }
  );
  await Promise.all(runners);
}

import { NextResponse } from "next/server";
import {
  extractSocialLinks,
  calculateSocialScore,
  extractTwitterUsername,
  buildTwitterProfileUrl,
} from "@/social";

import { getSocialMetrics } from "@/lib/socialCache";
import { recordLiquiditySnapshot, getLiquidityDropPercent } from "@/lib/liquidity";
 type BoostedToken = {
  chainId?: string;
  tokenAddress: string;
  [key: string]: unknown;
};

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

  volume?: {
    h24?: number;
  };

  priceChange?: {
    h24?: number;
  };

  txns?: {
    h24?: {
      buys?: number;
      sells?: number;
    };
  };

  pairCreatedAt?: number;
};

export async function GET() {
  try {
    const response = await fetch(
      "https://api.dexscreener.com/token-boosts/latest/v1",
      {
        headers: {
          Accept: "application/json",
        },
        cache: "no-store",
      }
    );

    if (!response.ok) {
      throw new Error("DEX Screener request failed");
    }

    const boostedTokens = (await response.json()) as BoostedToken[];

    const solanaTokens = Array.from(
 new Map<string, BoostedToken>(
  boostedTokens
    .filter((token) => token.chainId === "solana")
    .map((token) => [token.tokenAddress, token])
  ).values()
).slice(0, 20);

    const results: Array<{ score: number; [key: string]: unknown }> = [];

    // Check up to 5 coins at the same time instead of one by one
    await runWithLimit(solanaTokens, 5, async (token) => {
      try {
        const pairResponse = await fetch(
          `https://api.dexscreener.com/latest/dex/tokens/${token.tokenAddress}`,
          {
            cache: "no-store",
          }
        );

        if (!pairResponse.ok) {
          return;
        }

        const pairData = (await pairResponse.json()) as { pairs?: DexPair[] };
const pairs = pairData.pairs || [];

const solanaPair = pairs
  .filter((pair) => pair.chainId === "solana")
  .sort(
    (a, b) =>
              (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0)
          )[0];

        if (!solanaPair) {
          return;
        }

const marketCap = solanaPair.marketCap || solanaPair.fdv || 0;
const liquidity = solanaPair.liquidity?.usd || 0;
const volume24h = solanaPair.volume?.h24 || 0;
const change24h = solanaPair.priceChange?.h24 || 0;
const buys24h = solanaPair.txns?.h24?.buys || 0;
const sells24h = solanaPair.txns?.h24?.sells || 0;
const buyPressure = buys24h + sells24h > 0
  ? buys24h / (buys24h + sells24h)
  : 0;
// Use the coin's FIRST pair to judge its age. The biggest pair can be
// brand new even when the coin itself is old, which let old coins through.
const pairCreatedTimes = pairs
  .filter((pair) => pair.chainId === "solana" && pair.pairCreatedAt)
  .map((pair) => pair.pairCreatedAt as number);
const pairCreatedAt = pairCreatedTimes.length
  ? Math.min(...pairCreatedTimes)
  : 0;

const ageMinutes = pairCreatedAt
  ? Math.max(0, Math.floor((Date.now() - pairCreatedAt) / 60000))
  : 0;
  const MAX_AGE_MINUTES = 24 * 60;

if (!pairCreatedAt || ageMinutes > MAX_AGE_MINUTES) {
  return;
}

const liquidityDropPercent = await getLiquidityDropPercent(
  token.tokenAddress,
  liquidity
);

await recordLiquiditySnapshot(token.tokenAddress, liquidity);
const socialLinks = extractSocialLinks(solanaPair);
const twitterUsername = extractTwitterUsername(socialLinks.twitter);
const twitterProfileUrl = buildTwitterProfileUrl(twitterUsername);
// Saved social numbers, re-checked at most every 30 minutes per coin.
const social = await getSocialMetrics(
  token.tokenAddress,
  twitterUsername,
  socialLinks.telegram
);
const telegramMembers = social.telegramMembers;
const socialMetrics = {
  twitterFollowers: social.twitterFollowers,
  twitterEngagement: social.twitterEngagement,
  telegramMembers,
  mentions24h: social.mentions24h,
};
const socialScore = calculateSocialScore(
  socialLinks,
  socialMetrics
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

const combinedScore = Math.round(
  baseScore * 0.75 + socialScore.score * 0.25
);

// Liquidity protection for live trading tokens
const liquidityCap =
  !Number.isFinite(liquidity) || liquidity <= 0 ? 10 :
  liquidity < 1_000 ? 20 :
  liquidity < 5_000 ? 35 :
  liquidity < 10_000 ? 55 :
  100;

const score = Math.max(
  0,
  Math.min(combinedScore, liquidityCap)
);

const liquidityDropPenalty =
  liquidityDropPercent === null ? 0 :
  liquidityDropPercent >= 50 ? 30 :
  liquidityDropPercent >= 30 ? 15 :
  liquidityDropPercent >= 15 ? 5 :
  0;

const finalScore = Math.max(0, score - liquidityDropPenalty);

        results.push({
          name: solanaPair.baseToken?.name || "Unknown",
          symbol: solanaPair.baseToken?.symbol || "UNKNOWN",
          address:
            solanaPair.baseToken?.address || token.tokenAddress,
          priceUsd: solanaPair.priceUsd || "0",
          marketCap,
          liquidity,
          volume24h,
          change24h,
          buys24h,
sells24h,
buyPressure,
          ageMinutes,
          dexUrl: solanaPair.url || "#",
          score: finalScore,
          liquidityDropPercent,
liquidityDropPenalty,
         twitter: twitterProfileUrl,
twitterUsername,
telegram: socialLinks.telegram,
telegramMembers,
website: socialLinks.website,
socialScore: socialScore.score,
socialBreakdown: socialScore.breakdown,
twitterAccountCreatedAt: social.twitterAccountCreatedAt,
socialCheckedAt: social.checkedAt,
        });
      } catch (error) {
        console.error("Failed to process token:", error);
      }
    });

    results.sort((a, b) => b.score - a.score);

    return NextResponse.json({
      tokens: results,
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

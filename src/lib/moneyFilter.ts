// The "money filter": a coin only reaches the radar (and only gets paid
// X checks) if real money is moving in it. All limits are in one place
// so they're easy to tune.
export const MONEY_FILTER = {
  minLiquidityUsd: 10_000,
  minVolume1hUsd: 25_000,
  // Price may not have fallen more than this in the last hour.
  maxPriceDrop1hPercent: -10,
  // Liquidity may not have dropped more than this in the last hour.
  maxLiquidityDropPercent: 30,
  // Top 10 ordinary wallets (pools excluded) may hold at most this share.
  maxTop10HolderPercent: 50,
  // Only judge buyers vs sellers once there are enough trades.
  minTradesToJudge: 10,
};

export type MoneyFilterInput = {
  liquidity: number;
  volume1h: number;
  priceChange1h: number | null;
  buys5m: number;
  sells5m: number;
  buys1h: number;
  sells1h: number;
  liquidityDropPercent: number | null;
  top10HolderPercent: number | null;
};

export type FailReason =
  | "low liquidity"
  | "low volume"
  | "more sellers"
  | "price falling"
  | "liquidity pulled"
  | "whale-heavy";

// Cheap checks that need only DEX Screener data.
export function checkMarket(input: MoneyFilterInput): FailReason | null {
  const f = MONEY_FILTER;

  if (input.liquidity < f.minLiquidityUsd) return "low liquidity";
  if (input.volume1h < f.minVolume1hUsd) return "low volume";

  if (
    input.buys1h + input.sells1h >= f.minTradesToJudge &&
    input.sells1h > input.buys1h
  ) {
    return "more sellers";
  }
  if (
    input.buys5m + input.sells5m >= f.minTradesToJudge &&
    input.sells5m > input.buys5m
  ) {
    return "more sellers";
  }

  if (
    input.priceChange1h !== null &&
    input.priceChange1h < f.maxPriceDrop1hPercent
  ) {
    return "price falling";
  }

  return null;
}

// Checks that need our own database or Helius; run only on coins that
// already passed checkMarket.
export function checkSafety(input: MoneyFilterInput): FailReason | null {
  const f = MONEY_FILTER;

  if (
    input.liquidityDropPercent !== null &&
    input.liquidityDropPercent > f.maxLiquidityDropPercent
  ) {
    return "liquidity pulled";
  }

  if (
    input.top10HolderPercent !== null &&
    input.top10HolderPercent > f.maxTop10HolderPercent
  ) {
    return "whale-heavy";
  }

  return null;
}

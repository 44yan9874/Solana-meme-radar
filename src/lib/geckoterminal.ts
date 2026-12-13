import "server-only";

// GeckoTerminal's free public API (no key). It allows about 30 calls a
// minute per server, so every answer is cached briefly in memory.
const BASE = "https://api.geckoterminal.com/api/v2/networks/solana";

const cache = new Map<string, { at: number; data: unknown }>();

async function cachedGet<T>(path: string, ttlMs: number): Promise<T | null> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data as T;

  try {
    const response = await fetch(`${BASE}${path}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) {
      // Rate-limited or not found: fall back to the last answer if we have one.
      return (hit?.data as T) ?? null;
    }
    const data = (await response.json()) as T;
    cache.set(path, { at: Date.now(), data });
    // Keep the cache small.
    if (cache.size > 300) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) cache.delete(oldest[0]);
    }
    return data;
  } catch {
    return (hit?.data as T) ?? null;
  }
}

export const TIMEFRAMES = {
  "1m": { path: "minute", aggregate: 1, limit: 120, ttl: 20_000 },
  "5m": { path: "minute", aggregate: 5, limit: 144, ttl: 30_000 },
  "15m": { path: "minute", aggregate: 15, limit: 96, ttl: 60_000 },
  "1h": { path: "hour", aggregate: 1, limit: 168, ttl: 120_000 },
  "4h": { path: "hour", aggregate: 4, limit: 180, ttl: 300_000 },
  "1d": { path: "day", aggregate: 1, limit: 365, ttl: 600_000 },
} as const;

export type Timeframe = keyof typeof TIMEFRAMES;

export type Candle = {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export async function getCandles(pool: string, timeframe: Timeframe, limit?: number) {
  const tf = TIMEFRAMES[timeframe];
  const count = Math.min(limit ?? tf.limit, tf.limit);
  const data = await cachedGet<{
    data?: { attributes?: { ohlcv_list?: number[][] } };
  }>(`/pools/${pool}/ohlcv/${tf.path}?aggregate=${tf.aggregate}&limit=${count}&currency=usd`, tf.ttl);

  const list = data?.data?.attributes?.ohlcv_list ?? [];
  return list
    .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
    .filter((c) => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite))
    .sort((a, b) => a.time - b.time) as Candle[];
}

export type Trade = {
  kind: "buy" | "sell";
  usd: number;
  priceUsd: number | null;
  time: string;
  tx: string;
  wallet: string | null;
};

type RawTrade = {
  attributes?: {
    kind?: string;
    volume_in_usd?: string;
    price_to_in_usd?: string;
    price_from_in_usd?: string;
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
  };
};

export async function getTrades(pool: string, limit = 20): Promise<Trade[]> {
  const data = await cachedGet<{ data?: RawTrade[] }>(`/pools/${pool}/trades`, 20_000);
  return (data?.data ?? [])
    .map((t) => {
      const a = t.attributes ?? {};
      const kind = a.kind === "sell" ? "sell" : "buy";
      // For a buy the coin is what's received ("to"); for a sell, what's paid ("from").
      const price = Number(kind === "buy" ? a.price_to_in_usd : a.price_from_in_usd);
      return {
        kind,
        usd: Number(a.volume_in_usd) || 0,
        priceUsd: Number.isFinite(price) ? price : null,
        time: a.block_timestamp ?? "",
        tx: a.tx_hash ?? "",
        wallet: a.tx_from_address ?? null,
      } as Trade;
    })
    .filter((t) => t.time && t.tx)
    .slice(0, limit);
}

// Solana addresses are base58, 32-44 characters.
export function isSolanaAddress(value: string | null | undefined): value is string {
  return !!value && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
}

export type TradeStats = {
  trades: number; // trades looked at (up to the latest 300)
  wallets: number; // different wallets among them
  buyers: number; // different wallets that bought
  minutes: number; // how many minutes those trades cover
};

// Real buyers vs bots: how many different wallets are behind the latest
// trades. 300 trades from 20 wallets is fake activity.
export async function getTradeStats(pool: string): Promise<TradeStats | null> {
  const data = await cachedGet<{ data?: RawTrade[] }>(`/pools/${pool}/trades`, 60_000);
  const list = (data?.data ?? []).map((t) => t.attributes ?? {});
  if (list.length < 20) return null;
  const wallets = new Set<string>();
  const buyers = new Set<string>();
  let oldest = Infinity;
  let newest = 0;
  for (const t of list) {
    if (t.tx_from_address) {
      wallets.add(t.tx_from_address);
      if (t.kind === "buy") buyers.add(t.tx_from_address);
    }
    const at = Date.parse(t.block_timestamp ?? "");
    if (Number.isFinite(at)) {
      oldest = Math.min(oldest, at);
      newest = Math.max(newest, at);
    }
  }
  return {
    trades: list.length,
    wallets: wallets.size,
    buyers: buyers.size,
    minutes: Number.isFinite(oldest) ? Math.max(1, Math.round((newest - oldest) / 60_000)) : 0,
  };
}

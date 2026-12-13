import { NextResponse } from "next/server";

import { supabase } from "@/lib/supabase";
import { calculateSocialScore, extractSocialLinks } from "../../../social";

// New Pump.fun coins are saved to the "launches" table by
// scripts/watch-launches.ts. This route only reads that table and adds
// live market numbers from DEX Screener - no Helius calls.

export const dynamic = "force-dynamic";

const NEW_LIMIT = 30;
const GRADUATED_LIMIT = 20;
const GRADUATED_WINDOW_MS = 24 * 60 * 60 * 1000;
// DEX Screener accepts up to 30 coins per request.
const DEX_BATCH = 30;

type LaunchRow = {
  mint: string;
  name: string | null;
  symbol: string | null;
  signature: string | null;
  status: "NEW" | "GRADUATED";
  created_at: string | null;
  graduated_at: string | null;
};

type DexPair = {
  chainId?: string;
  url?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  priceChange?: { h24?: number };
  info?: {
    imageUrl?: string;
    websites?: { url?: string | null }[];
    socials?: { type?: string | null; url?: string | null }[];
  };
};

const COLUMNS = "mint, name, symbol, signature, status, created_at, graduated_at";

export async function GET() {
  if (!supabase) {
    return NextResponse.json(
      { launches: [], error: "Supabase not configured" },
      { status: 500 }
    );
  }

  const graduatedSince = new Date(Date.now() - GRADUATED_WINDOW_MS).toISOString();

  const [newResult, graduatedResult] = await Promise.all([
    supabase
      .from("launches")
      .select(COLUMNS)
      .eq("status", "NEW")
      .order("created_at", { ascending: false })
      .limit(NEW_LIMIT),
    supabase
      .from("launches")
      .select(COLUMNS)
      .eq("status", "GRADUATED")
      .gte("graduated_at", graduatedSince)
      .order("graduated_at", { ascending: false })
      .limit(GRADUATED_LIMIT),
  ]);

  const error = newResult.error || graduatedResult.error;
  if (error) {
    console.error("Launches read error:", error.message);
    return NextResponse.json(
      { launches: [], error: "Launch list unavailable" },
      { status: 500 }
    );
  }

  const rows = [
    ...((graduatedResult.data ?? []) as LaunchRow[]),
    ...((newResult.data ?? []) as LaunchRow[]),
  ];

  const pairsByMint = await getDexPairs(rows.map((row) => row.mint));
  const now = Date.now();

  const launches = rows.map((row) => {
    const pair = pairsByMint.get(row.mint);
    const createdMs = row.created_at ? new Date(row.created_at).getTime() : now;
    const ageSeconds = Math.max(0, Math.floor((now - createdMs) / 1000));
    const links = pair
      ? extractSocialLinks(pair)
      : { website: null, twitter: null, telegram: null };

    return {
      mint: row.mint,
      name: pair?.baseToken?.name || row.name || undefined,
      symbol: pair?.baseToken?.symbol || row.symbol || undefined,
      ageSeconds,
      age: formatAge(ageSeconds),
      launchpad: "Pump.fun",
      dexStatus: row.status,
      graduatedAt: row.graduated_at,
      marketCap: pair ? pair.marketCap || pair.fdv || 0 : undefined,
      liquidity: pair?.liquidity?.usd,
      volume24h: pair?.volume?.h24,
      change24h: pair?.priceChange?.h24,
      ...links,
      socialScore: pair ? calculateSocialScore(links).score : undefined,
      tokenUrl: `https://solscan.io/token/${row.mint}`,
      transactionUrl: row.signature
        ? `https://solscan.io/tx/${row.signature}`
        : undefined,
      dexUrl: pair?.url,
      imageUrl: pair?.info?.imageUrl ?? null,
    };
  });

  return NextResponse.json({
    launches,
    count: launches.length,
    source: "PumpPortal live feed (saved in Supabase)",
  });
}

// Looks up many coins at once and keeps each coin's biggest Solana pair.
async function getDexPairs(mints: string[]) {
  const byMint = new Map<string, DexPair>();

  const batches: string[][] = [];
  for (let i = 0; i < mints.length; i += DEX_BATCH) {
    batches.push(mints.slice(i, i + DEX_BATCH));
  }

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
          const current = byMint.get(mint);
          if (!current || (pair.liquidity?.usd ?? 0) > (current.liquidity?.usd ?? 0)) {
            byMint.set(mint, pair);
          }
        }
      } catch (error) {
        console.error("DEX Screener lookup failed:", error);
      }
    })
  );

  return byMint;
}

function formatAge(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
}

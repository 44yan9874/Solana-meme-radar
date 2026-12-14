export type Flag = { text: string; level: "red" | "yellow" };

export type ScoreBreakdown = {
  moneyFlow: number;
  momentum: number;
  safety: number;
  social: number;
  penalty: number;
  room?: number;
};

export type Token = {
  name: string;
  symbol: string;
  address: string;
  imageUrl?: string | null;
  offensiveName?: boolean;
  pairAddress?: string | null;
  dexId?: string | null;
  priceUsd: string;
  marketCap: number;
  liquidity: number;
  volume1h?: number;
  volume24h: number;
  change1h?: number | null;
  change24h: number;
  buys24h?: number;
  sells24h?: number;
  ageMinutes: number;
  dexUrl: string;
  liquidityDropPercent: number | null;
  top10HolderPercent?: number | null;
  bundlePct?: number | null;
  creatorPct?: number | null;
  tradesSampled?: number | null;
  tradeWallets?: number | null;
  tradeMinutes?: number | null;
  twitter: string | null;
  twitterUsername?: string | null;
  telegram: string | null;
  website: string | null;
  telegramMembers: number | null;
  twitterFollowers?: number | null;
  mentions24h?: number | null;
  twitterAccountCreatedAt?: string | null;
  twitterAccountAgeDays?: number | null;
  socialScore: number;
  score: number;
  scoreBreakdown?: ScoreBreakdown;
  flags?: Flag[];
};

export type FilterSummary = {
  checked: number;
  passed: number;
  dropped: Record<string, number>;
};

export type Launch = {
  mint: string;
  age: string;
  ageSeconds: number;
  dexStatus: "NEW" | "GRADUATED";
  tokenUrl: string;
  name?: string;
  symbol?: string;
  imageUrl?: string | null;
  marketCap?: number;
  liquidity?: number;
  dexUrl?: string;
  socialScore?: number;
  volume1h?: number;
  volume24h?: number;
  copies?: number;
  offensiveName?: boolean;
};

export type LaunchSummary = {
  checked: number;
  hidden: { dead: number; quiet: number; copycats: number; fake?: number };
};

export type Stats = {
  launchesLastHour: number | null;
  launches24h: number | null;
  graduated24h: number | null;
  alerts24h: number | null;
  recentAlerts: {
    token_address: string;
    symbol: string | null;
    score: number | null;
    alerted_at: string;
    kind?: "confirmed" | "early";
  }[];
  // Coins that scored high enough to alert but the rug check stopped.
  // null = the rug_blocks table hasn't been created in Supabase yet.
  rugBlocks?: {
    token_address: string;
    symbol: string | null;
    kind: string;
    reasons: string[];
    blocked_at: string;
  }[] | null;
  sources: {
    pumpfun: string | null;
    liquidity: string | null;
    x: string | null;
    telegram: string | null;
  };
  history?: {
    launchesPerHour: number[];
    checked: number[];
    passed: number[];
    high: number[];
  };
  // Worked out on the server: did each source produce data recently?
  online: { pumpfun: boolean; liquidity: boolean; x: boolean };
  sol: { priceUsd: number; change24h: number | null; pool: string | null } | null;
};

export type Risk = "Low" | "Medium" | "High";

export function riskOf(token: Token): Risk {
  const flags = token.flags ?? [];
  if (flags.some((f) => f.level === "red")) return "High";
  if (flags.some((f) => f.level === "yellow")) return "Medium";
  return "Low";
}

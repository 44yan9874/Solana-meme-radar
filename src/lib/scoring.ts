// SMR score (0-100) for coins that already passed the money filter.
//
//   Money flow  35  - how much is traded, vs the pool, and who's buying
//   Momentum    20  - recent price moves (rewards early, not late pumps)
//   Safety      25  - pool size, pool vs market cap, whale holdings
//   Social      20  - X, Telegram, website, followers, mentions
//
// Plus "room to grow" (+5 under $75K market cap, down to -25 over $1M),
// then penalties and warning flags. All limits here are a starting point
// to tune once we have real results.

export type ScoreInput = {
  ageMinutes: number;
  marketCap: number;
  liquidity: number;
  volume1h: number;
  change5m: number | null;
  change1h: number | null;
  change24h: number;
  buys1h: number;
  sells1h: number;
  liquidityDropPercent: number | null;
  top10HolderPercent: number | null;
  hasX: boolean;
  hasTelegram: boolean;
  hasWebsite: boolean;
  twitterFollowers: number | null;
  twitterAccountCreatedAt: string | null;
  mentions24h: number | null;
  telegramMembers: number | null;
  // Launch: % of supply bought in the launch block by wallets other than
  // the creator (bundles), and by the creator.
  bundlePct?: number | null;
  creatorPct?: number | null;
  // Latest trades: how many trades, from how many different wallets.
  tradesSampled?: number | null;
  tradeWallets?: number | null;
};

export type Flag = { text: string; level: "red" | "yellow" };

export type ScoreResult = {
  score: number;
  breakdown: {
    moneyFlow: number;
    momentum: number;
    safety: number;
    social: number;
    penalty: number;
    room: number;
  };
  flags: Flag[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function scoreCoin(c: ScoreInput): ScoreResult {
  const flags: Flag[] = [];

  // --- Money flow (35) ---------------------------------------------------
  let moneyFlow = 0;
  moneyFlow +=
    c.volume1h >= 500_000 ? 15 :
    c.volume1h >= 250_000 ? 12 :
    c.volume1h >= 100_000 ? 9 :
    c.volume1h >= 50_000 ? 6 :
    c.volume1h >= 25_000 ? 3 : 0;

  // Turnover: how many times the pool's worth was traded in the last hour.
  const turnover = c.liquidity > 0 ? c.volume1h / c.liquidity : 0;
  moneyFlow +=
    turnover >= 10 ? 10 :
    turnover >= 5 ? 8 :
    turnover >= 2 ? 5 :
    turnover >= 1 ? 2 : 0;

  const trades1h = c.buys1h + c.sells1h;
  const buyShare = trades1h > 0 ? c.buys1h / trades1h : 0;
  if (trades1h >= 20) {
    moneyFlow +=
      buyShare > 0.9 ? 2 :
      buyShare > 0.75 ? 6 :
      buyShare >= 0.55 ? 10 :
      buyShare >= 0.5 ? 6 : 0;
    if (buyShare > 0.9) {
      flags.push({ text: "Odd trading: almost only buys", level: "yellow" });
    }
  }

  // --- Momentum (20) -----------------------------------------------------
  let momentum = 0;
  const h1 = c.change1h;
  if (h1 !== null) {
    momentum +=
      h1 > 300 ? 3 :
      h1 > 100 ? 8 :
      h1 >= 10 ? 12 :
      h1 >= 0 ? 5 : 0;
  }
  const m5 = c.change5m;
  if (m5 !== null) {
    momentum += m5 > 0 ? 8 : m5 >= -5 ? 4 : 0;
  }
  if (c.change24h > 1000) {
    flags.push({ text: "Already pumped over 1000%", level: "yellow" });
  }

  // --- Safety (25) -------------------------------------------------------
  let safety = 0;
  safety +=
    c.liquidity >= 75_000 ? 10 :
    c.liquidity >= 40_000 ? 8 :
    c.liquidity >= 20_000 ? 6 :
    c.liquidity >= 10_000 ? 4 : 0;

  const poolRatio = c.marketCap > 0 ? c.liquidity / c.marketCap : 0;
  safety += poolRatio >= 0.15 ? 5 : poolRatio >= 0.08 ? 3 : 0;
  if (c.marketCap > 0 && poolRatio < 0.05) {
    flags.push({ text: "Thin pool for its market cap", level: "yellow" });
  }

  const top10 = c.top10HolderPercent;
  if (top10 === null) {
    safety += 5; // unknown: neither reward nor punish fully
  } else {
    safety += top10 <= 20 ? 10 : top10 <= 30 ? 7 : top10 <= 40 ? 4 : 0;
    if (top10 > 35) {
      flags.push({ text: `Top 10 wallets hold ${top10}%`, level: "red" });
    }
  }

  // --- Social (20) -------------------------------------------------------
  let x = 0;
  if (c.hasX) {
    x = 4;
    const f = c.twitterFollowers;
    if (f !== null) x += f >= 5_000 ? 4 : f >= 1_000 ? 3 : f >= 200 ? 1 : 0;
  }
  let mentions = 0;
  if (c.mentions24h !== null) {
    // One page of results is ~20, so 20 means "20 or more".
    mentions = c.mentions24h >= 20 ? 4 : c.mentions24h >= 5 ? 2 : 0;
  }
  let telegram = 0;
  if (c.hasTelegram) {
    telegram = 2;
    const m = c.telegramMembers;
    if (m !== null) telegram += m >= 1_000 ? 2 : m >= 250 ? 1 : 0;
  }
  const website = c.hasWebsite ? 2 : 0;
  const social = Math.min(20, x + mentions + telegram + website);

  // --- Penalties ---------------------------------------------------------
  let penalty = 0;

  // A years-old X account for a coin launched today is often a renamed,
  // recycled account with bought followers.
  if (c.twitterAccountCreatedAt && c.ageMinutes < 24 * 60) {
    const accountAgeMs = Date.now() - new Date(c.twitterAccountCreatedAt).getTime();
    if (accountAgeMs > 180 * DAY_MS) {
      penalty += 15;
      flags.push({ text: "Old X account (may be recycled)", level: "red" });
    }
  }

  const drop = c.liquidityDropPercent;
  if (drop !== null && drop >= 15) {
    const p = drop >= 50 ? 30 : drop >= 30 ? 15 : 5;
    penalty += p;
    flags.push({
      text: `Liquidity down ${Math.round(drop)}% in 1h`,
      level: drop >= 30 ? "red" : "yellow",
    });
  }

  // Insiders at launch: the creator's buy plus wallets that bought in the
  // very same block. In the coins checked so far, rugs had 40-50% here.
  if (c.bundlePct != null || c.creatorPct != null) {
    const creator = c.creatorPct ?? 0;
    const insiders = (c.bundlePct ?? 0) + creator;
    if (insiders >= 40) {
      penalty += 20;
      flags.push({ text: `Insiders bought ${Math.round(insiders)}% at launch`, level: "red" });
    } else if (creator >= 20) {
      penalty += 15;
      flags.push({ text: `Creator bought ${Math.round(creator)}% at launch`, level: "red" });
    } else if (insiders >= 25) {
      penalty += 5;
      flags.push({ text: `Insiders bought ${Math.round(insiders)}% at launch`, level: "yellow" });
    }
  }

  // Bots: lots of trades from very few wallets.
  if (c.tradesSampled && c.tradeWallets && c.tradesSampled >= 100) {
    const perWallet = c.tradesSampled / c.tradeWallets;
    if (perWallet >= 8) {
      penalty += 10;
      flags.push({
        text: `Bot-like trading: ${c.tradesSampled} trades from ${c.tradeWallets} wallets`,
        level: "red",
      });
    } else if (perWallet >= 5) {
      penalty += 4;
      flags.push({ text: "Few real buyers for the amount of trading", level: "yellow" });
    }
  }

  // Room to grow: 3x from $50K needs far less new money than 3x from $500K.
  let room = 0;
  if (c.marketCap > 0) {
    if (c.marketCap <= 75_000) room = 5;
    else if (c.marketCap > 1_000_000) room = -25;
    else if (c.marketCap > 300_000) room = -15;
    else if (c.marketCap > 150_000) room = -5;
    if (c.marketCap > 300_000) {
      flags.push({ text: "Already big: less room for a 3x", level: "yellow" });
    }
  }

  let score = moneyFlow + momentum + safety + social + room - penalty;

  // No X, Telegram or website at all: often a quick rug. Cap the score.
  if (!c.hasX && !c.hasTelegram && !c.hasWebsite) {
    score = Math.min(score, 45);
    flags.push({ text: "No socials", level: "red" });
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    breakdown: { moneyFlow, momentum, safety, social, penalty, room },
    flags,
  };
}

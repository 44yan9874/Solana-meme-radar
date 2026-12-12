import "server-only";
import { supabase } from "@/lib/supabase";
import { getTwitterMetrics, type TwitterCheckMode } from "@/lib/twitter";
import { getTelegramMetrics } from "@/lib/telegram";

// X data (via SocialData) costs money, so:
//  - every coin that passes the money filter gets a cheap "profile" check,
//    at most every 30 minutes
//  - only the top coins get a "full" check (engagement + mentions),
//    at most every 2 hours
//  - total X spending is capped per day (UTC); once reached, X checks stop
//    and the last saved numbers are used until the next day.
// Results are saved in the Supabase "social_snapshots" table.
export const DAILY_X_BUDGET_USD = 1;
const PROFILE_RECHECK_MS = 30 * 60 * 1000;
const FULL_RECHECK_MS = 2 * 60 * 60 * 1000;
// Worst-case cost of one check, used to stay under the budget.
const MAX_COST: Record<TwitterCheckMode, number> = {
  profile: 0.0002,
  full: 0.01,
};

export type CachedSocialMetrics = {
  twitterFollowers: number | null;
  twitterEngagement: number | null;
  mentions24h: number | null;
  twitterAccountCreatedAt: string | null;
  telegramMembers: number | null;
  checkedAt: string | null;
  tier: TwitterCheckMode | null;
};

const EMPTY: CachedSocialMetrics = {
  twitterFollowers: null,
  twitterEngagement: null,
  mentions24h: null,
  twitterAccountCreatedAt: null,
  telegramMembers: null,
  checkedAt: null,
  tier: null,
};

type SnapshotRow = {
  twitter_username: string | null;
  telegram_url: string | null;
  twitter_followers: number | null;
  twitter_engagement: number | null;
  mentions_24h: number | null;
  twitter_created_at: string | null;
  telegram_members: number | null;
  tier: TwitterCheckMode | null;
  recorded_at: string;
};

const COLUMNS =
  "twitter_username, telegram_url, twitter_followers, twitter_engagement, mentions_24h, twitter_created_at, telegram_members, tier, recorded_at";

// --- Daily budget --------------------------------------------------------
let spent = { day: "", usd: 0, loadedAt: 0 };

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

async function spentTodayUsd(): Promise<number | null> {
  const day = todayUtc();
  // Reload from the database at most once a minute.
  if (spent.day === day && Date.now() - spent.loadedAt < 60_000) return spent.usd;
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("social_snapshots")
    .select("cost_usd")
    .gte("recorded_at", `${day}T00:00:00Z`)
    .gt("cost_usd", 0)
    .limit(10_000);

  if (error) {
    console.error("Budget read error:", error.message);
    return null;
  }
  const usd = (data ?? []).reduce((sum, row) => sum + Number(row.cost_usd || 0), 0);
  spent = { day, usd, loadedAt: Date.now() };
  return usd;
}

function addSpend(usd: number) {
  if (spent.day === todayUtc()) spent.usd += usd;
}

// --- Main ----------------------------------------------------------------
export async function getSocialMetrics(
  tokenAddress: string,
  twitterUsername: string | null,
  telegramUrl: string | null,
  mode: TwitterCheckMode = "profile"
): Promise<CachedSocialMetrics> {
  if (!twitterUsername && !telegramUrl) return EMPTY;

  // Without the database we can't limit how often X is checked, so we
  // don't check at all rather than risk a big SocialData bill.
  if (!supabase) return EMPTY;

  const { data: rows, error: readError } = await supabase
    .from("social_snapshots")
    .select(COLUMNS)
    .eq("token_address", tokenAddress)
    .order("recorded_at", { ascending: false })
    .limit(20)
    .returns<SnapshotRow[]>();

  if (readError) {
    console.error("Social snapshot read error:", readError.message);
    return EMPTY;
  }

  const sameLinks = (row: SnapshotRow) =>
    row.twitter_username === twitterUsername && row.telegram_url === telegramUrl;
  const age = (row: SnapshotRow) => Date.now() - new Date(row.recorded_at).getTime();

  const latest = (rows ?? []).find(sameLinks) ?? null;
  const latestFull = (rows ?? []).find((r) => sameLinks(r) && r.tier === "full") ?? null;

  const fresh =
    mode === "full"
      ? latestFull && age(latestFull) < FULL_RECHECK_MS
      : latest && age(latest) < PROFILE_RECHECK_MS;

  if (fresh) return merge(latest, latestFull);

  // Due for a new check. Is there budget left for X today?
  let checkX = !!twitterUsername;
  if (checkX) {
    const spentUsd = await spentTodayUsd();
    if (spentUsd === null || spentUsd + MAX_COST[mode] > DAILY_X_BUDGET_USD) {
      checkX = false;
    }
  }

  // Nothing new to fetch (no budget, no Telegram) - use what we have.
  if (!checkX && (!telegramUrl || (latest && age(latest) < PROFILE_RECHECK_MS))) {
    return merge(latest, latestFull);
  }

  const [twitter, telegram] = await Promise.all([
    checkX ? getTwitterMetrics(twitterUsername, mode) : Promise.resolve(null),
    getTelegramMetrics(telegramUrl),
  ]);

  if (twitter) addSpend(twitter.costUsd);

  const row = {
    token_address: tokenAddress,
    twitter_username: twitterUsername,
    telegram_url: telegramUrl,
    // Without a new X check, carry the last known X numbers forward.
    twitter_followers: twitter ? twitter.followers : latest?.twitter_followers ?? null,
    twitter_engagement: twitter ? twitter.engagement : latestFull?.twitter_engagement ?? null,
    mentions_24h: twitter ? twitter.mentions24h : latestFull?.mentions_24h ?? null,
    twitter_created_at: twitter ? twitter.accountCreatedAt : latest?.twitter_created_at ?? null,
    telegram_members: telegram.members,
    tier: twitter ? mode : null,
    cost_usd: twitter ? Number(twitter.costUsd.toFixed(4)) : 0,
  };

  // Saved even when a check fails, so a broken account isn't retried
  // (and paid for) every minute.
  const { data: saved, error: insertError } = await supabase
    .from("social_snapshots")
    .insert(row)
    .select("recorded_at")
    .single();

  if (insertError) {
    console.error("Social snapshot save error:", insertError.message);
  }

  const newRow: SnapshotRow = {
    ...row,
    recorded_at: saved?.recorded_at ?? new Date().toISOString(),
  };
  return merge(newRow, row.tier === "full" ? newRow : latestFull);
}

// Followers/age/Telegram from the newest check; engagement and mentions
// from the newest full check.
function merge(
  latest: SnapshotRow | null,
  latestFull: SnapshotRow | null
): CachedSocialMetrics {
  if (!latest && !latestFull) return EMPTY;
  const base = latest ?? latestFull!;
  return {
    twitterFollowers: numberOrNull(base.twitter_followers),
    twitterEngagement: numberOrNull(latestFull?.twitter_engagement ?? base.twitter_engagement),
    mentions24h: numberOrNull(latestFull?.mentions_24h ?? base.mentions_24h),
    twitterAccountCreatedAt: base.twitter_created_at,
    telegramMembers: numberOrNull(base.telegram_members),
    checkedAt: base.recorded_at,
    tier: latestFull ? "full" : base.tier,
  };
}

// Supabase returns "numeric" columns as text, so convert carefully.
function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

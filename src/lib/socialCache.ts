import "server-only";
import { supabase } from "@/lib/supabase";
import { getTwitterMetrics } from "@/lib/twitter";
import { getTelegramMetrics } from "@/lib/telegram";

// X (via SocialData) costs money per item returned, so each coin is
// checked at most once every 30 minutes. Results are saved in the
// Supabase "social_snapshots" table; the radar reads the saved numbers.
// Old snapshots are kept so we can measure growth over time later.
const RECHECK_AFTER_MS = 30 * 60 * 1000;

export type CachedSocialMetrics = {
  twitterFollowers: number | null;
  twitterEngagement: number | null;
  mentions24h: number | null;
  twitterAccountCreatedAt: string | null;
  telegramMembers: number | null;
  checkedAt: string | null;
};

const EMPTY: CachedSocialMetrics = {
  twitterFollowers: null,
  twitterEngagement: null,
  mentions24h: null,
  twitterAccountCreatedAt: null,
  telegramMembers: null,
  checkedAt: null,
};

type SnapshotRow = {
  twitter_username: string | null;
  telegram_url: string | null;
  twitter_followers: number | null;
  twitter_engagement: number | null;
  mentions_24h: number | null;
  twitter_created_at: string | null;
  telegram_members: number | null;
  recorded_at: string;
};

export async function getSocialMetrics(
  tokenAddress: string,
  twitterUsername: string | null,
  telegramUrl: string | null
): Promise<CachedSocialMetrics> {
  if (!twitterUsername && !telegramUrl) return EMPTY;

  // Without the database we can't limit how often X is checked, so we
  // don't check at all rather than risk a big SocialData bill.
  if (!supabase) return EMPTY;

  const { data: latest, error: readError } = await supabase
    .from("social_snapshots")
    .select(
      "twitter_username, telegram_url, twitter_followers, twitter_engagement, mentions_24h, twitter_created_at, telegram_members, recorded_at"
    )
    .eq("token_address", tokenAddress)
    .order("recorded_at", { ascending: false })
    .limit(1)
    .maybeSingle<SnapshotRow>();

  if (readError) {
    console.error("Social snapshot read error:", readError.message);
    return EMPTY;
  }

  const sameLinks =
    latest &&
    latest.twitter_username === twitterUsername &&
    latest.telegram_url === telegramUrl;
  const fresh =
    latest &&
    Date.now() - new Date(latest.recorded_at).getTime() < RECHECK_AFTER_MS;

  if (latest && sameLinks && fresh) {
    return fromRow(latest);
  }

  // Due for a new check.
  const [twitter, telegram] = await Promise.all([
    getTwitterMetrics(twitterUsername),
    getTelegramMetrics(telegramUrl),
  ]);

  const row = {
    token_address: tokenAddress,
    twitter_username: twitterUsername,
    telegram_url: telegramUrl,
    twitter_followers: twitter.followers,
    twitter_engagement: twitter.engagement,
    mentions_24h: twitter.mentions24h,
    twitter_created_at: twitter.accountCreatedAt,
    telegram_members: telegram.members,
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

  return fromRow({
    ...row,
    recorded_at: saved?.recorded_at ?? new Date().toISOString(),
  });
}

function fromRow(row: SnapshotRow): CachedSocialMetrics {
  return {
    twitterFollowers: numberOrNull(row.twitter_followers),
    twitterEngagement: numberOrNull(row.twitter_engagement),
    mentions24h: numberOrNull(row.mentions_24h),
    twitterAccountCreatedAt: row.twitter_created_at,
    telegramMembers: numberOrNull(row.telegram_members),
    checkedAt: row.recorded_at,
  };
}

// Supabase returns "numeric" columns as text, so convert carefully.
function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

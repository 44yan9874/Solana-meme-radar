import "server-only";

// X (Twitter) data via SocialData, which charges $0.0002 per item returned.
//  - "profile": 1 item  -> followers + account age        (~$0.0002)
//  - "full": profile + recent tweets (engagement) + 1 page of
//            mentions in the last 24h                    (~$0.005-0.01)

export type TwitterCheckMode = "profile" | "full";

export type TwitterMetrics = {
  followers: number | null;
  engagement: number | null;
  mentions24h: number | null;
  // When the X account was created. A years-old account for a coin
  // launched today often means a renamed, recycled account.
  accountCreatedAt: string | null;
  // Rough cost of this check in US dollars.
  costUsd: number;
};

const PRICE_PER_ITEM = 0.0002;
const API = "https://api.socialdata.tools/twitter";

const EMPTY: TwitterMetrics = {
  followers: null,
  engagement: null,
  mentions24h: null,
  accountCreatedAt: null,
  costUsd: 0,
};

type Tweet = {
  favorite_count?: number;
  retweet_count?: number;
  reply_count?: number;
  quote_count?: number;
};

async function socialData<T>(path: string, apiKey: string): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`SocialData ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as T;
}

export async function getTwitterMetrics(
  username: string | null,
  mode: TwitterCheckMode = "profile"
): Promise<TwitterMetrics> {
  if (!username) return EMPTY;

  const apiKey = process.env.SOCIALDATA_API_KEY;
  if (!apiKey) {
    console.error("SOCIALDATA_API_KEY is missing");
    return EMPTY;
  }

  const cleanUsername = username.replace(/^@/, "");
  const result: TwitterMetrics = { ...EMPTY };

  try {
    const user = await socialData<{
      followers_count?: number;
      created_at?: string;
      id_str?: string;
    }>(`/user/${encodeURIComponent(cleanUsername)}`, apiKey);
    result.costUsd += PRICE_PER_ITEM;

    result.followers =
      typeof user.followers_count === "number" ? user.followers_count : null;

    const createdMs =
      typeof user.created_at === "string" ? Date.parse(user.created_at) : NaN;
    result.accountCreatedAt = Number.isFinite(createdMs)
      ? new Date(createdMs).toISOString()
      : null;

    if (mode === "profile" || !user.id_str) return result;

    // Engagement: average interactions on recent tweets vs followers.
    const tweetsData = await socialData<{ tweets?: Tweet[] }>(
      `/user/${encodeURIComponent(String(user.id_str))}/tweets`,
      apiKey
    );
    const tweets = Array.isArray(tweetsData.tweets) ? tweetsData.tweets : [];
    result.costUsd += Math.max(1, tweets.length) * PRICE_PER_ITEM;

    const totalEngagement = tweets.reduce(
      (sum, t) =>
        sum +
        (t.favorite_count ?? 0) +
        (t.retweet_count ?? 0) +
        (t.reply_count ?? 0) +
        (t.quote_count ?? 0),
      0
    );
    const avgInteractions = tweets.length ? totalEngagement / tweets.length : null;
    result.engagement =
      avgInteractions !== null && result.followers && result.followers > 0
        ? Number(((avgInteractions / result.followers) * 100).toFixed(2))
        : null;

    // Mentions by other accounts in the last 24h - one page only, to keep
    // the cost down. A full page means "at least this many".
    const since24h = Math.floor(Date.now() / 1000) - 24 * 60 * 60;
    const query = `@${cleanUsername} -from:${cleanUsername} since_time:${since24h}`;
    const mentionsData = await socialData<{ tweets?: Tweet[] }>(
      `/search?query=${encodeURIComponent(query)}&type=Latest`,
      apiKey
    );
    const mentions = Array.isArray(mentionsData.tweets) ? mentionsData.tweets : [];
    result.costUsd += Math.max(1, mentions.length) * PRICE_PER_ITEM;
    result.mentions24h = mentions.length;

    return result;
  } catch (error) {
    console.error(`Failed to fetch X metrics for @${cleanUsername}:`, error);
    return result;
  }
}

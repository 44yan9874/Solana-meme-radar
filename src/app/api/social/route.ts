import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getTokenInfo } from "@/lib/tokenInfo";
import { isOffensiveName } from "@/lib/nameFilter";

// X and Telegram numbers for radar coins over the last 24 hours, with
// growth between the first and latest check (from social_snapshots).

export const dynamic = "force-dynamic";

type Snap = {
  token_address: string;
  twitter_username: string | null;
  telegram_url: string | null;
  twitter_followers: number | null;
  twitter_engagement: number | string | null;
  mentions_24h: number | null;
  twitter_created_at: string | null;
  telegram_members: number | null;
  tier: string | null;
  recorded_at: string;
};

const n = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

export async function GET() {
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("social_snapshots")
    .select(
      "token_address, twitter_username, telegram_url, twitter_followers, twitter_engagement, mentions_24h, twitter_created_at, telegram_members, tier, recorded_at"
    )
    .gte("recorded_at", since)
    .order("recorded_at", { ascending: true })
    .limit(5000);
  if (error) return NextResponse.json({ error: "Social data unavailable" }, { status: 500 });

  const byToken = new Map<string, Snap[]>();
  for (const s of (data ?? []) as Snap[]) {
    byToken.set(s.token_address, [...(byToken.get(s.token_address) ?? []), s]);
  }

  const rows = [...byToken.entries()].map(([address, list]) => {
    // oldest first
    const latest = list[list.length - 1];
    const firstWithFollowers = list.find((s) => s.twitter_followers !== null);
    const latestWithFollowers = [...list].reverse().find((s) => s.twitter_followers !== null);
    const firstTg = list.find((s) => s.telegram_members !== null);
    const latestTg = [...list].reverse().find((s) => s.telegram_members !== null);
    const latestFull = [...list].reverse().find((s) => s.tier === "full");
    const created = latest.twitter_created_at ?? latestWithFollowers?.twitter_created_at ?? null;
    const accountAgeDays = created
      ? Math.floor((Date.now() - new Date(created).getTime()) / 86_400_000)
      : null;
    const followers = n(latestWithFollowers?.twitter_followers);
    const followersBefore = n(firstWithFollowers?.twitter_followers);
    const members = n(latestTg?.telegram_members);
    const membersBefore = n(firstTg?.telegram_members);
    return {
      address,
      twitterUsername: latest.twitter_username,
      telegramUrl: latest.telegram_url,
      followers,
      followersGrowth: followers !== null && followersBefore !== null ? followers - followersBefore : null,
      mentions24h: n(latestFull?.mentions_24h),
      engagement: n(latestFull?.twitter_engagement),
      accountAgeDays,
      recycled: accountAgeDays !== null && accountAgeDays > 180,
      telegramMembers: members,
      membersGrowth: members !== null && membersBefore !== null ? members - membersBefore : null,
      checks: list.length,
      lastChecked: latest.recorded_at,
      firstChecked: list[0].recorded_at,
    };
  });

  const info = await getTokenInfo(rows.slice(0, 120).map((r) => r.address));
  const coins = rows
    .map((r) => {
      const i = info.get(r.address);
      return {
        ...r,
        name: i?.name ?? null,
        symbol: i?.symbol ?? null,
        imageUrl: i?.imageUrl ?? null,
        marketCap: i?.marketCap ?? null,
        dexUrl: i?.dexUrl ?? `https://dexscreener.com/solana/${r.address}`,
        offensiveName: isOffensiveName(i?.name, i?.symbol),
      };
    })
    .sort((a, b) => (b.mentions24h ?? -1) - (a.mentions24h ?? -1) || (b.followers ?? -1) - (a.followers ?? -1));

  return NextResponse.json({ coins });
}

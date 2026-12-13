import type { SupabaseClient } from "@supabase/supabase-js";
import { isOffensiveName } from "../src/lib/nameFilter";
import { esc, money, sendTelegram, telegramConfigured } from "./telegram";

// Follow-up Telegram messages for 🟡 early alerts. Early coins usually
// peak and dump within the hour, so timing the exit matters:
//  - 📈 when the coin reaches 2x / 3x / 5x / 10x / 20x since the alert
//  - ⚠️ once, when it has fallen 40% from its high (after reaching 1.5x+)
// Runs about once a minute from scripts/watch-launches.ts, for alerts in
// the last 6 hours. The best multiple seen is saved (peak_multiple) and
// shown on the Winners page.

const WATCH_HOURS = 6;
const MILESTONES = [2, 3, 5, 10, 20];
const WARN_AFTER_MULTIPLE = 1.5;
const WARN_DROP_FROM_HIGH = 0.4;

type AlertRow = {
  token_address: string;
  symbol: string | null;
  name: string | null;
  first_seen_at: string;
  price_at_first: number | string | null;
  market_cap_at_first: number | string | null;
  peak_multiple: number | string | null;
  last_milestone: number | null;
  dump_warned: boolean | null;
};

type Pair = {
  baseToken?: { address?: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  volume?: { m5?: number };
  url?: string;
};

export class AlertFollowUps {
  private disabled = false;
  stats = { checks: 0, milestones: 0, warnings: 0 };

  constructor(private supabase: SupabaseClient) {}

  async run() {
    if (this.disabled) return;
    this.stats.checks++;

    const since = new Date(Date.now() - WATCH_HOURS * 60 * 60 * 1000).toISOString();
    const { data, error } = await this.supabase
      .from("early_alerts")
      .select(
        "token_address, symbol, name, first_seen_at, price_at_first, market_cap_at_first, peak_multiple, last_milestone, dump_warned"
      )
      .gte("first_seen_at", since)
      .limit(200);
    if (error) {
      if (error.message.includes("peak_multiple") || error.message.includes("last_milestone")) {
        console.log("Follow-ups off: run supabase/followups.sql to switch them on");
        this.disabled = true;
        return;
      }
      throw error;
    }
    const rows = (data ?? []) as AlertRow[];
    if (!rows.length) return;

    const pairs = await bestPairs(rows.map((r) => r.token_address));

    for (const row of rows) {
      const pair = pairs.get(row.token_address);
      const start = Number(row.price_at_first);
      const now = Number(pair?.priceUsd);
      if (!pair || !start || !now) continue;

      const multiple = now / start;
      const peak = Math.max(Number(row.peak_multiple) || 1, multiple);
      const update: Record<string, unknown> = {};
      if (peak > (Number(row.peak_multiple) || 0)) {
        update.peak_multiple = Number(peak.toFixed(3));
        update.peak_at = new Date().toISOString();
      }

      // First time we see an older alert (e.g. when follow-ups are switched
      // on): record where it stands without sending stale messages.
      const reached = MILESTONES.filter((m) => multiple >= m).pop() ?? 0;
      const ageMin = (Date.now() - Date.parse(row.first_seen_at)) / 60_000;
      if (row.peak_multiple === null && ageMin > 30) {
        await this.supabase
          .from("early_alerts")
          .update({
            peak_multiple: Number(peak.toFixed(3)),
            peak_at: new Date().toISOString(),
            last_milestone: reached,
            dump_warned: peak >= WARN_AFTER_MULTIPLE && multiple <= peak * (1 - WARN_DROP_FROM_HIGH),
          })
          .eq("token_address", row.token_address);
        continue;
      }

      // 📈 New milestone reached? Send one message for the highest one.
      if (reached > (row.last_milestone ?? 0)) {
        update.last_milestone = reached;
        this.stats.milestones++;
        await this.send(milestoneMessage(row, pair, multiple, reached));
      }

      // ⚠️ Pumped, now falling hard from its high.
      if (
        !row.dump_warned &&
        peak >= WARN_AFTER_MULTIPLE &&
        multiple <= peak * (1 - WARN_DROP_FROM_HIGH)
      ) {
        update.dump_warned = true;
        this.stats.warnings++;
        await this.send(dumpMessage(row, pair, multiple, peak));
      }

      if (Object.keys(update).length) {
        const { error: updateError } = await this.supabase
          .from("early_alerts")
          .update(update)
          .eq("token_address", row.token_address);
        if (updateError) console.error("Follow-up save failed:", updateError.message);
      }
    }
  }

  private async send(html: string) {
    if (!telegramConfigured()) return;
    try {
      await sendTelegram(html);
    } catch (error) {
      console.error("Follow-up send failed:", error instanceof Error ? error.message : error);
    }
  }
}

function label(row: AlertRow) {
  return isOffensiveName(row.name, row.symbol)
    ? "[name hidden]"
    : `<b>${esc(row.name ?? row.symbol ?? "Coin")}</b> ($${esc(row.symbol ?? "")})`;
}

function minutesSince(iso: string) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

function milestoneMessage(row: AlertRow, pair: Pair, multiple: number, reached: number) {
  return [
    `📈 ${label(row)} is now <b>${multiple.toFixed(1)}x</b> since the 🟡 alert`,
    `MC ${money(row.market_cap_at_first)} → ${money(pair.marketCap || pair.fdv)} · ${minutesSince(row.first_seen_at)} after the alert`,
    reached >= 3
      ? "Early coins often drop fast after a run like this — consider taking profit."
      : "Consider taking some profit — early coins can reverse quickly.",
    pair.url ? `<a href="${esc(pair.url)}">DEX</a>` : "",
    "<i>Not financial advice.</i>",
  ]
    .filter(Boolean)
    .join("\n");
}

function dumpMessage(row: AlertRow, pair: Pair, multiple: number, peak: number) {
  return [
    `⚠️ ${label(row)} is down <b>${Math.round((1 - multiple / peak) * 100)}%</b> from its high`,
    `Peaked at ${peak.toFixed(1)}x since the alert, now ${multiple.toFixed(1)}x · MC ${money(pair.marketCap || pair.fdv)}`,
    "Sellers are taking over.",
    pair.url ? `<a href="${esc(pair.url)}">DEX</a>` : "",
    "<i>Not financial advice.</i>",
  ]
    .filter(Boolean)
    .join("\n");
}

async function bestPairs(mints: string[]) {
  const out = new Map<string, Pair>();
  for (let i = 0; i < mints.length; i += 30) {
    try {
      const response = await fetch(
        `https://api.dexscreener.com/tokens/v1/solana/${mints.slice(i, i + 30).join(",")}`
      );
      if (!response.ok) continue;
      const pairs = (await response.json()) as Pair[];
      for (const p of Array.isArray(pairs) ? pairs : []) {
        const mint = p.baseToken?.address;
        if (!mint) continue;
        const cur = out.get(mint);
        // The pool with the most money in it has the most reliable price.
        if (!cur || (p.liquidity?.usd ?? 0) > (cur.liquidity?.usd ?? 0)) out.set(mint, p);
      }
    } catch {
      // Skip this batch; try again next minute.
    }
  }
  return out;
}

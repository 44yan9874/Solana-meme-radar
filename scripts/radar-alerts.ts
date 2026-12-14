import "dotenv/config";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { runRadar, type RadarToken } from "../src/lib/radar";
import { trackResults } from "./track-results";
import { isOffensiveName } from "../src/lib/nameFilter";
import { esc, money, sendTelegram, telegramConfigured } from "./telegram";
import { logRugBlock, rugCheck, type RugResult } from "../src/lib/rugCheck";

// Runs the radar in the background (GitHub Actions, every ~5 minutes) and
// sends a Telegram message for each coin that scores ALERT_SCORE or more.
// Each coin is alerted once; the "radar_alerts" table remembers which.
//
// Must run with NODE_OPTIONS=--conditions=react-server (see the workflow),
// because the radar code is marked server-only.

const ALERT_SCORE = Number(process.env.ALERT_SCORE || 65);
// Only alert while there's still room to run: small and young coins.
// The 🟡 early alerts catch coins far earlier; 🟢 alerts are only for the
// rare coin that's still small and fresh when it reaches the radar.
const ALERT_MAX_MARKET_CAP = Number(process.env.ALERT_MAX_MARKET_CAP || 50_000);
const ALERT_MAX_AGE_MIN = Number(process.env.ALERT_MAX_AGE_MIN || 20);
// Never send more than this many alerts in one run.
const MAX_ALERTS_PER_RUN = 5;

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function age(minutes: unknown) {
  const m = Number(minutes) || 0;
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

function buildMessage(t: RadarToken, rug: RugResult) {
  const b = t.scoreBreakdown as
    | { moneyFlow: number; momentum: number; safety: number; social: number; penalty: number }
    | undefined;
  const flags = (t.flags as { text: string; level: string }[] | undefined) ?? [];
  const change1h = typeof t.change1h === "number" ? `${t.change1h > 0 ? "+" : ""}${t.change1h}%` : "–";

  const lines = [
    isOffensiveName(String(t.name ?? ""), String(t.symbol ?? ""))
      ? `🚨 <b>[name hidden — offensive]</b> — <b>${t.score}/100</b>`
      : `🚨 <b>${esc(t.name)}</b> ($${esc(t.symbol)}) — <b>${t.score}/100</b>`,
    "",
    `💰 MC ${money(t.marketCap)} · Liq ${money(t.liquidity)}`,
    `📈 1h vol ${money(t.volume1h)} · 1h ${esc(change1h)}`,
    `⏱ Age ${age(t.ageMinutes)}` +
      (typeof t.top10HolderPercent === "number" ? ` · Top 10 hold ${t.top10HolderPercent}%` : ""),
  ];
  if (b) {
    lines.push(
      `📊 Money ${b.moneyFlow}/35 · Mom ${b.momentum}/20 · Safety ${b.safety}/25 · Social ${b.social}/20` +
        (b.penalty ? ` · −${b.penalty}` : "")
    );
  }
  lines.push(
    `🛡 ${esc(rug.summary)}`,
    `🕒 Rechecked ${Math.max(0, Math.round((Date.now() - rug.checkedAt) / 1000))}s before sending`
  );
  if (flags.length) {
    lines.push("", ...flags.map((f) => `${f.level === "red" ? "🔴" : "🟡"} ${esc(f.text)}`));
  }

  const links = [`<a href="${esc(t.dexUrl)}">DEX</a>`];
  if (t.twitter) links.push(`<a href="${esc(t.twitter)}">X</a>`);
  if (t.telegram) links.push(`<a href="${esc(t.telegram)}">Telegram</a>`);
  if (t.website) links.push(`<a href="${esc(t.website)}">Web</a>`);
  lines.push("", links.join(" · "), `<code>${esc(t.address)}</code>`);
  lines.push("", "<i>Not financial advice. Meme coins are very risky.</i>");
  return lines.join("\n");
}

async function main() {
  if (!telegramConfigured()) {
    console.log("TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set - alerts are off.");
    return;
  }
  if (!supabaseUrl || !supabaseKey) throw new Error("Missing Supabase environment variables");

  if (process.env.SEND_TEST === "true") {
    await sendTelegram(
      "✅ <b>SMR alerts are connected.</b>\nThis chat will get 🟡 early alerts, 🟢 radar alerts and 📈/⚠️ follow-ups."
    );
    console.log("Test message sent.");
    return;
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Shows which keys are set (never their values), to make setup easy to check.
  console.log(
    `Keys: Helius ${process.env.HELIUS_API_KEY ? "yes" : "NO"}, ` +
      `SocialData ${process.env.SOCIALDATA_API_KEY ? "yes" : "NO"}`
  );

  const radar = await runRadar();
  console.log(
    `Radar: ${radar.filter.passed} of ${radar.filter.checked} passed the money filter`
  );

  const highScore = radar.tokens.filter((t) => t.score >= ALERT_SCORE);
  const strong = highScore.filter(
    (t) =>
      Number(t.marketCap) <= ALERT_MAX_MARKET_CAP && Number(t.ageMinutes) <= ALERT_MAX_AGE_MIN
  );
  if (highScore.length > strong.length) {
    console.log(
      `Not alerted (too big or too old): ${highScore
        .filter((t) => !strong.includes(t))
        .map((t) => `${t.symbol} MC ${money(t.marketCap)} age ${t.ageMinutes}m`)
        .join(", ")}`
    );
  }

  // Save a summary of this run for the dashboard's mini charts.
  const { error: runError } = await supabase.from("radar_runs").insert({
    checked: radar.filter.checked,
    passed: radar.filter.passed,
    high_count: strong.length,
    top_score: radar.tokens[0]?.score ?? null,
  });
  if (runError) console.error("Saving run summary failed:", runError.message);
  await supabase
    .from("radar_runs")
    .delete()
    .lt("ran_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString());

  console.log(`Scoring ${ALERT_SCORE}+: ${strong.length}`);

  const alertedNow = await sendAlerts(supabase, strong);

  // Results tracker: record coins and check how earlier ones did.
  try {
    await trackResults(supabase, radar.tokens, alertedNow);
  } catch (error) {
    console.error("Results tracker failed:", error);
  }
}

async function sendAlerts(
  supabase: SupabaseClient,
  strong: RadarToken[]
): Promise<Set<string>> {
  const alertedNow = new Set<string>();
  if (strong.length === 0) return alertedNow;

  const addresses = strong.map((t) => String(t.address));
  const { data: already, error } = await supabase
    .from("radar_alerts")
    .select("token_address")
    .in("token_address", addresses);
  if (error) throw error;

  const sent = new Set((already ?? []).map((r) => r.token_address));
  const fresh = strong.filter((t) => !sent.has(String(t.address)));

  for (const token of fresh) {
    if (alertedNow.size >= MAX_ALERTS_PER_RUN) break;

    // Last safety check, seconds before sending. Blocked coins aren't
    // remembered as alerted, so they're checked again next run.
    const rug = await rugCheck(supabase, {
      mint: String(token.address),
      kind: "radar",
      dexId: (token.dexId as string | null) ?? null,
      pairAddress: (token.pairAddress as string | null) ?? null,
      priceThen: Number(token.priceUsd) || null,
      liquidityThen: Number(token.liquidity) || null,
    });
    if (!rug.pass) {
      console.log(`Rug check blocked ${token.symbol}: ${rug.reasons.join("; ")}`);
      await logRugBlock(supabase, "radar", String(token.address), String(token.symbol ?? ""), rug);
      continue;
    }

    // Remember first, so a coin is never alerted twice even if two runs overlap.
    const { error: insertError } = await supabase.from("radar_alerts").insert({
      token_address: String(token.address),
      symbol: String(token.symbol ?? ""),
      score: token.score,
    });
    if (insertError) {
      console.log("Skipping (already alerted):", token.symbol, insertError.message);
      continue;
    }
    await sendTelegram(buildMessage(token, rug));
    alertedNow.add(String(token.address));
    console.log(`Alert sent: ${token.symbol} (${token.score})`);
  }
  // Coins alerted in earlier runs count as alerted too.
  for (const t of strong) if (sent.has(String(t.address))) alertedNow.add(String(t.address));
  return alertedNow;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

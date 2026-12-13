import "dotenv/config";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { runRadar, type RadarToken } from "../src/lib/radar";
import { trackResults } from "./track-results";
import { isOffensiveName } from "../src/lib/nameFilter";

// Runs the radar in the background (GitHub Actions, every ~5 minutes) and
// sends a Telegram message for each coin that scores ALERT_SCORE or more.
// Each coin is alerted once; the "radar_alerts" table remembers which.
//
// Must run with NODE_OPTIONS=--conditions=react-server (see the workflow),
// because the radar code is marked server-only.

const ALERT_SCORE = Number(process.env.ALERT_SCORE || 65);
// Never send more than this many alerts in one run.
const MAX_ALERTS_PER_RUN = 5;

const botToken = process.env.TELEGRAM_BOT_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function sendTelegram(html: string) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });
  const data = (await response.json()) as { ok?: boolean; description?: string };
  if (!data.ok) throw new Error(`Telegram: ${data.description || response.status}`);
}

function esc(text: unknown) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(n: unknown) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
}

function age(minutes: unknown) {
  const m = Number(minutes) || 0;
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

function buildMessage(t: RadarToken) {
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
  if (!botToken || !chatId) {
    console.log("TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set - alerts are off.");
    return;
  }
  if (!supabaseUrl || !supabaseKey) throw new Error("Missing Supabase environment variables");

  if (process.env.SEND_TEST === "true") {
    await sendTelegram("✅ <b>SMR alerts are connected.</b>\nYou'll get a message here when a coin scores " + ALERT_SCORE + " or more.");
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

  const strong = radar.tokens.filter((t) => t.score >= ALERT_SCORE);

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
  const fresh = strong.filter((t) => !sent.has(String(t.address))).slice(0, MAX_ALERTS_PER_RUN);

  for (const token of fresh) {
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
    await sendTelegram(buildMessage(token));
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

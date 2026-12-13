import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const pct = (v: any) => (v == null ? "-" : `${Number(v) > 0 ? "+" : ""}${Math.round(Number(v))}%`);
(async () => {
  const { data: rr } = await sb.from("radar_results").select("*").order("first_seen_at", { ascending: true }).limit(2000);
  const rows = rr ?? [];
  const checked = rows.filter((r) => r.checked_1h_at);
  console.log("RR tracked", rows.length, "checked1h", checked.length, "checked24h", rows.filter((r) => r.checked_24h_at).length);
  const share = (list: any[], f: (r: any) => boolean) => (list.length ? `${Math.round((list.filter(f).length / list.length) * 100)}% (${list.filter(f).length}/${list.length})` : "-");
  console.log("RR hit2x", share(checked, (r) => r.hit_2x_at), "hit3x", share(checked, (r) => r.hit_3x_at), "hit5x", share(checked, (r) => r.hit_5x_at), "rugged", share(checked, (r) => r.rugged));
  for (const [lo, hi] of [[0, 45], [45, 60], [60, 65], [65, 75], [75, 101]]) {
    const b = checked.filter((r) => (r.first_score ?? 0) >= lo && (r.first_score ?? 0) < hi);
    console.log(`BAND ${lo}-${hi - 1}`, "n", b.length, "hit2x", share(b, (r) => r.hit_2x_at), "hit3x", share(b, (r) => r.hit_3x_at), "rug", share(b, (r) => r.rugged));
  }
  // by market cap at first sight
  for (const [lo, hi] of [[0, 75e3], [75e3, 150e3], [150e3, 300e3], [300e3, 1e12]]) {
    const b = checked.filter((r) => (r.market_cap_at_first ?? 0) >= lo && (r.market_cap_at_first ?? 0) < hi);
    console.log(`MCBAND ${lo / 1000}k-${hi / 1000}k`, "n", b.length, "hit2x", share(b, (r) => r.hit_2x_at), "hit3x", share(b, (r) => r.hit_3x_at), "rug", share(b, (r) => r.rugged));
  }
  // insiders
  const withF = checked.filter((r) => r.features && (r.features.bundlePct != null || r.features.creatorPct != null));
  for (const [lo, hi] of [[0, 25], [25, 40], [40, 101]]) {
    const b = withF.filter((r) => { const i = (r.features.bundlePct ?? 0) + (r.features.creatorPct ?? 0); return i >= lo && i < hi; });
    console.log(`INSIDERS ${lo}-${hi}%`, "n", b.length, "hit3x", share(b, (r) => r.hit_3x_at), "rug", share(b, (r) => r.rugged));
  }
  for (const r of checked.filter((r) => r.hit_3x_at)) console.log("WIN3X", r.symbol, "score", r.first_score, "mc", Math.round(r.market_cap_at_first), "age", r.features?.ageMinutes, "insiders", r.features ? ((r.features.bundlePct ?? 0) + (r.features.creatorPct ?? 0)).toFixed(1) : "-", "peak", pct(r.peak_pct), "alerted", r.alerted);
  const { data: alerts } = await sb.from("radar_alerts").select("symbol,score,alerted_at,token_address").gte("alerted_at", "2026-12-13T04:30:00Z").order("alerted_at");
  for (const a of alerts ?? []) { const r = rows.find((x) => x.token_address === a.token_address); console.log("ALERT🟢", a.alerted_at.slice(11, 16), a.symbol, a.score, "mc", r ? Math.round(r.market_cap_at_first) : "-", "1h", pct(r?.change_1h), "6h", pct(r?.change_6h), "peak", pct(r?.peak_pct), r?.hit_3x_at ? "3X" : r?.hit_2x_at ? "2X" : "", r?.rugged ? "RUGGED" : ""); }
  const { data: early } = await sb.from("early_alerts").select("*").order("first_seen_at");
  for (const e of early ?? []) console.log("ALERT🟡", e.first_seen_at.slice(11, 16), e.symbol, e.first_score, "age", e.age_minutes, "mc", Math.round(e.market_cap_at_first), "1h", pct(e.change_1h), "6h", pct(e.change_6h), "peak", pct(e.peak_pct), e.hit_5x_at ? "5X" : e.hit_3x_at ? "3X" : e.hit_2x_at ? "2X" : "", e.rugged ? "RUGGED" : "");
  const { count: sw } = await sb.from("smart_wallets").select("*", { count: "exact", head: true });
  const { count: cc } = await sb.from("coin_checks").select("*", { count: "exact", head: true });
  const { data: top } = await sb.from("smart_wallets").select("wallet,wins").order("wins", { ascending: false }).limit(5);
  console.log("SMART wallets", sw, "coin_checks", cc, "top wins", JSON.stringify((top ?? []).map((t) => t.wins)));
})();

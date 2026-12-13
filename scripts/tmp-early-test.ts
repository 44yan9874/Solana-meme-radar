import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const { data, error } = await sb.from("radar_results").select("symbol,first_seen_at,first_score,max_score,alerted,market_cap_at_first,change_1h,peak_pct,low_pct,liquidity_now,rugged,checked_1h_at").order("first_seen_at", { ascending: true }).limit(60);
  if (error) console.log("ERR", error.message);
  const rows = data ?? [];
  console.log("TRACKED", rows.length, "checked1h", rows.filter((r) => r.checked_1h_at).length);
  for (const r of rows.filter((r) => r.checked_1h_at)) console.log("ROW", r.symbol, "score", r.first_score, r.alerted ? "ALERTED" : "", "mc", Math.round(r.market_cap_at_first), "1h", r.change_1h, "peak", r.peak_pct, "low", r.low_pct, "liqNow", Math.round(r.liquidity_now ?? -1), r.rugged ? "RUGGED" : "");
})();

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { analyseLaunchUncached } from "../src/lib/launchAnalysis";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const { data } = await sb.from("radar_results").select("token_address,symbol,change_1h,peak_pct,rugged").not("checked_1h_at", "is", null).limit(25);
  const { data: e } = await sb.from("early_alerts").select("token_address,symbol");
  const coins = [...(data ?? []), ...(e ?? []).map((x) => ({ ...x, change_1h: null, peak_pct: null, rugged: null }))];
  for (const c of coins) {
    await new Promise((r) => setTimeout(r, 800));
    try {
      const a = await analyseLaunchUncached(c.token_address);
      console.log("LA", c.symbol.padEnd(11), "1h", String(c.change_1h).padEnd(7), "peak", String(c.peak_pct).padEnd(6), c.rugged ? "RUGGED" : "      ", "|", a?.complete ? `bundle ${a.bundlePct}% (${a.bundleWallets}w) first3blocks ${a.sniperPct}% (${a.sniperWallets}w) creator ${a.creatorPct}% early ${a.earlyBuyers.length}` : "incomplete");
    } catch (err) { console.log("LA", c.symbol, "ERROR", String(err)); }
  }
})();

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { analyseLaunchUncached } from "../src/lib/launchAnalysis";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const { data } = await sb.from("radar_results").select("token_address,symbol,change_1h,peak_pct,rugged").not("checked_1h_at", "is", null).limit(20);
  const { data: e } = await sb.from("early_alerts").select("token_address,symbol");
  const coins = [...(data ?? []), ...(e ?? []).map((x) => ({ ...x, change_1h: null, peak_pct: null, rugged: null }))];
  for (const c of coins) {
    const t0 = Date.now(); await new Promise((r) => setTimeout(r, 1500));
    try {
      const a = await analyseLaunchUncached(c.token_address);
      console.log("LA", c.symbol, "1h", c.change_1h, "peak", c.peak_pct, c.rugged ? "RUGGED" : "", "|", a?.complete ? `bundle ${a.bundlePct}% (${a.bundleWallets}w) snipers ${a.sniperPct}% (${a.sniperWallets}w) creator ${a.creatorPct}% early ${a.earlyBuyers.length}` : "incomplete", `${Date.now() - t0}ms`);
    } catch (err) { console.log("LA", c.symbol, "ERROR", String(err)); }
  }
})();

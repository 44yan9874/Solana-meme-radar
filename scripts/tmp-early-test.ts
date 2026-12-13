import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { analyseLaunchUncached } from "../src/lib/launchAnalysis";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const want = ["xQc", "Anticipate", "BTC", "RAGEPROMPT", "ASTRA", "MORPH"];
  const { data } = await sb.from("radar_results").select("token_address,symbol,change_1h,rugged").in("symbol", want);
  const { data: e } = await sb.from("early_alerts").select("token_address,symbol");
  const coins = [...(data ?? []), ...(e ?? []).map((x) => ({ ...x, change_1h: null, rugged: null }))];
  for (const c of coins) {
    const t0 = Date.now();
    try {
      const a = await analyseLaunchUncached(c.token_address);
      console.log("LA", c.symbol, "1h", c.change_1h, c.rugged ? "RUGGED" : "", "|", JSON.stringify({ ...a, earlyBuyers: a?.earlyBuyers.length }), `${Date.now() - t0}ms`);
    } catch (err) { console.log("LA", c.symbol, "ERROR", String(err)); }
  }
})();

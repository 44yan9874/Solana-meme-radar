import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { analyseLaunchUncached } from "../src/lib/launchAnalysis";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const { data } = await sb.from("radar_results").select("token_address,symbol,change_1h,peak_pct,rugged").limit(30);
  for (const c of data ?? []) {
    await new Promise((r) => setTimeout(r, 700));
    const a = await analyseLaunchUncached(c.token_address).catch(() => null);
    console.log("LA", (c.symbol ?? "").padEnd(11), "1h", String(c.change_1h).padEnd(7), c.rugged ? "RUGGED" : "      ", "|", a?.complete ? `insiders ${((a.bundlePct ?? 0) + (a.creatorPct ?? 0)).toFixed(1)}% (bundle ${a.bundlePct}%, creator ${a.creatorPct}%) early ${a.earlyBuyers.length}` : "incomplete");
  }
})();

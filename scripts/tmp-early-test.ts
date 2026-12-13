import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { EarlyScanner } from "./early-scanner";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const scanner = new EarlyScanner(sb, true);
(async () => {
  for (let i = 0; i < 4; i++) {
    console.log(`--- scan ${i + 1} at ${new Date().toISOString().slice(11, 19)}`);
    await scanner.scan().catch((e) => console.error("scan failed", e));
    if (i < 3) await new Promise((r) => setTimeout(r, 60_000));
  }
})();

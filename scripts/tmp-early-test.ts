import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const now = Date.now();
  const { data } = await sb.from("launches").select("mint,symbol,created_at,status").gte("created_at", new Date(now - 30 * 60000).toISOString()).lte("created_at", new Date(now - 2 * 60000).toISOString()).limit(1000);
  const rows = data ?? [];
  console.log("coins 2-30 min old:", rows.length);
  const found: any[] = [];
  for (let i = 0; i < rows.length; i += 30) {
    const r = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${rows.slice(i, i + 30).map((x) => x.mint).join(",")}`);
    const pairs = await r.json();
    for (const p of Array.isArray(pairs) ? pairs : []) found.push(p);
  }
  const mints = new Set(found.map((p) => p.baseToken?.address));
  console.log("with a DEX Screener pair:", mints.size, "dexIds:", JSON.stringify(found.reduce((a: any, p: any) => ((a[p.dexId] = (a[p.dexId] ?? 0) + 1), a), {})));
  const withM5 = found.filter((p) => (p.txns?.m5?.buys ?? 0) > 0);
  console.log("with any buys in last 5 min:", withM5.length);
  const sorted = found.sort((a, b) => (b.txns?.m5?.buys ?? 0) - (a.txns?.m5?.buys ?? 0)).slice(0, 12);
  for (const p of sorted) console.log("TOP", p.baseToken?.symbol, "mc", Math.round(p.marketCap ?? 0), "m5", p.txns?.m5?.buys, "/", p.txns?.m5?.sells, "vol5", Math.round(p.volume?.m5 ?? 0), "chg5", p.priceChange?.m5, "h1 buys", p.txns?.h1?.buys, "dex", p.dexId);
  // Compare: GeckoTerminal's view of one top coin's recent trades
  const top = sorted[0];
  if (top) {
    const t = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${top.pairAddress}/trades`).then((r) => r.json()).catch(() => null);
    const list = t?.data ?? [];
    const recent = list.filter((x: any) => Date.now() - Date.parse(x.attributes.block_timestamp) < 5 * 60000);
    console.log("GeckoTerminal trades for", top.baseToken?.symbol, "in last 5 min:", recent.length, "of", list.length);
  }
})();

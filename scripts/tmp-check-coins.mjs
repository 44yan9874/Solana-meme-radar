// One-off: how did the coins from the user's screenshots do since 00:52 UTC?
const SB = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const T0 = Date.parse("2026-12-13T00:52:00Z") / 1000;
const radar = ["BEPE","BTC","crack","refund","CTO","Pickles","FALQ"];
const launchSyms = ["OTTER","Speedrun","TEST","crack","Pickles","GTFS","ConConAI","CASPER","Claude AI","hac","RETURN","BODEN","BTC","SAINT"];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function sb(path){ const r=await fetch(`${SB}/rest/v1/${path}`,{headers:{apikey:KEY,Authorization:`Bearer ${KEY}`}}); return r.json(); }
async function mintsFor(sym){
  const rows = await sb(`launches?select=mint,symbol,name,status,created_at,graduated_at&symbol=ilike.${encodeURIComponent(sym)}&order=created_at.desc&limit=20`);
  return Array.isArray(rows)?rows:[];
}
async function dex(mints){
  const out={};
  for(let i=0;i<mints.length;i+=30){
    const r=await fetch(`https://api.dexscreener.com/tokens/v1/solana/${mints.slice(i,i+30).join(",")}`); const d=await r.json();
    for(const p of (Array.isArray(d)?d:[])){ const m=p.baseToken?.address; if(!m)continue; if(!out[m]||(p.liquidity?.usd??0)>(out[m].liquidity?.usd??0)) out[m]=p; }
  }
  return out;
}
async function candles(pool){
  await sleep(2200); // stay under GeckoTerminal's 30/min
  const r=await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/minute?aggregate=5&limit=60&currency=usd`);
  if(!r.ok) return null; const d=await r.json(); return (d?.data?.attributes?.ohlcv_list??[]).map(([t,o,h,l,c])=>({t,o,h,l,c})).sort((a,b)=>a.t-b.t);
}
const fmt=(v)=>v==null?"-":v>=1e6?`$${(v/1e6).toFixed(2)}M`:v>=1e3?`$${(v/1e3).toFixed(1)}K`:`$${Math.round(v)}`;
async function report(label, syms){
  console.log(`\n===== ${label} =====`);
  for(const sym of syms){
    const rows=await mintsFor(sym);
    if(!rows.length){ console.log(`${sym}: not found in launches table`); continue; }
    const d=await dex(rows.map(r=>r.mint));
    for(const row of rows){
      const p=d[row.mint];
      const created=Date.parse(row.created_at)/1000;
      if(created > Date.parse("2026-12-13T02:15:00Z")/1000) continue;
      let line=`${sym} | ${row.name} | ${row.mint.slice(0,6)}… | ${row.status} | created ${row.created_at?.slice(11,16)} grad ${row.graduated_at?.slice(11,16)??"-"}`;
      if(!p){ console.log(line+" | no DEX pair now (dead/never traded)"); continue; }
      line+=` | now MC ${fmt(p.marketCap||p.fdv)} liq ${fmt(p.liquidity?.usd)} 1h ${p.priceChange?.h1??"-"}% vol1h ${fmt(p.volume?.h1)} dex ${p.dexId}`;
      const c=p.pairAddress?await candles(p.pairAddress):null;
      if(c&&c.length){
        const at=c.filter(x=>x.t<=T0).pop() ?? c[0];
        const after=c.filter(x=>x.t>=T0);
        const hi=Math.max(...after.map(x=>x.h)), lo=Math.min(...after.map(x=>x.l)), now=c[c.length-1].c;
        const base=at.c;
        line+=` | price@00:52 ${base.toPrecision(3)} peak since ${((hi/base-1)*100).toFixed(0)}% low since ${((lo/base-1)*100).toFixed(0)}% now ${((now/base-1)*100).toFixed(0)}%${at.t>T0?" (first candle after 00:52)":""}`;
      }
      console.log(line);
    }
  }
}
await report("RADAR COINS (screenshot 1)", radar);
await report("NEW LAUNCHES (screenshots 2-3)", launchSyms);

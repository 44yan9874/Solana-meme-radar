const T0 = Date.parse("2026-12-13T00:52:00Z") / 1000;
const names = [
  ["Beat Pepe","BEPE"],["Beatcoin","BTC"],["crackcoin","crack"],["refund pad","refund"],["Cat Takeover","CTO"],
  ["Pickles","Pickles"],["Falqon","FALQ"],
  ["Global Trust Fund System","GTFS"],["ConConAI","ConConAI"],["hac","hac"],["Return","RETURN"],["Speedrun to 1 Billion","Speedrun"],
];
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const fmt=(v)=>v==null?"-":v>=1e6?`$${(v/1e6).toFixed(2)}M`:v>=1e3?`$${(v/1e3).toFixed(1)}K`:`$${Math.round(v)}`;
for (const [name, sym] of names) {
  const r = await fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(name)}`);
  const d = await r.json();
  const pairs = (d.pairs||[]).filter(p=>p.chainId==="solana" && (p.baseToken?.symbol||"").toLowerCase()===sym.toLowerCase());
  // the "real" one = most volume in 24h
  pairs.sort((a,b)=>(b.volume?.h24??0)-(a.volume?.h24??0));
  const p = pairs[0];
  if(!p){ console.log(`${name} ($${sym}): no match`); continue; }
  const copies = new Set(pairs.map(x=>x.baseToken.address)).size;
  let line = `${name} ($${sym}) ${p.baseToken.address.slice(0,6)}… | same-symbol coins found: ${copies} | now MC ${fmt(p.marketCap||p.fdv)} liq ${fmt(p.liquidity?.usd)} vol24h ${fmt(p.volume?.h24)} 1h ${p.priceChange?.h1??"-"}% 6h ${p.priceChange?.h6??"-"}% | dex ${p.dexId}`;
  await sleep(2200);
  const c = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${p.pairAddress}/ohlcv/minute?aggregate=5&limit=60&currency=usd`).then(r=>r.ok?r.json():null).catch(()=>null);
  const list = (c?.data?.attributes?.ohlcv_list??[]).map(([t,o,h,l,cl])=>({t,o,h,l,c:cl})).sort((a,b)=>a.t-b.t);
  if (list.length) {
    const before = list.filter(x=>x.t<=T0); const at = before.length? before[before.length-1] : list[0];
    const after = list.filter(x=>x.t>=at.t);
    const hi=Math.max(...after.map(x=>x.h)), lo=Math.min(...after.map(x=>x.l)), now=list[list.length-1].c, base=at.c;
    const hiT = after.find(x=>x.h===hi)?.t;
    line += ` | from 00:52: peak +${((hi/base-1)*100).toFixed(0)}% (at ${new Date(hiT*1000).toISOString().slice(11,16)}), low ${((lo/base-1)*100).toFixed(0)}%, now ${((now/base-1)*100).toFixed(0)}%`;
    const mcNow = p.marketCap||p.fdv; if (mcNow) line += ` | MC at 00:52 ≈ ${fmt(mcNow*base/now)}`;
  }
  console.log(line);
}

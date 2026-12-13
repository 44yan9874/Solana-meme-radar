import "dotenv/config";
(async () => {
  const key = process.env.HELIUS_API_KEY;
  const mint = "647AbjEoCWNpC7cQemhfAFC2hUaXcZBZ9WX61WSJpump";
  const rpc = async (method: string, params: unknown[]) => {
    const r = await fetch(`https://mainnet.helius-rpc.com/?api-key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const t = await r.text(); return { status: r.status, body: t.slice(0, 300) };
  };
  console.log("DBG sigs", JSON.stringify(await rpc("getSignaturesForAddress", [mint, { limit: 3 }])));
  console.log("DBG supply", JSON.stringify(await rpc("getTokenSupply", [mint])));
  const sigsR = await fetch(`https://mainnet.helius-rpc.com/?api-key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignaturesForAddress", params: [mint, { limit: 2 }] }) }).then((r) => r.json());
  const sigs = (sigsR.result ?? []).map((s: any) => s.signature);
  for (const url of [`https://mainnet.helius-rpc.com/v0/transactions/?api-key=${key}`, `https://api.helius.xyz/v0/transactions/?api-key=${key}`, `https://api-mainnet.helius-rpc.com/v0/transactions/?api-key=${key}`]) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transactions: sigs }) }).catch((e) => ({ status: "ERR " + e.message, text: async () => "" } as any));
    const t = await r.text();
    console.log("DBG parse", url.replace(key!, "KEY"), r.status, t.slice(0, 400));
  }
})();

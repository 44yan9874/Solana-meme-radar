import "dotenv/config";
(async () => {
  const key = process.env.HELIUS_API_KEY;
  const mint = "647AbjEoCWNpC7cQemhfAFC2hUaXcZBZ9WX61WSJpump"; // BTC, busy coin
  for (const params of [
    [mint, { sortOrder: "asc", limit: 100, transactionDetails: "signatures" }],
    [mint, { sortOrder: "asc", limit: 100 }],
  ]) {
    const r = await fetch(`https://mainnet.helius-rpc.com/?api-key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransactionsForAddress", params }) });
    const t = await r.text();
    console.log("DBG gtfa", JSON.stringify(params[1]), r.status, t.slice(0, 700));
  }
})();

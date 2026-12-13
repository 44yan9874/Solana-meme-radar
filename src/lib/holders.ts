import "server-only";

// How much of a coin the 10 biggest ordinary wallets hold, in percent.
// Pools, bonding curves and lockers are owned by programs, not people,
// so they are left out. Uses 4 cheap Helius calls per coin, and each
// coin is re-checked at most every 15 minutes.

const RECHECK_AFTER_MS = 15 * 60 * 1000;
const SYSTEM_PROGRAM = "11111111111111111111111111111111";

const cache = new Map<string, { percent: number | null; at: number }>();

type RpcResult<T> = { result?: T; error?: { message?: string } };

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T | null> {
  let response: Response | null = null;
  // Free Helius plan: on "too many requests" (429), wait and retry.
  for (const wait of [0, 1200, 3000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
    });
    if (response.status !== 429) break;
  }
  if (!response || !response.ok) return null;
  const data = (await response.json()) as RpcResult<T>;
  if (data.error) throw new Error(data.error.message || `${method} failed`);
  return data.result ?? null;
}

export async function getTop10HolderPercent(mint: string): Promise<number | null> {
  const cached = cache.get(mint);
  if (cached && Date.now() - cached.at < RECHECK_AFTER_MS) return cached.percent;

  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) return null;
  const url = `https://mainnet.helius-rpc.com/?api-key=${apiKey}`;

  let percent: number | null = null;

  try {
    const [largest, supply] = await Promise.all([
      rpc<{ value: { address: string; amount: string }[] }>(url, "getTokenLargestAccounts", [mint]),
      rpc<{ value: { amount: string } }>(url, "getTokenSupply", [mint]),
    ]);

    const total = Number(supply?.value.amount ?? 0);
    const accounts = largest?.value ?? [];

    if (total > 0 && accounts.length > 0) {
      // Who owns each of the biggest token accounts?
      const tokenAccounts = await rpc<{
        value: ({ data?: { parsed?: { info?: { owner?: string } } } } | null)[];
      }>(url, "getMultipleAccounts", [
        accounts.map((a) => a.address),
        { encoding: "jsonParsed" },
      ]);
      const owners = (tokenAccounts?.value ?? []).map(
        (acc) => acc?.data?.parsed?.info?.owner ?? null
      );

      // Is each owner a normal wallet, or an account run by a program?
      const uniqueOwners = [...new Set(owners.filter((o): o is string => !!o))];
      const ownerInfo = await rpc<{ value: ({ owner?: string } | null)[] }>(
        url,
        "getMultipleAccounts",
        [uniqueOwners, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]
      );
      const isWallet = new Map<string, boolean>();
      uniqueOwners.forEach((owner, i) => {
        const info = ownerInfo?.value?.[i];
        // A wallet either has no account data or belongs to the system program.
        isWallet.set(owner, !info || info.owner === SYSTEM_PROGRAM);
      });

      const walletAmounts = accounts
        .filter((_, i) => owners[i] && isWallet.get(owners[i] as string))
        .map((a) => Number(a.amount))
        .slice(0, 10);

      const top10 = walletAmounts.reduce((sum, n) => sum + n, 0);
      percent = Number(((top10 / total) * 100).toFixed(1));
    }
  } catch (error) {
    console.error("Holder check failed:", mint, error);
    percent = null;
  }

  cache.set(mint, { percent, at: Date.now() });
  return percent;
}

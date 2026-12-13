"use client";

import { useEffect, useState } from "react";
import { formatPrice, formatUsd, timeAgo } from "./format";

type Trade = {
  kind: "buy" | "sell";
  usd: number;
  priceUsd: number | null;
  time: string;
  tx: string;
  wallet: string | null;
};

export function RecentTrades({ pool }: { pool: string }) {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const response = await fetch(`/api/trades?pool=${encodeURIComponent(pool)}`);
        if (!response.ok) throw new Error("failed");
        const data = await response.json();
        if (!stopped) {
          setTrades(Array.isArray(data.trades) ? data.trades : []);
          setStatus("ok");
        }
      } catch {
        if (!stopped) setStatus("error");
      }
    }
    load();
    // Fresh trades every 30 seconds while the panel is open.
    const timer = setInterval(load, 30_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pool]);

  const buys = trades.filter((t) => t.kind === "buy");
  const buyUsd = buys.reduce((s, t) => s + t.usd, 0);
  const totalUsd = trades.reduce((s, t) => s + t.usd, 0);

  return (
    <div>
      {trades.length > 0 && (
        <div className="mb-3">
          <div className="flex justify-between text-[11px] text-gray-400">
            <span className="text-green-400">Buys {formatUsd(buyUsd)}</span>
            <span className="text-red-400">Sells {formatUsd(totalUsd - buyUsd)}</span>
          </div>
          <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-red-500/60">
            <div
              className="bg-green-500"
              style={{ width: `${totalUsd > 0 ? (buyUsd / totalUsd) * 100 : 50}%` }}
            />
          </div>
        </div>
      )}

      {status === "loading" && trades.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">Loading trades…</p>
      ) : status === "error" && trades.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">Trades unavailable right now.</p>
      ) : trades.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">No recent trades.</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-gray-500">
            <tr>
              <th className="pb-2 text-left font-medium">Type</th>
              <th className="pb-2 text-left font-medium">Amount</th>
              <th className="pb-2 text-left font-medium">Price</th>
              <th className="pb-2 text-right font-medium">Time</th>
            </tr>
          </thead>
          <tbody>
            {trades.slice(0, 12).map((t) => (
              <tr key={t.tx} className="border-t border-purple-500/5">
                <td className={`py-1.5 font-semibold ${t.kind === "buy" ? "text-green-400" : "text-red-400"}`}>
                  <a
                    href={`https://solscan.io/tx/${t.tx}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    {t.kind === "buy" ? "Buy" : "Sell"}
                  </a>
                </td>
                <td className="py-1.5 tabular-nums">{formatUsd(t.usd)}</td>
                <td className="py-1.5 tabular-nums text-gray-300">
                  {t.priceUsd !== null ? formatPrice(t.priceUsd) : "–"}
                </td>
                <td className="py-1.5 text-right text-gray-500">{timeAgo(t.time).replace(" ago", "")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

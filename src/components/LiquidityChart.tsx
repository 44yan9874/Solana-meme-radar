"use client";

import { useEffect, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid
} from "recharts";

type LiquidityPoint = {
  liquidity: number;
  timestamp: string;
};

export default function LiquidityChart({
  address,
  compact = false,
}: {
  address: string;
  compact?: boolean;
}) {
  const [hours, setHours] = useState(24);
  const [history, setHistory] = useState<LiquidityPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadHistory() {
      setLoading(true);
      setError("");
      setHistory([]);

      try {
        const response = await fetch(
          `/api/liquidity-history?address=${encodeURIComponent(address)}&hours=${hours}`,
          { signal: controller.signal }
        );

        if (!response.ok) throw new Error("Request failed");

        const data = await response.json();
        if (!controller.signal.aborted) {
          setHistory(Array.isArray(data.history) ? data.history : []);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError("Unable to load liquidity history.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadHistory();
    return () => controller.abort();
  }, [address, hours]);

  const chartData = history.map((point) => ({
    liquidity: point.liquidity,
    timestamp: point.timestamp,
    time: new Date(point.timestamp).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  }));

  return (
    <div
      className={
        compact ? "" : "rounded-2xl border border-purple-500/15 bg-[#0c0a18]/90 p-4 sm:p-5"
      }
    >
      <div className={`${compact ? "mb-2" : "mb-5"} flex flex-wrap items-center justify-between gap-3`}>
        <h3 className={compact ? "text-xs text-gray-400" : "font-semibold text-purple-300"}>
          Liquidity history
        </h3>
        <div className="flex gap-2">
          {[1, 6, 24].map((range) => (
            <button
              key={range}
              onClick={() => setHours(range)}
              className={`rounded ${compact ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm"} ${
                hours === range
                  ? "bg-purple-600 text-white"
                  : "bg-purple-500/10 text-gray-300"
              }`}
            >
              {range}H
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading liquidity history...</p>
      ) : error ? (
        <p className="text-red-400">{error}</p>
      ) : chartData.length < 2 ? (
        <p className="text-sm text-gray-500">
          Not enough history yet — it builds up every 5 minutes.
        </p>
      ) : (
        <div className={`${compact ? "h-36" : "h-64"} w-full`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid stroke="rgba(168,85,247,0.12)" strokeDasharray="3 3" />
              <XAxis dataKey="time" stroke="#6b7280" fontSize={compact ? 10 : 12} />
              <YAxis
                stroke="#6b7280"
                fontSize={compact ? 10 : 12}
                width={compact ? 52 : 75}
                tickFormatter={(value) =>
                  compact
                    ? `$${Number(value) >= 1000 ? `${Math.round(Number(value) / 1000)}K` : Math.round(Number(value))}`
                    : `$${Number(value).toLocaleString()}`
                }
              />
              <Tooltip
                formatter={(value) => [
                  `$${Number(value).toLocaleString()}`,
                  "Liquidity",
                ]}
                contentStyle={{
                  backgroundColor: "#111827",
                  borderColor: "#6D28D9",
                  color: "#FFFFFF",
                }}
              />
              <Line
                type="monotone"
                dataKey="liquidity"
                stroke="#A855F7"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
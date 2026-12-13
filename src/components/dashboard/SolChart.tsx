"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";

const RANGES = {
  "1D": { tf: "1h", limit: 24 },
  "7D": { tf: "4h", limit: 42 },
  "1M": { tf: "1d", limit: 30 },
  "3M": { tf: "1d", limit: 90 },
  "1Y": { tf: "1d", limit: 365 },
} as const;
type Range = keyof typeof RANGES;

type Point = { time: number; close: number };

export function SolChart({ pool }: { pool: string }) {
  const [range, setRange] = useState<Range>("1D");
  const [points, setPoints] = useState<Point[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { tf, limit } = RANGES[range];
    fetch(`/api/chart?pool=${encodeURIComponent(pool)}&tf=${tf}&limit=${limit}`, {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => {
        setPoints((d.candles ?? []).map((c: Point) => ({ time: c.time, close: c.close })));
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [pool, range]);

  const up = points.length > 1 && points[points.length - 1].close >= points[0].close;
  const color = up ? "#22c55e" : "#ef4444";

  return (
    <div className="mt-3">
      <div className="h-28">
        {points.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="solFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <YAxis hide domain={["dataMin", "dataMax"]} />
              <Tooltip
                cursor={{ stroke: "rgba(216,180,254,0.4)" }}
                contentStyle={{ background: "#0c0a18", border: "1px solid rgba(168,85,247,0.4)", fontSize: 12 }}
                labelFormatter={(_, payload) => {
                  const t = payload?.[0]?.payload?.time;
                  return t
                    ? new Date(t * 1000).toLocaleString("en-GB", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "";
                }}
                formatter={(value) => [`$${Number(value).toFixed(2)}`, "SOL"]}
              />
              <Area type="monotone" dataKey="close" stroke={color} strokeWidth={2} fill="url(#solFill)" />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-gray-500">
            {failed ? "Chart unavailable right now" : "Loading chart…"}
          </div>
        )}
      </div>
      <div className="mt-2 flex justify-between">
        {(Object.keys(RANGES) as Range[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRange(r)}
            className={`rounded-md px-2.5 py-1 text-xs ${
              range === r ? "bg-purple-600 text-white" : "text-gray-400 hover:text-white"
            }`}
          >
            {r}
          </button>
        ))}
      </div>
    </div>
  );
}

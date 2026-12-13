"use client";

import { useEffect, useState } from "react";
import { formatPrice, formatUsd } from "./format";

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

const FRAMES = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
type Frame = (typeof FRAMES)[number];

const W = 800;
const H = 320;
const PAD_RIGHT = 96; // room for price labels
const VOL_H = 56;

export function CandleChart({ pool, defaultFrame = "5m" }: { pool: string; defaultFrame?: Frame }) {
  const [frame, setFrame] = useState<Frame>(defaultFrame);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/chart?pool=${encodeURIComponent(pool)}&tf=${frame}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d) => {
        setCandles(Array.isArray(d.candles) ? d.candles : []);
        setStatus("ok");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [pool, frame]);

  function pick(next: Frame) {
    setStatus("loading");
    setHover(null);
    setFrame(next);
  }

  const shown = candles.slice(-120);
  const priceH = H - VOL_H - 8;
  const plotW = W - PAD_RIGHT;
  const hi = Math.max(...shown.map((c) => c.high));
  const lo = Math.min(...shown.map((c) => c.low));
  const span = hi - lo || hi || 1;
  const maxVol = Math.max(...shown.map((c) => c.volume), 1);
  const step = shown.length ? plotW / shown.length : plotW;
  const bodyW = Math.max(1, step * 0.65);
  const y = (p: number) => 6 + ((hi - p) / span) * (priceH - 12);

  const active = hover !== null ? shown[hover] : shown[shown.length - 1];
  const first = shown[0];
  const changePct =
    first && active && first.open > 0 ? ((active.close - first.open) / first.open) * 100 : null;

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.floor(x / step);
    setHover(i >= 0 && i < shown.length ? i : null);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {FRAMES.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => pick(f)}
              className={`rounded-md px-2.5 py-1 text-xs ${
                frame === f ? "bg-purple-600 text-white" : "bg-purple-500/10 text-gray-300 hover:text-white"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        {active && (
          <div className="flex flex-wrap gap-x-3 text-[11px] tabular-nums text-gray-400">
            <span>
              {new Date(active.time * 1000).toLocaleString("en-GB", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
            <span>O {formatPrice(active.open)}</span>
            <span>H {formatPrice(active.high)}</span>
            <span>L {formatPrice(active.low)}</span>
            <span className={active.close >= active.open ? "text-green-400" : "text-red-400"}>
              C {formatPrice(active.close)}
            </span>
            <span>Vol {formatUsd(active.volume)}</span>
            {changePct !== null && hover === null && (
              <span className={changePct >= 0 ? "text-green-400" : "text-red-400"}>
                {changePct >= 0 ? "+" : ""}
                {changePct.toFixed(1)}% in view
              </span>
            )}
          </div>
        )}
      </div>

      {status === "loading" && shown.length === 0 ? (
        <Placeholder text="Loading chart…" />
      ) : status === "error" && shown.length === 0 ? (
        <Placeholder text="Chart unavailable right now (data source busy). Try another timeframe." />
      ) : shown.length < 2 ? (
        <Placeholder text="Not enough trading history for this timeframe yet." />
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className={`w-full ${status === "loading" ? "opacity-50" : ""}`}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
          role="img"
          aria-label="Price chart"
        >
          {/* grid + price labels */}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const price = hi - f * span;
            const yy = y(price);
            return (
              <g key={f}>
                <line x1={0} x2={plotW} y1={yy} y2={yy} stroke="rgba(168,85,247,0.1)" strokeDasharray="3 4" />
                <text x={plotW + 8} y={yy + 5} fontSize="15" fill="#9ca3af">
                  {formatPrice(price)}
                </text>
              </g>
            );
          })}

          {shown.map((c, i) => {
            const up = c.close >= c.open;
            const color = up ? "#22c55e" : "#ef4444";
            const cx = i * step + step / 2;
            const top = y(Math.max(c.open, c.close));
            const bottom = y(Math.min(c.open, c.close));
            const vh = (c.volume / maxVol) * (VOL_H - 4);
            return (
              <g key={c.time}>
                <line x1={cx} x2={cx} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth={1} />
                <rect x={cx - bodyW / 2} y={top} width={bodyW} height={Math.max(1, bottom - top)} fill={color} />
                <rect
                  x={cx - bodyW / 2}
                  y={H - vh}
                  width={bodyW}
                  height={vh}
                  fill={up ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.35)"}
                />
              </g>
            );
          })}

          {hover !== null && (
            <line
              x1={hover * step + step / 2}
              x2={hover * step + step / 2}
              y1={0}
              y2={H}
              stroke="rgba(216,180,254,0.5)"
              strokeDasharray="2 3"
            />
          )}
        </svg>
      )}
    </div>
  );
}

function Placeholder({ text }: { text: string }) {
  return (
    <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-purple-500/20 px-4 text-center text-sm text-gray-500">
      {text}
    </div>
  );
}

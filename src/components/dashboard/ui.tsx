"use client";

import { useState, type ReactNode } from "react";
import type { Risk } from "./types";
import { formatPercent } from "./format";

export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-purple-500/15 bg-[#0c0a18]/90 shadow-[0_0_40px_-24px_rgba(168,85,247,0.6)] ${className}`}
    >
      {children}
    </div>
  );
}

// Coin logo from DEX Screener, or a coloured letter if there isn't one.
export function TokenAvatar({
  src,
  symbol,
  size = 36,
}: {
  src?: string | null;
  symbol: string;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  const letter = (symbol || "?").replace(/^\$/, "").charAt(0).toUpperCase();
  const hue = [...(symbol || "?")].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;

  if (src && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        onError={() => setBroken(true)}
        className="shrink-0 rounded-full bg-purple-950 object-cover ring-1 ring-purple-500/30"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-1 ring-purple-500/30"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `linear-gradient(135deg, hsl(${hue} 70% 45%), hsl(${(hue + 60) % 360} 70% 30%))`,
      }}
    >
      {letter}
    </div>
  );
}

export function ScoreBadge({ score, large = false }: { score: number; large?: boolean }) {
  const tone =
    score >= 75
      ? "border-green-400/60 text-green-300 shadow-[0_0_16px_-4px_rgba(74,222,128,0.6)]"
      : score >= 60
        ? "border-purple-400/70 text-white shadow-[0_0_16px_-4px_rgba(168,85,247,0.8)]"
        : score >= 45
          ? "border-yellow-400/50 text-yellow-200"
          : "border-red-500/60 text-red-300";

  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg border bg-purple-950/40 font-bold tabular-nums ${tone} ${
        large ? "min-w-14 px-3 py-1.5 text-xl" : "min-w-11 px-2 py-1 text-base"
      }`}
    >
      {score}
    </span>
  );
}

export function RiskBadge({ risk }: { risk: Risk }) {
  const tone =
    risk === "Low"
      ? "border-green-500/40 bg-green-500/10 text-green-300"
      : risk === "Medium"
        ? "border-yellow-500/40 bg-yellow-500/10 text-yellow-300"
        : "border-red-500/40 bg-red-500/10 text-red-300";
  return (
    <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${tone}`}>
      {risk}
    </span>
  );
}

export function Change({ value, className = "" }: { value: number | null | undefined; className?: string }) {
  const tone =
    value === null || value === undefined
      ? "text-gray-500"
      : value >= 0
        ? "text-green-400"
        : "text-red-400";
  return <span className={`${tone} tabular-nums ${className}`}>{formatPercent(value)}</span>;
}

export function StatusDot({ on }: { on: boolean }) {
  return (
    <span className="relative inline-flex h-2.5 w-2.5">
      {on && (
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-60" />
      )}
      <span
        className={`relative inline-flex h-2.5 w-2.5 rounded-full ${on ? "bg-green-400" : "bg-gray-600"}`}
      />
    </span>
  );
}

// Tiny trend line for the stat cards.
export function Sparkline({
  values,
  color = "#a855f7",
  bars = false,
}: {
  values: number[] | undefined;
  color?: string;
  bars?: boolean;
}) {
  if (!values || values.length < 2) return null;
  const w = 120;
  const h = 36;
  const max = Math.max(...values, 1);
  const min = bars ? 0 : Math.min(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => h - 2 - ((v - min) / span) * (h - 4);

  if (bars) {
    const bw = w / values.length;
    return (
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-8 w-full" aria-hidden="true">
        {values.map((v, i) => (
          <rect
            key={i}
            x={i * bw + bw * 0.15}
            y={y(v)}
            width={bw * 0.7}
            height={h - y(v)}
            rx={1}
            fill={color}
            opacity={0.35 + (0.65 * i) / values.length}
          />
        ))}
      </svg>
    );
  }

  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-8 w-full" aria-hidden="true">
      <polygon points={`0,${h} ${line} ${w},${h}`} fill={color} opacity={0.15} />
      <polyline points={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}

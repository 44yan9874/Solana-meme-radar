"use client";

import { useEffect, useState } from "react";
import LiquidityChart from "@/components/LiquidityChart";
import { CandleChart } from "./CandleChart";
import { RecentTrades } from "./RecentTrades";
import type { Token } from "./types";
import { riskOf } from "./types";
import { formatAge, formatCount, formatPrice, formatUsd, shortAddress } from "./format";
import { Change, Panel, RiskBadge, TokenAvatar } from "./ui";

export function TokenDetail({
  token,
  watched,
  onToggleWatch,
  onClose,
}: {
  token: Token;
  watched: boolean;
  onToggleWatch: (address: string) => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  // Close with Escape; stop the page behind from scrolling.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(token.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard not available; ignore.
    }
  }

  const b = token.scoreBreakdown;
  const accountAgeDays = token.twitterAccountAgeDays ?? null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${token.symbol} details`}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-t-3xl border border-purple-500/25 bg-[#09071a] p-4 shadow-[0_0_80px_-20px_rgba(168,85,247,0.7)] sm:rounded-3xl sm:p-6"
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <TokenAvatar src={token.imageUrl} symbol={token.symbol} size={56} />
            <div>
              <div className="flex items-baseline gap-2">
                <h2 className="text-2xl font-bold">{token.symbol}</h2>
                <span className="text-gray-400">{token.name}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-gray-400">
                <button type="button" onClick={copyAddress} className="font-mono hover:text-white">
                  {copied ? "Copied!" : `${shortAddress(token.address)} ⧉`}
                </button>
                {token.twitter && <ExtLink href={token.twitter}>X</ExtLink>}
                {token.telegram && <ExtLink href={token.telegram}>Telegram</ExtLink>}
                {token.website && <ExtLink href={token.website}>Website</ExtLink>}
                <ExtLink href={token.dexUrl}>DEX Screener</ExtLink>
                <ExtLink href={`https://solscan.io/token/${token.address}`}>Solscan</ExtLink>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleWatch(token.address)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                watched
                  ? "border border-yellow-400/50 text-yellow-300"
                  : "bg-gradient-to-r from-purple-600 to-violet-600 text-white"
              }`}
            >
              {watched ? "★ Watching" : "☆ Watchlist"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-xl border border-purple-500/30 px-3 py-2 text-gray-300 hover:text-white"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)_280px]">
          {/* Market numbers */}
          <Panel className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 sm:grid-cols-3 lg:grid-cols-1">
            <Stat label="Price" value={formatPrice(token.priceUsd)}>
              <Change value={token.change1h} className="text-sm" /> <span className="text-xs text-gray-500">1h</span>
            </Stat>
            <Stat label="Market cap" value={formatUsd(token.marketCap)} />
            <Stat label="Liquidity" value={formatUsd(token.liquidity)} />
            <Stat label="1h volume" value={formatUsd(token.volume1h)} />
            <Stat label="24h volume" value={formatUsd(token.volume24h)} />
            <Stat label="Age" value={formatAge(token.ageMinutes)} />
          </Panel>

          {/* Price chart */}
          <Panel className="min-w-0 p-4">
            {token.pairAddress ? (
              <CandleChart pool={token.pairAddress} defaultFrame={token.ageMinutes < 180 ? "1m" : "5m"} />
            ) : (
              <p className="py-20 text-center text-sm text-gray-500">No trading pool found for a chart.</p>
            )}
          </Panel>

          {/* Score */}
          <Panel className="p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Token Score</h3>
              <RiskBadge risk={riskOf(token)} />
            </div>
            <div className="mt-2 flex justify-center">
              <ScoreRing score={token.score} />
            </div>
            {b && (
              <div className="mt-3 space-y-2.5">
                <Bar label="Money flow" value={b.moneyFlow} max={35} />
                <Bar label="Momentum" value={b.momentum} max={20} />
                <Bar label="Safety" value={b.safety} max={25} />
                <Bar label="Social" value={b.social} max={20} />
                {!!b.room && (
                  <div className={`flex justify-between text-xs ${b.room > 0 ? "text-green-300" : "text-yellow-300"}`}>
                    <span>Room to grow</span>
                    <span>
                      {b.room > 0 ? "+" : "−"}
                      {Math.abs(b.room)}
                    </span>
                  </div>
                )}
                {b.penalty > 0 && (
                  <div className="flex justify-between text-xs text-red-300">
                    <span>Penalties</span>
                    <span>−{b.penalty}</span>
                  </div>
                )}
              </div>
            )}
            {token.flags && token.flags.length > 0 && (
              <ul className="mt-4 space-y-1.5 border-t border-purple-500/10 pt-3">
                {token.flags.map((f) => (
                  <li
                    key={f.text}
                    className={`text-sm ${f.level === "red" ? "text-red-300" : "text-yellow-300"}`}
                  >
                    {f.level === "red" ? "🔴" : "🟡"} {f.text}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
          {/* Social */}
          <Panel className="p-4">
            <h3 className="mb-3 font-semibold">Social Intelligence</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1 2xl:grid-cols-3">
              <SocialCard
                title="X / Twitter"
                href={token.twitter}
                lines={
                  token.twitter
                    ? [
                        `${formatCount(token.twitterFollowers ?? null)} followers`,
                        token.mentions24h !== null && token.mentions24h !== undefined
                          ? `${token.mentions24h >= 20 ? "20+" : token.mentions24h} mentions (24h)`
                          : "Mentions: top coins only",
                        accountAgeDays !== null ? `Account ${accountAgeDays} days old` : "",
                      ]
                    : ["No X account linked"]
                }
                warn={accountAgeDays !== null && accountAgeDays > 180}
              />
              <SocialCard
                title="Telegram"
                href={token.telegram}
                lines={
                  token.telegram
                    ? [
                        token.telegramMembers !== null
                          ? `${formatCount(token.telegramMembers)} members`
                          : "Members not available",
                      ]
                    : ["No Telegram linked"]
                }
              />
              <SocialCard
                title="Website"
                href={token.website}
                lines={[token.website ? hostOf(token.website) : "No website linked"]}
              />
            </div>
          </Panel>

          {/* Liquidity & risk */}
          <Panel className="p-4">
            <h3 className="mb-3 font-semibold">Liquidity &amp; Risk</h3>
            <div className="space-y-2.5 text-sm">
              <Row
                label="Top 10 wallets hold"
                value={
                  token.top10HolderPercent === null || token.top10HolderPercent === undefined
                    ? "Unknown"
                    : `${token.top10HolderPercent}%`
                }
                bad={(token.top10HolderPercent ?? 0) > 35}
              />
              <Row
                label="Bought at launch (insiders)"
                value={
                  token.bundlePct == null && token.creatorPct == null
                    ? "Not checked"
                    : `${((token.bundlePct ?? 0) + (token.creatorPct ?? 0)).toFixed(1)}%` +
                      (token.creatorPct ? ` (creator ${token.creatorPct}%)` : "")
                }
                bad={(token.bundlePct ?? 0) + (token.creatorPct ?? 0) >= 40 || (token.creatorPct ?? 0) >= 20}
              />
              <Row
                label="Trades per wallet"
                value={
                  token.tradesSampled && token.tradeWallets
                    ? `${(token.tradesSampled / token.tradeWallets).toFixed(1)} (${token.tradeWallets} wallets)`
                    : "–"
                }
                bad={!!token.tradesSampled && !!token.tradeWallets && token.tradesSampled / token.tradeWallets >= 8}
              />
              <Row
                label="Pool vs market cap"
                value={
                  token.marketCap > 0
                    ? `${Math.round((token.liquidity / token.marketCap) * 100)}%`
                    : "–"
                }
                bad={token.marketCap > 0 && token.liquidity / token.marketCap < 0.05}
              />
              <Row
                label="Liquidity change (1h)"
                value={
                  token.liquidityDropPercent === null
                    ? "Not enough history"
                    : token.liquidityDropPercent > 0
                      ? `−${token.liquidityDropPercent.toFixed(1)}%`
                      : "Stable"
                }
                bad={(token.liquidityDropPercent ?? 0) >= 15}
              />
              <Row
                label="Buys / sells (24h)"
                value={
                  token.buys24h !== undefined && token.sells24h !== undefined
                    ? `${formatCount(token.buys24h)} / ${formatCount(token.sells24h)}`
                    : "–"
                }
              />
            </div>
            <div className="mt-4">
              <LiquidityChart address={token.address} compact />
            </div>
          </Panel>

          {/* Trades */}
          <Panel className="p-4">
            <h3 className="mb-3 font-semibold">Recent Trades</h3>
            {token.pairAddress ? (
              <RecentTrades pool={token.pairAddress} />
            ) : (
              <p className="py-6 text-center text-sm text-gray-500">No trading pool found.</p>
            )}
          </Panel>
        </div>

        <p className="mt-4 text-center text-xs text-gray-600">
          Data from DEX Screener, Helius, SocialData and Telegram · Not financial advice
        </p>
      </div>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  const color = score >= 75 ? "#4ade80" : score >= 60 ? "#a855f7" : score >= 45 ? "#facc15" : "#f87171";
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(168,85,247,0.12)" strokeWidth="10" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          style={{ filter: `drop-shadow(0 0 6px ${color})` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-bold tabular-nums">{score}</span>
        <span className="text-xs text-gray-500">/ 100</span>
      </div>
    </div>
  );
}

function Bar({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className="text-gray-400">{label}</span>
        <span className="tabular-nums text-gray-200">
          {value}/{max}
        </span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-purple-500/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-purple-500 to-fuchsia-400"
          style={{ width: `${(value / max) * 100}%` }}
        />
      </div>
    </div>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-gray-500">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      {children && <div>{children}</div>}
    </div>
  );
}

function Row({ label, value, bad = false }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-gray-400">{label}</span>
      <span className={`font-medium tabular-nums ${bad ? "text-red-300" : "text-gray-100"}`}>{value}</span>
    </div>
  );
}

function SocialCard({
  title,
  href,
  lines,
  warn = false,
}: {
  title: string;
  href: string | null;
  lines: string[];
  warn?: boolean;
}) {
  return (
    <Panel className="flex flex-col p-4">
      <div className="font-semibold">{title}</div>
      <div className="mt-2 flex-1 space-y-1 text-sm">
        {lines.filter(Boolean).map((line) => (
          <div key={line} className={href ? "text-gray-200" : "text-gray-500"}>
            {line}
          </div>
        ))}
        {warn && <div className="text-xs text-red-300">Old account — may be recycled</div>}
      </div>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 rounded-lg bg-purple-600/30 py-1.5 text-center text-sm text-purple-100 hover:bg-purple-600/50"
        >
          View
        </a>
      )}
    </Panel>
  );
}

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-purple-300 hover:text-white">
      {children} ↗
    </a>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

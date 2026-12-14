"use client";

import { useState } from "react";

import type { Stats, Token } from "./types";
import { timeAgo } from "./format";
import { Change, Panel, StatusDot } from "./ui";
import { SolChart } from "./SolChart";
import { isOffensiveName } from "@/lib/nameFilter";

export function MarketOverview({ stats }: { stats: Stats | null }) {
  return (
    <Panel className="p-4">
      <h3 className="font-semibold">Market Overview</h3>
      <div className="mt-3 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#9945FF] to-[#14F195] text-sm font-black text-black">
          ◎
        </div>
        <div>
          <div className="text-xs text-gray-400">Solana (SOL)</div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums">
              {stats?.sol ? `$${stats.sol.priceUsd.toFixed(2)}` : "–"}
            </span>
            {stats?.sol && <Change value={stats.sol.change24h} className="text-sm" />}
            {stats?.sol && <span className="text-xs text-gray-500">24h</span>}
          </div>
        </div>
      </div>
      {stats?.sol?.pool && <SolChart pool={stats.sol.pool} />}
    </Panel>
  );
}

export function ScanningSources({ stats, radarOk }: { stats: Stats | null; radarOk: boolean }) {
  const s = stats?.sources;
  const rows = [
    { name: "Pump.fun live feed", on: !!stats?.online?.pumpfun, note: timeAgo(s?.pumpfun) },
    { name: "DEX Screener", on: radarOk, note: radarOk ? "responding" : "no response" },
    { name: "Liquidity tracker", on: !!stats?.online?.liquidity, note: timeAgo(s?.liquidity) },
    { name: "X / Twitter", on: !!stats?.online?.x, note: s?.x ? `checked ${timeAgo(s.x)}` : "no checks yet" },
    { name: "Telegram alerts", on: !!s?.telegram, note: s?.telegram ? `last ${timeAgo(s.telegram)}` : "no alerts yet" },
  ];

  return (
    <Panel className="p-4">
      <h3 className="font-semibold">Scanning Sources</h3>
      <ul className="mt-3 space-y-2.5">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-gray-200">{r.name}</span>
            <span className="flex items-center gap-2 text-xs">
              <span className="text-gray-500">{r.note}</span>
              <StatusDot on={r.on} />
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

type AlertTab = "all" | "early" | "radar" | "today";

export function RecentAlerts({
  stats,
  tokens,
  onSelect,
  showAllNames,
}: {
  stats: Stats | null;
  tokens: Token[];
  onSelect: (token: Token) => void;
  showAllNames: boolean;
}) {
  const [tab, setTab] = useState<AlertTab>("all");
  const [showAll, setShowAll] = useState(false);
  const all = stats?.recentAlerts ?? [];
  const today = new Date().toDateString();

  const filtered = all.filter((a) => {
    if (tab === "early") return a.kind === "early";
    if (tab === "radar") return tokens.some((t) => t.address === a.token_address);
    if (tab === "today") return new Date(a.alerted_at).toDateString() === today;
    return true;
  });
  const alerts = showAll ? filtered : filtered.slice(0, 5);

  return (
    <Panel className="p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Alerts</h3>
        <span className="text-xs text-gray-500">
          {stats?.alerts24h != null ? `${stats.alerts24h} in 24h` : ""}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {(
          [
            ["all", "All"],
            ["early", "🟡 Early"],
            ["radar", "On radar"],
            ["today", "Today"],
          ] as [AlertTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-md px-2.5 py-1 text-xs ${
              tab === id ? "bg-purple-600 text-white" : "bg-purple-500/10 text-gray-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {alerts.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">
          {all.length === 0
            ? "No alerts yet. You'll get a Telegram message when a coin scores 65+, or a 🟡 early alert when a brand-new coin shows strong early buying."
            : "No alerts in this view."}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {alerts.map((a) => {
            const live = tokens.find((t) => t.address === a.token_address);
            return (
              <li key={a.token_address}>
                <button
                  type="button"
                  onClick={() =>
                    live
                      ? onSelect(live)
                      : window.open(`https://dexscreener.com/solana/${a.token_address}`, "_blank", "noopener")
                  }
                  className="flex w-full items-start gap-3 rounded-lg text-left hover:bg-purple-500/5"
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      a.kind === "early" ? "bg-yellow-500/15" : "bg-purple-600/20"
                    }`}
                  >
                    {a.kind === "early" ? "🟡" : "🚨"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">
                      {a.kind === "early" ? "Early mover (high risk)" : "High score token"}
                    </span>
                    <span className="block truncate text-xs text-gray-400">
                      {!showAllNames && isOffensiveName(a.symbol)
                        ? "[name hidden]"
                        : a.symbol || "Coin"}{" "}
                      — score {a.score ?? "?"}
                    </span>
                    <span className="block text-[11px] text-gray-600">
                      {timeAgo(a.alerted_at)}
                      {live ? " · on radar now" : " · opens DEX Screener"}
                    </span>
                  </span>
                  <span className="mt-2 text-gray-600">›</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {filtered.length > 5 && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="mt-3 w-full rounded-lg border border-purple-500/20 py-1.5 text-xs text-purple-200 hover:bg-purple-500/10"
        >
          {showAll ? "Show fewer" : `Show all ${filtered.length}`}
        </button>
      )}
    </Panel>
  );
}

// Coins that scored high enough for an alert, but the rug check stopped them.
// Shows that the radar is still working during quiet spells.
export function BlockedCoins({ stats, showAllNames }: { stats: Stats | null; showAllNames: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const blocks = stats?.rugBlocks;
  const list = showAll ? blocks ?? [] : (blocks ?? []).slice(0, 5);

  return (
    <Panel className="p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Blocked for rug risk</h3>
        <span className="text-xs text-gray-500">{blocks ? `${blocks.length} in 24h` : ""}</span>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Coins that scored high enough to alert, but the safety check stopped them.
      </p>

      {stats && blocks === null ? (
        <p className="mt-3 text-sm text-gray-500">
          Not switched on yet. Run <code className="text-purple-300">supabase/rug_blocks.sql</code> in Supabase to start
          logging blocked coins.
        </p>
      ) : list.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">No coins blocked in the last 24 hours.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {list.map((b) => (
            <li key={`${b.token_address}-${b.kind}`}>
              <a
                href={`https://dexscreener.com/solana/${b.token_address}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-start gap-3 rounded-lg text-left hover:bg-purple-500/5"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/15">
                  🛑
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {!showAllNames && isOffensiveName(b.symbol) ? "[name hidden]" : b.symbol || "Coin"}
                    <span className="ml-1.5 text-[11px] font-normal text-gray-500">
                      {b.kind === "early" ? "early alert" : "radar alert"}
                    </span>
                  </span>
                  <span className="block text-xs text-red-300/80">{b.reasons[0] ?? "failed the rug check"}</span>
                  {b.reasons.length > 1 && (
                    <span className="block text-[11px] text-gray-500">+{b.reasons.length - 1} more reason(s)</span>
                  )}
                  <span className="block text-[11px] text-gray-600">{timeAgo(b.blocked_at)} · opens DEX Screener</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}

      {(blocks?.length ?? 0) > 5 && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="mt-3 w-full rounded-lg border border-purple-500/20 py-1.5 text-xs text-purple-200 hover:bg-purple-500/10"
        >
          {showAll ? "Show fewer" : `Show all ${blocks?.length}`}
        </button>
      )}
    </Panel>
  );
}

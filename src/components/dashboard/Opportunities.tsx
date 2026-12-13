"use client";

import type { FilterSummary, Token } from "./types";
import { riskOf } from "./types";
import { formatAge, formatPrice, formatUsd } from "./format";
import { Change, Panel, RiskBadge, ScoreBadge, TokenAvatar } from "./ui";

export type Tab = "all" | "new" | "high" | "watchlist" | "risks";

export const HIGH_SCORE = 65;
// Coins scoring below this aren't shown on the Live Radar (they're still
// tracked on the Analytics page, so the score can be checked).
export const MIN_SHOWN_SCORE = 60;

export function filterTokens(tokens: Token[], tab: Tab, watchlist: Set<string>, search: string) {
  const q = search.trim().toLowerCase();
  return tokens.filter((t) => {
    if (q && !`${t.name} ${t.symbol} ${t.address}`.toLowerCase().includes(q)) return false;
    if (tab === "new") return t.ageMinutes <= 60;
    if (tab === "high") return t.score >= HIGH_SCORE;
    if (tab === "watchlist") return watchlist.has(t.address);
    if (tab === "risks") return riskOf(t) === "High";
    return true;
  });
}

export function Opportunities({
  tokens,
  loading,
  error,
  filter,
  tab,
  onTab,
  watchlist,
  onToggleWatch,
  onSelect,
  search,
  autoRefresh,
  onAutoRefresh,
  onRefresh,
  lowScoreHidden = 0,
}: {
  tokens: Token[];
  loading: boolean;
  error: boolean;
  filter: FilterSummary | null;
  tab: Tab;
  onTab: (tab: Tab) => void;
  watchlist: Set<string>;
  onToggleWatch: (address: string) => void;
  onSelect: (token: Token) => void;
  search: string;
  autoRefresh: boolean;
  onAutoRefresh: (on: boolean) => void;
  onRefresh: () => void;
  lowScoreHidden?: number;
}) {
  const counts: Record<Tab, number> = {
    all: filterTokens(tokens, "all", watchlist, search).length,
    new: filterTokens(tokens, "new", watchlist, search).length,
    high: filterTokens(tokens, "high", watchlist, search).length,
    watchlist: filterTokens(tokens, "watchlist", watchlist, search).length,
    risks: filterTokens(tokens, "risks", watchlist, search).length,
  };
  const shown = filterTokens(tokens, tab, watchlist, search);

  const tabs: { id: Tab; label: string }[] = [
    { id: "all", label: "All Tokens" },
    { id: "new", label: "New (<1h)" },
    { id: "high", label: `High Score (${HIGH_SCORE}+)` },
    { id: "watchlist", label: "Watchlist" },
    { id: "risks", label: "Risks" },
  ];

  const dropped = filter
    ? Object.entries(filter.dropped)
        .filter(([, n]) => n > 0)
        .map(([reason, n]) => `${reason} ${n}`)
        .join(" · ")
    : "";

  return (
    <Panel className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Live Opportunities</h2>
        <div className="flex items-center gap-3 text-xs text-gray-400">
          <label className="flex cursor-pointer items-center gap-2">
            Auto refresh
            <button
              type="button"
              role="switch"
              aria-checked={autoRefresh}
              onClick={() => onAutoRefresh(!autoRefresh)}
              className={`relative h-5 w-9 rounded-full transition ${
                autoRefresh ? "bg-purple-600" : "bg-gray-700"
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${
                  autoRefresh ? "left-[18px]" : "left-0.5"
                }`}
              />
            </button>
          </label>
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-lg border border-purple-500/30 px-3 py-1.5 text-purple-200 hover:bg-purple-500/10"
          >
            {loading ? "Scanning…" : "Refresh"}
          </button>
        </div>
      </div>

      {filter && (
        <p className="mt-2 text-xs text-gray-500">
          Money filter: <span className="text-gray-300">{filter.passed}</span> of{" "}
          {filter.checked} coins passed{dropped && <> · dropped: {dropped}</>}
          {lowScoreHidden > 0 && (
            <> · {lowScoreHidden} scoring under {MIN_SHOWN_SCORE} hidden</>
          )}
        </p>
      )}

      <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTab(t.id)}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs transition ${
              tab === t.id
                ? "border-purple-400/60 bg-purple-600/25 text-white"
                : "border-transparent text-gray-400 hover:text-white"
            }`}
          >
            {t.label} ({counts[t.id]})
          </button>
        ))}
      </div>

      {loading && tokens.length === 0 ? (
        <Empty text="Scanning Solana…" />
      ) : error && tokens.length === 0 ? (
        <Empty text="The radar couldn't load. Try Refresh." />
      ) : shown.length === 0 ? (
        <Empty
          text={
            tab === "watchlist"
              ? "Star a coin to add it to your watchlist."
              : tokens.length === 0
                ? `No coins scoring ${MIN_SHOWN_SCORE}+ right now.`
                : "No coins in this view right now."
          }
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="mt-3 hidden overflow-x-auto md:block">
            <table className="w-full whitespace-nowrap text-sm">
              <thead className="text-[11px] uppercase tracking-wide text-gray-500">
                <tr className="border-b border-purple-500/10">
                  <th className="hidden px-1.5 py-3 text-left font-medium 2xl:table-cell">#</th>
                  <th className="px-1.5 py-3 text-left font-medium">Token</th>
                  <th className="px-1.5 py-3 text-left font-medium">Price · 1h</th>
                  <th className="hidden px-1.5 py-3 text-left font-medium 2xl:table-cell">Market cap</th>
                  <th className="px-1.5 py-3 text-left font-medium">Liquidity</th>
                  <th className="px-1.5 py-3 text-left font-medium">1h volume</th>
                  <th className="px-1.5 py-3 text-left font-medium">Age</th>
                  <th className="hidden px-1.5 py-3 text-left font-medium 2xl:table-cell">Social</th>
                  <th className="px-1.5 py-3 text-left font-medium">Risk</th>
                  <th className="px-1.5 py-3 text-left font-medium">Score</th>
                  <th className="px-1.5 py-3 text-left font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t, i) => (
                  <tr
                    key={t.address}
                    onClick={() => onSelect(t)}
                    className="cursor-pointer border-b border-purple-500/5 transition hover:bg-purple-500/5"
                  >
                    <td className="hidden px-1.5 py-3 text-gray-500 2xl:table-cell">{i + 1}</td>
                    <td className="px-1.5 py-3">
                      <div className="flex items-center gap-3">
                        <TokenAvatar src={t.imageUrl} symbol={t.symbol} />
                        <div className="min-w-0">
                          <div className="max-w-[120px] truncate font-semibold">{t.symbol}</div>
                          <div className="max-w-[120px] truncate text-xs text-gray-500">{t.name}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-1.5 py-3">
                      <div className="tabular-nums">{formatPrice(t.priceUsd)}</div>
                      <Change value={t.change1h} className="text-xs" />
                    </td>
                    <td className="hidden px-1.5 py-3 tabular-nums 2xl:table-cell">{formatUsd(t.marketCap)}</td>
                    <td className="px-1.5 py-3 tabular-nums">{formatUsd(t.liquidity)}</td>
                    <td className="px-1.5 py-3 tabular-nums">{formatUsd(t.volume1h)}</td>
                    <td className="px-1.5 py-3 text-gray-300">{formatAge(t.ageMinutes, true)}</td>
                    <td className="hidden px-1.5 py-3 font-semibold text-purple-300 tabular-nums 2xl:table-cell">
                      {t.socialScore}
                    </td>
                    <td className="px-1.5 py-3">
                      <RiskBadge risk={riskOf(t)} />
                    </td>
                    <td className="px-1.5 py-3">
                      <ScoreBadge score={t.score} />
                    </td>
                    <td className="px-1.5 py-3">
                      <RowActions token={t} watched={watchlist.has(t.address)} onToggleWatch={onToggleWatch} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone list */}
          <div className="mt-3 flex flex-col divide-y divide-purple-500/10 md:hidden">
            {shown.map((t) => (
              <button
                key={t.address}
                type="button"
                onClick={() => onSelect(t)}
                className="flex items-center gap-3 py-3 text-left"
              >
                <TokenAvatar src={t.imageUrl} symbol={t.symbol} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold">{t.symbol}</span>
                    {watchlist.has(t.address) && <span className="text-yellow-400">★</span>}
                  </div>
                  <div className="truncate text-xs text-gray-500">
                    {formatUsd(t.marketCap)} MC · {formatAge(t.ageMinutes, true)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm tabular-nums">{formatPrice(t.priceUsd)}</div>
                  <Change value={t.change1h} className="text-xs" />
                </div>
                <ScoreBadge score={t.score} />
              </button>
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}

function RowActions({
  token,
  watched,
  onToggleWatch,
}: {
  token: Token;
  watched: boolean;
  onToggleWatch: (address: string) => void;
}) {
  return (
    <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        title={watched ? "Remove from watchlist" : "Add to watchlist"}
        onClick={() => onToggleWatch(token.address)}
        className={`text-lg leading-none ${watched ? "text-yellow-400" : "text-gray-500 hover:text-white"}`}
      >
        {watched ? "★" : "☆"}
      </button>
      <a
        href={token.dexUrl}
        target="_blank"
        rel="noopener noreferrer"
        title="Open on DEX Screener"
        className="text-gray-500 hover:text-white"
      >
        ↗
      </a>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="py-14 text-center text-sm text-gray-500">{text}</div>;
}

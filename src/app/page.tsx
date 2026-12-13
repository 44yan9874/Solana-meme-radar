"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Logo, MobileNav, Sidebar, type NavTarget } from "@/components/dashboard/Sidebar";
import { HIGH_SCORE, Opportunities, type Tab } from "@/components/dashboard/Opportunities";
import { TokenDetail } from "@/components/dashboard/TokenDetail";
import { MarketOverview, RecentAlerts, ScanningSources } from "@/components/dashboard/SidePanels";
import { NewLaunches } from "@/components/dashboard/NewLaunches";
import { Panel, Sparkline, StatusDot } from "@/components/dashboard/ui";
import { formatCount } from "@/components/dashboard/format";
import { useShowAllNames } from "@/components/dashboard/namePreference";
import type { FilterSummary, Launch, LaunchSummary, Stats, Token } from "@/components/dashboard/types";

const REFRESH_MS = 60_000;
const WATCHLIST_KEY = "smr-watchlist";
const WATCHLIST_EVENT = "smr-watchlist-change";

// The watchlist is kept in this browser only (localStorage).
function readWatchlist() {
  try {
    return localStorage.getItem(WATCHLIST_KEY) || "[]";
  } catch {
    return "[]";
  }
}

function subscribeWatchlist(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(WATCHLIST_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(WATCHLIST_EVENT, onChange);
  };
}

export default function Home() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [filter, setFilter] = useState<FilterSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [radarError, setRadarError] = useState(false);
  const [launches, setLaunches] = useState<Launch[]>([]);
  const [launchesError, setLaunchesError] = useState(false);
  const [launchSummary, setLaunchSummary] = useState<LaunchSummary | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);

  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [selected, setSelected] = useState<Token | null>(null);
  const [active, setActive] = useState<NavTarget>("dashboard");
  const watchlistJson = useSyncExternalStore(subscribeWatchlist, readWatchlist, () => "[]");
  const watchlist = useMemo(() => {
    try {
      const list = JSON.parse(watchlistJson);
      return new Set<string>(Array.isArray(list) ? list.map(String) : []);
    } catch {
      return new Set<string>();
    }
  }, [watchlistJson]);

  const isFetchingRef = useRef(false);
  const [showAllNames, setShowAllNames] = useShowAllNames();

  function toggleWatch(address: string) {
    const next = new Set(watchlist);
    if (next.has(address)) next.delete(address);
    else next.add(address);
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify([...next]));
      window.dispatchEvent(new Event(WATCHLIST_EVENT));
    } catch {
      // Storage unavailable (e.g. private mode); nothing to save to.
    }
  }

  const loadTokens = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setLoading(true);
    try {
      const response = await fetch("/api/tokens");
      const data = await response.json();
      setTokens(data.tokens || []);
      setFilter(data.filter || null);
      setRadarError(!response.ok);
    } catch (error) {
      console.error("Failed to load tokens:", error);
      setRadarError(true);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, []);

  const loadLaunches = useCallback(async () => {
    try {
      const response = await fetch("/api/launches");
      const data = await response.json();
      setLaunches(data.launches || []);
      setLaunchSummary(data.hidden ? { checked: data.checked ?? 0, hidden: data.hidden } : null);
      setLaunchesError(!response.ok);
    } catch (error) {
      console.error("Failed to load launches:", error);
      setLaunchesError(true);
    }
  }, []);

  const loadStats = useCallback(async () => {
    try {
      const response = await fetch("/api/stats");
      if (response.ok) setStats(await response.json());
    } catch (error) {
      console.error("Failed to load stats:", error);
    }
  }, []);

  const refreshAll = useCallback(() => {
    loadTokens();
    loadLaunches();
    loadStats();
  }, [loadTokens, loadLaunches, loadStats]);

  // First load straight away.
  useEffect(() => {
    const first = setTimeout(refreshAll, 0);
    return () => clearTimeout(first);
  }, [refreshAll]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(refreshAll, REFRESH_MS);
    return () => clearInterval(interval);
  }, [autoRefresh, refreshAll]);

  // The open detail panel shows the newest numbers after each refresh.
  const selectedToken = selected
    ? tokens.find((t) => t.address === selected.address) ?? selected
    : null;

  function navigate(target: NavTarget) {
    setActive(target);
    if (target === "watchlist") setTab("watchlist");
    if (target === "radar") setTab("all");
    const id =
      target === "dashboard" ? "top" : target === "watchlist" ? "radar" : target;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Coins with slurs in their names are hidden unless the user opts in.
  const visibleTokens = showAllNames ? tokens : tokens.filter((t) => !t.offensiveName);
  const visibleLaunches = showAllNames ? launches : launches.filter((l) => !l.offensiveName);
  const hiddenNames =
    tokens.length - visibleTokens.length + (launches.length - visibleLaunches.length);

  const highScoreCount = visibleTokens.filter((t) => t.score >= HIGH_SCORE).length;
  const pumpfunLive = !!stats?.online?.pumpfun;

  return (
    <div className="flex min-h-screen bg-[#05040b] text-white [background-image:radial-gradient(ellipse_at_top_left,rgba(124,58,237,0.18),transparent_45%),radial-gradient(ellipse_at_bottom_right,rgba(168,85,247,0.12),transparent_45%)]">
      <Sidebar active={active} onNavigate={navigate} />

      <main id="top" className="min-w-0 flex-1 px-4 pb-28 pt-4 sm:px-6 lg:pb-10 lg:pt-6">
        {/* Header */}
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="lg:hidden">
            <Logo />
          </div>

          <Panel className="flex items-center gap-3 px-4 py-2.5">
            <StatusDot on={!radarError} />
            <div className="leading-tight">
              <div className="text-xs font-semibold text-green-400">
                {radarError ? "RADAR OFFLINE" : "LIVE SCANNING"}
              </div>
              <div className="hidden text-[11px] text-gray-500 sm:block">
                Pump.fun, DEX Screener &amp; socials
              </div>
            </div>
          </Panel>

          <label
            className="flex cursor-pointer items-center gap-2 text-xs text-gray-400 sm:ml-auto"
            title="Some coins have slurs or hateful words in their names. They're hidden unless you turn this on."
          >
            <input
              type="checkbox"
              checked={showAllNames}
              onChange={(e) => setShowAllNames(e.target.checked)}
              className="accent-purple-500"
            />
            Show all coin names
            {!showAllNames && hiddenNames > 0 && (
              <span className="text-gray-600">({hiddenNames} hidden)</span>
            )}
          </label>

          <div className="order-last w-full sm:order-none sm:w-80">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, symbol or address…"
              className="w-full rounded-xl border border-purple-500/20 bg-[#0c0a18] px-4 py-2.5 text-sm text-white placeholder:text-gray-500 focus:border-purple-400/60 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            {/* Stat cards */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatCard
                label="Coins scanned"
                value={formatCount(filter?.checked)}
                sub="this refresh"
                spark={<Sparkline values={stats?.history?.checked} bars />}
              />
              <StatCard
                label="Passed money filter"
                value={formatCount(filter?.passed)}
                sub={
                  filter && filter.checked > 0
                    ? `${Math.round((filter.passed / filter.checked) * 100)}% of scanned`
                    : ""
                }
                spark={<Sparkline values={stats?.history?.passed} />}
              />
              <StatCard
                label="New launches today"
                value={formatCount(stats?.launches24h)}
                sub={
                  stats?.launchesLastHour != null
                    ? `${formatCount(stats.launchesLastHour)} in the last hour`
                    : ""
                }
                live={pumpfunLive}
                spark={<Sparkline values={stats?.history?.launchesPerHour} color="#22c55e" />}
              />
              <StatCard
                label={`High score (${HIGH_SCORE}+)`}
                value={formatCount(highScoreCount)}
                sub={
                  stats?.alerts24h != null ? `${stats.alerts24h} alerts in 24h` : ""
                }
                accent
                spark={<Sparkline values={stats?.history?.high} bars />}
              />
            </div>

            <section id="radar" className="scroll-mt-4">
              <Opportunities
                tokens={visibleTokens}
                loading={loading}
                error={radarError}
                filter={filter}
                tab={tab}
                onTab={setTab}
                watchlist={watchlist}
                onToggleWatch={toggleWatch}
                onSelect={setSelected}
                search={search}
                autoRefresh={autoRefresh}
                onAutoRefresh={setAutoRefresh}
                onRefresh={refreshAll}
              />
            </section>

            <section id="launches" className="scroll-mt-4">
              <NewLaunches launches={visibleLaunches} error={launchesError} summary={launchSummary} />
            </section>
          </div>

          <div className="space-y-5">
            <MarketOverview stats={stats} />
            <ScanningSources stats={stats} radarOk={!radarError && filter !== null} />
            <section id="alerts" className="scroll-mt-4">
              <RecentAlerts stats={stats} tokens={visibleTokens} onSelect={setSelected} showAllNames={showAllNames} />
            </section>
          </div>
        </div>
      </main>

      <MobileNav active={active} onNavigate={navigate} />

      {selectedToken && (
        <TokenDetail
          token={selectedToken}
          watched={watchlist.has(selectedToken.address)}
          onToggleWatch={toggleWatch}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  live = false,
  accent = false,
  spark,
}: {
  label: string;
  value: string;
  sub?: string;
  live?: boolean;
  accent?: boolean;
  spark?: React.ReactNode;
}) {
  return (
    <Panel className={`p-4 ${accent ? "border-purple-400/30" : ""}`}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wide text-gray-400">{label}</span>
        {live && <StatusDot on />}
      </div>
      <div
        className={`mt-1 text-2xl font-bold tabular-nums sm:text-3xl ${
          accent ? "text-purple-300" : ""
        }`}
      >
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-gray-500">{sub}</div>}
      {spark && <div className="mt-2 hidden sm:block">{spark}</div>}
    </Panel>
  );
}

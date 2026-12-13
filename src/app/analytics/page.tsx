"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/dashboard/PageShell";
import { Panel, ScoreBadge } from "@/components/dashboard/ui";
import { formatUsd, timeAgo } from "@/components/dashboard/format";
import { useShowAllNames } from "@/components/dashboard/namePreference";
import { isOffensiveName } from "@/lib/nameFilter";

type Window = { count: number; upShare: number | null; doubledShare: number | null; median: number | null };
type Summary = {
  coins: number;
  after1h: Window;
  after6h: Window;
  after24h: Window;
  medianPeak: number | null;
  hit50Share: number | null;
  rugShare: number | null;
  hit2xShare?: number | null;
  hit3xShare?: number | null;
  hit5xShare?: number | null;
  hit3xCount?: number;
  checkedCount?: number;
};
type ResultRow = {
  address: string;
  symbol: string | null;
  name: string | null;
  firstSeenAt: string;
  score: number | null;
  maxScore: number | null;
  alerted: boolean;
  marketCapAtFirst: number | null;
  change1h: number | null;
  change6h: number | null;
  change24h: number | null;
  peakPct: number | null;
  lowPct: number | null;
  rugged: boolean;
  hit2xAt?: string | null;
  hit3xAt?: string | null;
  hit5xAt?: string | null;
  minutesTo3x?: number | null;
};
type Results = {
  days: number;
  overall: Summary;
  alerted: Summary;
  bands: (Summary & { label: string })[];
  rows: ResultRow[];
};

const share = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const change = (v: number | null) =>
  v === null ? "–" : `${v > 0 ? "+" : ""}${Math.abs(v) >= 100 ? Math.round(v) : v.toFixed(1)}%`;
const tone = (v: number | null) =>
  v === null ? "text-gray-500" : v > 0 ? "text-green-400" : v < 0 ? "text-red-400" : "text-gray-300";

export default function AnalyticsPage() {
  const [data, setData] = useState<Results | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "missing-table" | "error">("loading");
  const [onlyAlerted, setOnlyAlerted] = useState(false);
  const [source, setSource] = useState<"radar" | "early">("radar");
  const [showAllNames] = useShowAllNames();

  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const response = await fetch(source === "early" ? "/api/results?source=early" : "/api/results");
        const json = await response.json();
        if (stopped) return;
        if (!response.ok) {
          setStatus(json.error === "missing-table" ? "missing-table" : "error");
          return;
        }
        setData(json);
        setStatus("ok");
      } catch {
        if (!stopped) setStatus("error");
      }
    }
    load();
    const timer = setInterval(load, 120_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [source]);

  function pickSource(next: "radar" | "early") {
    if (next === source) return;
    setStatus("loading");
    setData(null);
    setSource(next);
  }

  const rows = (data?.rows ?? []).filter((r) => !onlyAlerted || r.alerted);

  return (
    <PageShell
      page="analytics"
      title="Results Tracker"
      intro={
        <>
          Every coin the radar scores is recorded when it&apos;s first spotted, then checked 1 hour,
          6 hours and 24 hours later. This shows whether high scores really do better — and is
          how we tune the score. Last {data?.days ?? 7} days.
        </>
      }
    >

        <div className="mt-4 flex gap-2">
          {(
            [
              ["radar", "🟢 Main radar"],
              ["early", "🟡 Early alerts"],
            ] as ["radar" | "early", string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => pickSource(id)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${
                source === id
                  ? "border-purple-400/60 bg-purple-600/25 text-white"
                  : "border-purple-500/15 text-gray-400 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {source === "early" && (
          <p className="mt-2 max-w-3xl text-xs text-gray-500">
            Early alerts are coins caught in their first 30 minutes on Pump.fun. Compare them with
            the main radar: do they make more, and how many more of them rug?
          </p>
        )}

        {status === "loading" ? (
          <p className="mt-10 text-gray-500">Loading results…</p>
        ) : status === "missing-table" ? (
          <Panel className="mt-6 p-5 text-sm text-gray-300">
            The results table hasn&apos;t been created yet. Run{" "}
            <code>{source === "early" ? "supabase/early_alerts.sql" : "supabase/radar_results.sql"}</code>{" "}
            in the Supabase SQL Editor.
          </Panel>
        ) : status === "error" || !data ? (
          <p className="mt-10 text-gray-500">Results unavailable right now.</p>
        ) : data.overall.coins === 0 ? (
          <Panel className="mt-6 p-5 text-sm text-gray-300">
            {source === "early"
              ? "No early alerts yet. They're sent when a coin in its first 30 minutes shows strong early buying."
              : "Nothing tracked yet. Coins are recorded every 5 minutes; the first 1-hour results appear about an hour after that."}
          </Panel>
        ) : (
          <>
            {/* Headline numbers */}
            <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Stat
                label="Hit 3x (the goal)"
                value={share(data.overall.hit3xShare ?? null)}
                sub={`${data.overall.hit3xCount ?? 0} of ${data.overall.checkedCount ?? 0} checked`}
                good
              />
              <Stat label="Hit 2x" value={share(data.overall.hit2xShare ?? null)} />
              <Stat label="Up after 1h" value={share(data.overall.after1h.upShare)} sub={`of ${data.overall.after1h.count} checked`} />
              <Stat label="Up after 24h" value={share(data.overall.after24h.upShare)} sub={`of ${data.overall.after24h.count} checked`} />
              <Stat label="Coins tracked" value={String(data.overall.coins)} />
              <Stat label="Rugged" value={share(data.overall.rugShare)} bad />
            </div>

            {/* By score */}
            <Panel className="mt-5 overflow-x-auto p-4 sm:p-5">
              <h2 className="font-semibold">
                {source === "early" ? "By early score" : "By score when first spotted"}
              </h2>
              <p className="mt-1 text-xs text-gray-500">
                The goal is the &quot;Hit 3x&quot; column: if the score works, higher rows should
                hit 3x more often and rug less. Small numbers can mislead — wait for at least 20–30
                coins per row.
              </p>
              <table className="mt-3 w-full whitespace-nowrap text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-gray-500">
                  <tr className="border-b border-purple-500/10">
                    <th className="px-2 py-2 text-left font-medium">Score</th>
                    <th className="px-2 py-2 text-right font-medium">Coins</th>
                    <th className="px-2 py-2 text-right font-medium">Up 1h</th>
                    <th className="px-2 py-2 text-right font-medium">Median 1h</th>
                    <th className="px-2 py-2 text-right font-medium">Up 6h</th>
                    <th className="px-2 py-2 text-right font-medium">Median 6h</th>
                    <th className="px-2 py-2 text-right font-medium">Up 24h</th>
                    <th className="px-2 py-2 text-right font-medium">Median 24h</th>
                    <th className="px-2 py-2 text-right font-medium">Hit 2x</th>
                    <th className="px-2 py-2 text-right font-medium text-green-300">Hit 3x</th>
                    <th className="px-2 py-2 text-right font-medium">Rugged</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...data.bands,
                    ...(source === "radar" ? [{ ...data.alerted, label: "Alerted coins" }] : []),
                  ].map((b) => (
                    <tr
                      key={b.label}
                      className={`border-b border-purple-500/5 ${b.label === "Alerted coins" ? "bg-purple-500/5 font-semibold" : ""}`}
                    >
                      <td className="px-2 py-2.5">{b.label}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{b.coins}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{share(b.after1h.upShare)}</td>
                      <td className={`px-2 py-2.5 text-right tabular-nums ${tone(b.after1h.median)}`}>{change(b.after1h.median)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{share(b.after6h.upShare)}</td>
                      <td className={`px-2 py-2.5 text-right tabular-nums ${tone(b.after6h.median)}`}>{change(b.after6h.median)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{share(b.after24h.upShare)}</td>
                      <td className={`px-2 py-2.5 text-right tabular-nums ${tone(b.after24h.median)}`}>{change(b.after24h.median)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{share(b.hit2xShare ?? null)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-green-300">{share(b.hit3xShare ?? null)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-red-300">{share(b.rugShare)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            {/* Every coin */}
            <Panel className="mt-5 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">Every coin</h2>
                <label className={`flex items-center gap-2 text-xs text-gray-400 ${source === "early" ? "hidden" : ""}`}>
                  <input
                    type="checkbox"
                    checked={onlyAlerted}
                    onChange={(e) => setOnlyAlerted(e.target.checked)}
                    className="accent-purple-500"
                  />
                  Only alerted coins
                </label>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead className="text-[11px] uppercase tracking-wide text-gray-500">
                    <tr className="border-b border-purple-500/10">
                      <th className="px-2 py-2 text-left font-medium">Coin</th>
                      <th className="px-2 py-2 text-left font-medium">Spotted</th>
                      <th className="px-2 py-2 text-left font-medium">Score</th>
                      <th className="px-2 py-2 text-right font-medium">MC then</th>
                      <th className="px-2 py-2 text-right font-medium">1h</th>
                      <th className="px-2 py-2 text-right font-medium">6h</th>
                      <th className="px-2 py-2 text-right font-medium">24h</th>
                      <th className="px-2 py-2 text-right font-medium">Best</th>
                      <th className="px-2 py-2 text-right font-medium">Worst</th>
                      <th className="px-2 py-2 text-left font-medium">Multiple</th>
                      <th className="px-2 py-2 text-left font-medium"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.address} className="border-b border-purple-500/5">
                        <td className="px-2 py-2.5">
                          <a
                            href={`https://dexscreener.com/solana/${r.address}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold hover:text-purple-300"
                          >
                            {!showAllNames && isOffensiveName(r.symbol, r.name)
                              ? "[name hidden]"
                              : r.symbol || r.address.slice(0, 6)}
                          </a>
                          {r.alerted && (
                            <span className="ml-2 rounded bg-purple-600/30 px-1.5 py-0.5 text-[10px] text-purple-200">
                              alerted
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-gray-400">{timeAgo(r.firstSeenAt)}</td>
                        <td className="px-2 py-2.5">
                          {r.score !== null && <ScoreBadge score={r.score} />}
                          {r.maxScore !== null && r.score !== null && r.maxScore > r.score && (
                            <span className="ml-1 text-xs text-gray-500">→{r.maxScore}</span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{formatUsd(r.marketCapAtFirst)}</td>
                        <td className={`px-2 py-2.5 text-right tabular-nums ${tone(r.change1h)}`}>{change(r.change1h)}</td>
                        <td className={`px-2 py-2.5 text-right tabular-nums ${tone(r.change6h)}`}>{change(r.change6h)}</td>
                        <td className={`px-2 py-2.5 text-right tabular-nums ${tone(r.change24h)}`}>{change(r.change24h)}</td>
                        <td className={`px-2 py-2.5 text-right tabular-nums ${tone(r.peakPct)}`}>{change(r.peakPct)}</td>
                        <td className={`px-2 py-2.5 text-right tabular-nums ${tone(r.lowPct)}`}>{change(r.lowPct)}</td>
                        <td className="px-2 py-2.5">
                          {r.hit5xAt ? (
                            <span className="rounded bg-green-500/20 px-2 py-0.5 text-xs font-bold text-green-300">5x</span>
                          ) : r.hit3xAt ? (
                            <span className="rounded bg-green-500/20 px-2 py-0.5 text-xs font-bold text-green-300">
                              3x{r.minutesTo3x != null ? ` in ${r.minutesTo3x < 60 ? `${r.minutesTo3x}m` : `${Math.round(r.minutesTo3x / 60)}h`}` : ""}
                            </span>
                          ) : r.hit2xAt ? (
                            <span className="rounded bg-green-500/10 px-2 py-0.5 text-xs text-green-300/80">2x</span>
                          ) : null}
                        </td>
                        <td className="px-2 py-2.5">
                          {r.rugged ? (
                            <span className="rounded border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-xs text-red-300">
                              Rugged
                            </span>
                          ) : r.change1h === null ? (
                            <span className="text-xs text-gray-500">waiting for 1h</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <p className="mt-4 text-xs text-gray-600">
              Prices from GeckoTerminal candles. &quot;Best&quot; and &quot;Worst&quot; are the highest
              and lowest points after being spotted. Past results don&apos;t predict future ones. Not
              financial advice.
            </p>
          </>
        )}
    </PageShell>
  );
}

function Stat({
  label,
  value,
  sub,
  bad = false,
  good = false,
}: {
  label: string;
  value: string;
  sub?: string;
  bad?: boolean;
  good?: boolean;
}) {
  return (
    <Panel className={`p-4 ${good ? "border-green-500/30" : ""}`}>
      <div className="text-[11px] uppercase tracking-wide text-gray-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${bad ? "text-red-300" : good ? "text-green-300" : ""}`}>
        {value}
      </div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </Panel>
  );
}

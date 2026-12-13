"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/dashboard/PageShell";
import { Panel, TokenAvatar } from "@/components/dashboard/ui";
import { formatUsd } from "@/components/dashboard/format";
import { useShowAllNames } from "@/components/dashboard/namePreference";

type Winner = {
  address: string;
  symbol: string | null;
  name: string | null;
  kind: "early" | "main";
  alertedAt: string;
  score: number | null;
  ageAtAlert: number | null;
  marketCapAtAlert: number | null;
  bestMultiple: number | null;
  minutesToPeak: number | null;
  nowMultiple: number | null;
  rugged: boolean;
  imageUrl: string | null;
  dexUrl: string;
  offensiveName: boolean;
};

type Stats = {
  alerts: number;
  measured: number;
  hit2x: number | null;
  hit3x: number | null;
  hit5x: number | null;
  hit10x: number | null;
  medianBest: number | null;
  rugged: number | null;
  since: string | null;
};

type Sort = "newest" | "biggest";

const share = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const duration = (m: number | null) =>
  m === null ? null : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`;

export default function WinnersPage() {
  const [data, setData] = useState<{ stats: Stats; winners: Winner[] } | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [sort, setSort] = useState<Sort>("newest");
  const [showAllNames] = useShowAllNames();

  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const response = await fetch("/api/winners");
        const json = await response.json();
        if (stopped) return;
        if (!response.ok) throw new Error(json.error);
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
  }, []);

  const winners = [...(data?.winners ?? [])].sort((a, b) =>
    sort === "biggest"
      ? (b.bestMultiple ?? 0) - (a.bestMultiple ?? 0)
      : Date.parse(b.alertedAt) - Date.parse(a.alertedAt)
  );
  const s = data?.stats;

  return (
    <PageShell
      page="winners"
      title="🏆 Results"
      intro="Every coin from a 🟡 early alert that went 3x or more after the alert — and, so the picture is honest, how all early alerts did overall, winners and losers."
    >
      {status === "loading" ? (
        <p className="mt-10 text-gray-500">Loading…</p>
      ) : status === "error" || !data || !s ? (
        <p className="mt-10 text-gray-500">Results unavailable right now.</p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Early alerts sent" value={String(s.alerts)} sub={`${s.measured} at least 1h old`} />
            <Stat label="Went 2x+" value={share(s.hit2x)} />
            <Stat label="Went 3x+" value={share(s.hit3x)} good />
            <Stat label="Went 5x+" value={share(s.hit5x)} good />
            <Stat label="Went 10x+" value={share(s.hit10x)} good />
            <Stat label="Rugged" value={share(s.rugged)} bad />
          </div>
          <p className="mt-3 text-xs text-gray-500">
            &quot;Went 3x+&quot; means the price reached at least 3× the price at the moment of the
            alert, at some point afterwards. Most early coins then fell sharply — the{" "}
            <b className="text-gray-300">Now</b> column shows where each one is today. Typical
            (median) best result: {s.medianBest ? `${s.medianBest.toFixed(1)}x` : "–"}.
          </p>

          <Panel className="mt-5 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">Coins that went 3x+ after the alert ({winners.length})</h2>
              <div className="flex gap-2">
                {(
                  [
                    ["newest", "Newest"],
                    ["biggest", "Biggest"],
                  ] as [Sort, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSort(id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs ${
                      sort === id
                        ? "border-purple-400/60 bg-purple-600/25 text-white"
                        : "border-transparent text-gray-400 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {winners.length === 0 ? (
              <p className="py-12 text-center text-sm text-gray-500">No 3x+ results yet.</p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {winners.map((w) => {
                  const hidden = !showAllNames && w.offensiveName;
                  const label = hidden ? "[name hidden]" : w.symbol || `${w.address.slice(0, 4)}…`;
                  const peakMc =
                    w.marketCapAtAlert && w.bestMultiple ? w.marketCapAtAlert * w.bestMultiple : null;
                  return (
                    <a
                      key={`${w.kind}-${w.address}`}
                      href={w.dexUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-xl border border-green-500/20 bg-green-500/[0.03] p-4 transition hover:border-green-400/40"
                    >
                      <div className="flex items-center gap-3">
                        <TokenAvatar src={hidden ? null : w.imageUrl} symbol={label} size={40} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-semibold">{label}</span>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                                w.kind === "early"
                                  ? "bg-yellow-500/15 text-yellow-300"
                                  : "bg-purple-600/30 text-purple-200"
                              }`}
                            >
                              {w.kind === "early" ? "🟡 Early" : "🟢 Radar"}
                            </span>
                          </div>
                          <div className="text-xs text-gray-500">
                            {new Date(w.alertedAt).toLocaleString("en-GB", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {w.ageAtAlert !== null ? ` · ${w.ageAtAlert} min old at alert` : ""}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-2xl font-black text-green-300 tabular-nums">
                            {w.bestMultiple ? `${w.bestMultiple.toFixed(1)}x` : "–"}
                          </div>
                          {duration(w.minutesToPeak) && (
                            <div className="text-[11px] text-gray-500">in {duration(w.minutesToPeak)}</div>
                          )}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs">
                        <span className="text-gray-400">
                          MC {formatUsd(w.marketCapAtAlert)} → {peakMc ? formatUsd(peakMc) : "–"}
                        </span>
                        <span
                          className={
                            w.rugged || (w.nowMultiple ?? 1) < 1
                              ? "text-red-300"
                              : "text-gray-300"
                          }
                        >
                          Now: {w.nowMultiple !== null ? `${w.nowMultiple}x` : "–"}
                          {w.rugged ? " · rugged" : ""}
                        </span>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}
          </Panel>

          <p className="mt-4 text-xs text-gray-600">
            Multiples are measured from the price when the alert was sent to the highest price
            afterwards (DEX Screener and GeckoTerminal data, checked every few minutes, so short
            spikes may be missed or slightly off). Nobody sells at the exact top; real results
            depend on when you buy and sell. Past results don&apos;t predict future ones. Most meme
            coins lose most or all of their value. Not financial advice.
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
  good = false,
  bad = false,
}: {
  label: string;
  value: string;
  sub?: string;
  good?: boolean;
  bad?: boolean;
}) {
  return (
    <Panel className={`p-4 ${good ? "border-green-500/30" : ""}`}>
      <div className="text-[11px] uppercase tracking-wide text-gray-400">{label}</div>
      <div
        className={`mt-1 text-2xl font-bold tabular-nums ${good ? "text-green-300" : bad ? "text-red-300" : ""}`}
      >
        {value}
      </div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </Panel>
  );
}

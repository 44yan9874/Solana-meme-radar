"use client";

import { useEffect, useState } from "react";
import LiquidityChart from "@/components/LiquidityChart";
import { PageShell } from "@/components/dashboard/PageShell";
import { Panel, Sparkline, TokenAvatar } from "@/components/dashboard/ui";
import { formatUsd, timeAgo } from "@/components/dashboard/format";
import { useShowAllNames } from "@/components/dashboard/namePreference";

type Coin = {
  address: string;
  name: string | null;
  symbol: string | null;
  imageUrl: string | null;
  marketCap: number | null;
  liquidityNow: number;
  change1h: number | null;
  change6h: number | null;
  trend: number[];
  trackedSince: string;
  updatedAt: string;
  dexUrl: string;
  offensiveName: boolean;
};

type View = "drops" | "gains" | "all";

const pct = (v: number | null) => (v === null ? "–" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
const tone = (v: number | null) =>
  v === null ? "text-gray-500" : v <= -30 ? "text-red-400 font-semibold" : v < 0 ? "text-red-300" : v > 0 ? "text-green-400" : "text-gray-300";

export default function LiquidityPage() {
  const [coins, setCoins] = useState<Coin[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [view, setView] = useState<View>("drops");
  const [open, setOpen] = useState<string | null>(null);
  const [showAllNames] = useShowAllNames();

  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const response = await fetch("/api/liquidity-tracker");
        const json = await response.json();
        if (stopped) return;
        if (!response.ok) throw new Error(json.error);
        setCoins(json.coins ?? []);
        setStatus("ok");
      } catch {
        if (!stopped) setStatus("error");
      }
    }
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  const visible = coins.filter((c) => showAllNames || !c.offensiveName);
  const sorted = [...visible]
    .filter((c) => (view === "drops" ? (c.change1h ?? 0) < 0 : view === "gains" ? (c.change1h ?? 0) > 0 : true))
    .sort((a, b) =>
      view === "gains"
        ? (b.change1h ?? -Infinity) - (a.change1h ?? -Infinity)
        : view === "drops"
          ? (a.change1h ?? Infinity) - (b.change1h ?? Infinity)
          : b.liquidityNow - a.liquidityNow
    );
  const pulled = visible.filter((c) => (c.change1h ?? 0) <= -30).length;

  return (
    <PageShell
      page="liquidity"
      title="Liquidity Tracker"
      intro="Every coin the radar is watching, with the money in its trading pool now compared with 1 and 6 hours ago. A sudden big drop usually means the creator is pulling the money out (a rug). Updated every 5 minutes."
    >
      {status === "loading" ? (
        <p className="mt-10 text-gray-500">Loading…</p>
      ) : status === "error" ? (
        <p className="mt-10 text-gray-500">Liquidity data unavailable right now.</p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Coins watched" value={String(visible.length)} />
            <Stat label="Pool down 30%+ in 1h" value={String(pulled)} bad={pulled > 0} />
            <Stat label="Pool growing (1h)" value={String(visible.filter((c) => (c.change1h ?? 0) > 0).length)} />
            <Stat label="Total in pools" value={formatUsd(visible.reduce((s, c) => s + c.liquidityNow, 0))} />
          </div>

          <Panel className="mt-5 p-4 sm:p-5">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["drops", "Biggest drops"],
                  ["gains", "Biggest gains"],
                  ["all", "All (largest pools)"],
                ] as [View, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs ${
                    view === id
                      ? "border-purple-400/60 bg-purple-600/25 text-white"
                      : "border-transparent text-gray-400 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {sorted.length === 0 ? (
              <p className="py-12 text-center text-sm text-gray-500">No coins in this view right now.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead className="text-[11px] uppercase tracking-wide text-gray-500">
                    <tr className="border-b border-purple-500/10">
                      <th className="px-2 py-2 text-left font-medium">Coin</th>
                      <th className="px-2 py-2 text-right font-medium">Pool now</th>
                      <th className="px-2 py-2 text-right font-medium">1h</th>
                      <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">6h</th>
                      <th className="hidden px-2 py-2 text-left font-medium md:table-cell">Trend</th>
                      <th className="hidden px-2 py-2 text-right font-medium md:table-cell">Market cap</th>
                      <th className="hidden px-2 py-2 text-left font-medium lg:table-cell">Watched since</th>
                      <th className="px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((c) => (
                      <FragmentRow
                        key={c.address}
                        coin={c}
                        open={open === c.address}
                        onToggle={() => setOpen(open === c.address ? null : c.address)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </PageShell>
  );
}

function FragmentRow({ coin: c, open, onToggle }: { coin: Coin; open: boolean; onToggle: () => void }) {
  const label = c.symbol || `${c.address.slice(0, 4)}…`;
  return (
    <>
      <tr onClick={onToggle} className="cursor-pointer border-b border-purple-500/5 hover:bg-purple-500/5">
        <td className="px-2 py-2.5">
          <div className="flex items-center gap-3">
            <TokenAvatar src={c.imageUrl} symbol={label} size={30} />
            <div>
              <div className="font-semibold">{label}</div>
              {(c.change1h ?? 0) <= -30 && (
                <div className="text-[11px] text-red-300">⚠ Possible rug</div>
              )}
            </div>
          </div>
        </td>
        <td className="px-2 py-2.5 text-right tabular-nums">{formatUsd(c.liquidityNow)}</td>
        <td className={`px-2 py-2.5 text-right tabular-nums ${tone(c.change1h)}`}>{pct(c.change1h)}</td>
        <td className={`hidden px-2 py-2.5 text-right tabular-nums sm:table-cell ${tone(c.change6h)}`}>{pct(c.change6h)}</td>
        <td className="hidden w-32 px-2 py-2.5 md:table-cell">
          <Sparkline
            values={c.trend}
            color={(c.change1h ?? 0) < 0 ? "#f87171" : "#22c55e"}
          />
        </td>
        <td className="hidden px-2 py-2.5 text-right tabular-nums md:table-cell">{formatUsd(c.marketCap)}</td>
        <td className="hidden px-2 py-2.5 text-gray-400 lg:table-cell">{timeAgo(c.trackedSince)}</td>
        <td className="px-2 py-2.5 text-right">
          <a
            href={c.dexUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-gray-500 hover:text-white"
          >
            ↗
          </a>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={8} className="px-2 pb-4">
            <LiquidityChart address={c.address} compact />
          </td>
        </tr>
      )}
    </>
  );
}

function Stat({ label, value, bad = false }: { label: string; value: string; bad?: boolean }) {
  return (
    <Panel className="p-4">
      <div className="text-[11px] uppercase tracking-wide text-gray-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${bad ? "text-red-300" : ""}`}>{value}</div>
    </Panel>
  );
}

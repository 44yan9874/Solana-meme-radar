"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/dashboard/PageShell";
import { Panel, TokenAvatar } from "@/components/dashboard/ui";
import { formatCount, formatUsd, timeAgo } from "@/components/dashboard/format";
import { useShowAllNames } from "@/components/dashboard/namePreference";

type Coin = {
  address: string;
  name: string | null;
  symbol: string | null;
  imageUrl: string | null;
  marketCap: number | null;
  dexUrl: string;
  twitterUsername: string | null;
  telegramUrl: string | null;
  followers: number | null;
  followersGrowth: number | null;
  mentions24h: number | null;
  engagement: number | null;
  accountAgeDays: number | null;
  recycled: boolean;
  telegramMembers: number | null;
  membersGrowth: number | null;
  lastChecked: string;
  offensiveName: boolean;
};

type View = "all" | "x" | "telegram" | "warnings";

const growth = (v: number | null) =>
  v === null || v === 0 ? null : (
    <span className={v > 0 ? "text-green-400" : "text-red-400"}>
      {v > 0 ? "+" : ""}
      {formatCount(v)}
    </span>
  );

export default function SocialPage() {
  const [coins, setCoins] = useState<Coin[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [view, setView] = useState<View>("all");
  const [showAllNames] = useShowAllNames();

  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const response = await fetch("/api/social");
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
    const timer = setInterval(load, 120_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  const visible = coins.filter((c) => showAllNames || !c.offensiveName);
  const shown = visible.filter((c) =>
    view === "x"
      ? !!c.twitterUsername
      : view === "telegram"
        ? !!c.telegramUrl
        : view === "warnings"
          ? c.recycled
          : true
  );

  return (
    <PageShell
      page="social"
      title="Social Intelligence"
      intro="X (Twitter) and Telegram for the coins on the radar over the last 24 hours: followers, mentions, growth between checks, and warnings for recycled accounts. X is checked at most every 30 minutes per coin (mentions only for the top coins) to keep costs low."
    >
      {status === "loading" ? (
        <p className="mt-10 text-gray-500">Loading…</p>
      ) : status === "error" ? (
        <p className="mt-10 text-gray-500">Social data unavailable right now.</p>
      ) : visible.length === 0 ? (
        <Panel className="mt-6 p-5 text-sm text-gray-300">
          No social checks in the last 24 hours yet. They start once coins with X or Telegram
          links pass the money filter.
        </Panel>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Coins checked (24h)" value={String(visible.length)} />
            <Stat label="With X account" value={String(visible.filter((c) => c.twitterUsername).length)} />
            <Stat label="With Telegram" value={String(visible.filter((c) => c.telegramUrl).length)} />
            <Stat label="Recycled X accounts" value={String(visible.filter((c) => c.recycled).length)} bad />
          </div>

          <Panel className="mt-5 p-4 sm:p-5">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["all", "All"],
                  ["x", "X / Twitter"],
                  ["telegram", "Telegram"],
                  ["warnings", "Warnings"],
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

            {shown.length === 0 ? (
              <p className="py-12 text-center text-sm text-gray-500">No coins in this view.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead className="text-[11px] uppercase tracking-wide text-gray-500">
                    <tr className="border-b border-purple-500/10">
                      <th className="px-2 py-2 text-left font-medium">Coin</th>
                      <th className="px-2 py-2 text-left font-medium">X account</th>
                      <th className="px-2 py-2 text-right font-medium">Followers</th>
                      <th className="px-2 py-2 text-right font-medium">Mentions 24h</th>
                      <th className="hidden px-2 py-2 text-right font-medium md:table-cell">Account age</th>
                      <th className="px-2 py-2 text-right font-medium">Telegram</th>
                      <th className="hidden px-2 py-2 text-right font-medium md:table-cell">Market cap</th>
                      <th className="hidden px-2 py-2 text-left font-medium lg:table-cell">Checked</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((c) => {
                      const label = c.symbol || `${c.address.slice(0, 4)}…`;
                      return (
                        <tr key={c.address} className="border-b border-purple-500/5">
                          <td className="px-2 py-2.5">
                            <a
                              href={c.dexUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-3 hover:text-purple-300"
                            >
                              <TokenAvatar src={c.imageUrl} symbol={label} size={30} />
                              <span className="font-semibold">{label}</span>
                            </a>
                          </td>
                          <td className="px-2 py-2.5">
                            {c.twitterUsername ? (
                              <a
                                href={`https://x.com/${c.twitterUsername}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-purple-300 hover:text-white"
                              >
                                @{c.twitterUsername}
                              </a>
                            ) : (
                              <span className="text-gray-600">none</span>
                            )}
                            {c.recycled && (
                              <div className="text-[11px] text-red-300">⚠ Old account — may be recycled</div>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            {c.followers !== null ? formatCount(c.followers) : "–"}{" "}
                            <span className="text-xs">{growth(c.followersGrowth)}</span>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            {c.mentions24h === null ? (
                              <span className="text-gray-600">top coins only</span>
                            ) : c.mentions24h >= 20 ? (
                              "20+"
                            ) : (
                              c.mentions24h
                            )}
                          </td>
                          <td className="hidden px-2 py-2.5 text-right tabular-nums md:table-cell">
                            {c.accountAgeDays === null ? "–" : `${c.accountAgeDays} d`}
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            {c.telegramUrl ? (
                              <a
                                href={c.telegramUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:text-purple-300"
                              >
                                {c.telegramMembers !== null ? formatCount(c.telegramMembers) : "link"}
                              </a>
                            ) : (
                              <span className="text-gray-600">none</span>
                            )}{" "}
                            <span className="text-xs">{growth(c.membersGrowth)}</span>
                          </td>
                          <td className="hidden px-2 py-2.5 text-right tabular-nums md:table-cell">
                            {formatUsd(c.marketCap)}
                          </td>
                          <td className="hidden px-2 py-2.5 text-gray-400 lg:table-cell">
                            {timeAgo(c.lastChecked)}
                          </td>
                        </tr>
                      );
                    })}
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

function Stat({ label, value, bad = false }: { label: string; value: string; bad?: boolean }) {
  return (
    <Panel className="p-4">
      <div className="text-[11px] uppercase tracking-wide text-gray-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${bad && value !== "0" ? "text-red-300" : ""}`}>
        {value}
      </div>
    </Panel>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import LiquidityChart from "@/components/LiquidityChart";
type Token = {
  name: string;
  symbol: string;
  address: string;
  priceUsd: string;
  marketCap: number;
  liquidity: number;
  liquidityDropPercent: number | null;
  flags?: Flag[];
  scoreBreakdown?: {
    moneyFlow: number;
    momentum: number;
    safety: number;
    social: number;
    penalty: number;
  };
  volume24h: number;
  change24h: number;
  volume1h?: number;
  change1h?: number | null;
  ageMinutes: number;
  dexUrl: string;
  twitter: string | null;
telegram: string | null;
telegramMembers: number | null;
website: string | null;
socialScore: number;
socialBreakdown: {
  twitter: number;
  telegram: number;
  website: number;
};
  score: number;
};

type Flag = { text: string; level: "red" | "yellow" };

type FilterSummary = {
  checked: number;
  passed: number;
  dropped: Record<string, number>;
};

type Launch = {
  mint: string;
  age: string;
  ageSeconds: number;
  status: string;
  dexStatus: "NEW" | "GRADUATED";
  tokenUrl: string;
  name?: string;
  symbol?: string;
  marketCap?: number;
  liquidity?: number;
  dexUrl?: string;
  socialScore?: number;
};

export default function Home() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [loading, setLoading] = useState(true);
  const isFetchingRef = useRef(false);
  const [selectedChart, setSelectedChart] = useState<string | null>(null);
  const [launches, setLaunches] = useState<Launch[]>([]);
  const [launchesError, setLaunchesError] = useState(false);
  const [filter, setFilter] = useState<FilterSummary | null>(null);

  useEffect(() => {
  loadTokens();
  loadLaunches();

  const interval = setInterval(() => {
    loadTokens();
    loadLaunches();
  }, 60_000);

  return () => clearInterval(interval);
}, []);

  async function loadLaunches() {
    try {
      const response = await fetch("/api/launches");
      const data = await response.json();
      setLaunches(data.launches || []);
      setLaunchesError(!response.ok);
    } catch (error) {
      console.error("Failed to load launches:", error);
      setLaunchesError(true);
    }
  }

  async function loadTokens() {
  if (isFetchingRef.current) return;

  isFetchingRef.current = true;

  try {
    setLoading(true);

      const response = await fetch("/api/tokens");
      const data = await response.json();

      setTokens(data.tokens || []);
      setFilter(data.filter || null);
    } catch (error) {
      console.error("Failed to load tokens:", error);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-black text-white p-6">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-4xl font-bold">🚨 Solana Meme Radar</h1>
          <p className="text-gray-400 mt-2">
            Finding low-cap Solana meme coins before they trend.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
          <StatCard title="Coins Found" value={tokens.length.toString()} />
          <StatCard
            title="High Score"
            value={
              tokens.length
                ? Math.max(...tokens.map((token) => token.score)).toString()
                : "0"
            }
          />
          <StatCard title="Network" value="Solana" />
          <StatCard title="Radar" value="ONLINE" />
        </div>

        <div className="flex justify-between items-center mb-5">
          <h2 className="text-2xl font-semibold">Live Radar</h2>

          <button
            onClick={() => {
              loadTokens();
              loadLaunches();
            }}
            className="bg-green-500 hover:bg-green-400 text-black font-semibold px-5 py-2 rounded-lg"
          >
            {loading ? "Scanning..." : "Refresh Radar"}
          </button>
        </div>

        {filter && (
          <p className="text-gray-400 text-sm mb-4">
            Money filter: {filter.passed} of {filter.checked} coins passed
            {Object.entries(filter.dropped).some(([, n]) => n > 0) && (
              <>
                {" "}· dropped:{" "}
                {Object.entries(filter.dropped)
                  .filter(([, n]) => n > 0)
                  .map(([reason, n]) => `${reason} ${n}`)
                  .join(", ")}
              </>
            )}
          </p>
        )}

        {loading && tokens.length === 0 ? (
          <div className="text-gray-400">Scanning Solana...</div>
        ) : tokens.length === 0 ? (
          <div className="border border-gray-800 rounded-xl p-10 text-center">
            No coins are passing the money filter right now.
          </div>
        ) : (
          <div className="overflow-x-auto border border-gray-800 rounded-xl">
            <table className="w-full text-sm">
              <thead className="bg-gray-900 text-gray-400">
                <tr>
                  <th className="p-4 text-left">Coin</th>
                  <th className="p-4 text-left">Price</th>
                  <th className="p-4 text-left">Market Cap</th>
                  <th className="p-4 text-left">Liquidity</th>
                  <th className="p-4 text-left">Liquidity Risk</th>
                  <th className="p-4 text-left">1H Volume</th>
                  <th className="p-4 text-left">1H Change</th>
                  <th className="p-4 text-left">Age</th>
                  <th className="p-4 text-left">Socials</th>
                  <th className="p-4 text-left">Combined Score</th>
                  <th className="p-4 text-left">DEX</th>
                </tr>
              </thead>

              <tbody>
                {tokens.map((token, index) => (
  <tr
    key={`${token.address}-${index}`}
                    className="border-t border-gray-800 hover:bg-gray-950"
                  >
                    <td className="p-4">
                      <div className="font-semibold">{token.name}</div>
                      <div className="text-gray-500">${token.symbol}</div>
                    </td>

                    <td className="p-4">
                      ${Number(token.priceUsd || 0).toFixed(8)}
                    </td>

                    <td className="p-4">${formatNumber(token.marketCap)}</td>
                    <td className="p-4">${formatNumber(token.liquidity)}</td>
                    <td className="p-4">
  {token.liquidityDropPercent === null ? (
    <span className="text-gray-400">Insufficient history</span>
  ) : (
    <div className="flex flex-col gap-1">
      <span
        className={
          token.liquidityDropPercent >= 30
            ? "text-red-400 font-semibold"
            : token.liquidityDropPercent >= 15
            ? "text-yellow-400 font-semibold"
            : "text-green-400"
        }
      >
        {token.liquidityDropPercent.toFixed(2)}% drop
      </span>
      <span className="text-xs text-gray-400">
        {token.liquidityDropPercent >= 30
          ? "High risk"
          : token.liquidityDropPercent >= 15
          ? "Warning"
          : "No significant drop"}
      </span>
    </div>
  )}
</td>
                    <td className="p-4">${formatNumber(token.volume1h ?? 0)}</td>

                    <td
                      className={`p-4 ${
                        (token.change1h ?? 0) >= 0
                          ? "text-green-400"
                          : "text-red-400"
                      }`}
                    >
                      {token.change1h ?? "–"}%
                    </td>
                    <td className="p-4">
  {formatAge(token.ageMinutes)}
</td>
<td className="p-4">
  <div className="flex gap-2 items-center">
    {token.twitter && (
      <a
        href={token.twitter}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-400 hover:underline"
      >
        X
      </a>
    )}

    {token.telegram && (
      <a
        href={token.telegram}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-400 hover:underline"
      >
        
TG {token.telegramMembers != null
  ? `(${token.telegramMembers.toLocaleString()} members)`
  : ""}

      </a>
    )}

    {token.website && (
      <a
        href={token.website}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-400 hover:underline"
      >
        Web
      </a>
    )}

    <span className="text-gray-400">
      {token.socialScore}/100
    </span>
  </div>
</td>

                    <td className="p-4">
                      <span
                        className={`px-3 py-1 rounded-full font-bold ${
                          token.score >= 75
                            ? "bg-green-500 text-black"
                            : token.score >= 50
                            ? "bg-yellow-500 text-black"
                            : "bg-red-500 text-black"
                        }`}
                      >
                        {token.score}/100
                      </span>
                      {token.scoreBreakdown && (
                        <div
                          className="text-xs text-gray-500 mt-2"
                          title="Money flow / Momentum / Safety / Social"
                        >
                          Money {token.scoreBreakdown.moneyFlow}/35 · Momentum{" "}
                          {token.scoreBreakdown.momentum}/20 · Safety{" "}
                          {token.scoreBreakdown.safety}/25 · Social{" "}
                          {token.scoreBreakdown.social}/20
                          {token.scoreBreakdown.penalty > 0 &&
                            ` · -${token.scoreBreakdown.penalty}`}
                        </div>
                      )}
                      {token.flags && token.flags.length > 0 && (
                        <div className="flex flex-col gap-1 mt-2">
                          {token.flags.map((flag) => (
                            <span
                              key={flag.text}
                              className={`text-xs ${
                                flag.level === "red"
                                  ? "text-red-400"
                                  : "text-yellow-400"
                              }`}
                            >
                              ⚠ {flag.text}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="p-4">
  <div className="flex flex-col gap-2">
    <a
      href={token.dexUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="text-blue-400 hover:underline"
    >
      View DEX
    </a>
    <button
      type="button"
      onClick={() =>
        setSelectedChart(
          selectedChart === token.address ? null : token.address
        )
      }
      className="text-left text-purple-400 hover:text-purple-300"
    >
      {selectedChart === token.address ? "Hide Chart" : "View Chart"}
    </button>
  </div>
</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <section className="mt-12">
          <h2 className="text-2xl font-semibold mb-1">New Launches</h2>
          <p className="text-gray-400 text-sm mb-5">
            Brand-new Pump.fun coins, caught the moment they are created.
            &quot;New&quot; means still on Pump.fun&apos;s bonding curve;
            &quot;Graduated&quot; means it has moved to a proper trading pool.
          </p>

          {launchesError && launches.length === 0 ? (
            <div className="border border-gray-800 rounded-xl p-6 text-gray-400">
              Launch list unavailable (check the Supabase &quot;launches&quot; table).
            </div>
          ) : launches.length === 0 ? (
            <div className="border border-gray-800 rounded-xl p-6 text-gray-400">
              No new launches spotted yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-gray-800 rounded-xl">
              <table className="w-full text-sm">
                <thead className="bg-gray-900 text-gray-400">
                  <tr>
                    <th className="p-4 text-left">Coin</th>
                    <th className="p-4 text-left">Age</th>
                    <th className="p-4 text-left">Status</th>
                    <th className="p-4 text-left">Market Cap</th>
                    <th className="p-4 text-left">Liquidity</th>
                    <th className="p-4 text-left">Socials</th>
                    <th className="p-4 text-left">Links</th>
                  </tr>
                </thead>
                <tbody>
                  {[...launches]
                    // Graduated coins first, then newest first.
                    .sort((a, b) =>
                      a.dexStatus !== b.dexStatus
                        ? a.dexStatus === "GRADUATED" ? -1 : 1
                        : a.ageSeconds - b.ageSeconds
                    )
                    .map((launch) => (
                      <tr
                        key={launch.mint}
                        className="border-t border-gray-800 hover:bg-gray-950"
                      >
                        <td className="p-4">
                          <div className="font-semibold">
                            {launch.name || "New coin"}
                          </div>
                          <div className="text-gray-500 font-mono text-xs">
                            {launch.symbol
                              ? `$${launch.symbol}`
                              : `${launch.mint.slice(0, 4)}…${launch.mint.slice(-4)}`}
                          </div>
                        </td>
                        <td className="p-4">{launch.age}</td>
                        <td className="p-4">
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-bold ${
                              launch.dexStatus === "GRADUATED"
                                ? "bg-purple-500 text-white"
                                : "bg-gray-700 text-gray-200"
                            }`}
                          >
                            {launch.dexStatus === "GRADUATED" ? "Graduated" : "New"}
                          </span>
                        </td>
                        <td className="p-4">
                          {launch.marketCap
                            ? `$${formatNumber(launch.marketCap)}`
                            : "–"}
                        </td>
                        <td className="p-4">
                          {launch.liquidity
                            ? `$${formatNumber(launch.liquidity)}`
                            : "–"}
                        </td>
                        <td className="p-4 text-gray-400">
                          {launch.socialScore != null
                            ? `${launch.socialScore}/100`
                            : "–"}
                        </td>
                        <td className="p-4">
                          <div className="flex gap-3">
                            <a
                              href={launch.tokenUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-400 hover:underline"
                            >
                              Solscan
                            </a>
                            {launch.dexUrl && launch.dexUrl !== "#" && (
                              <a
                                href={launch.dexUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-400 hover:underline"
                              >
                                DEX
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
   {selectedChart && (
  <div className="mt-8">
    <LiquidityChart address={selectedChart} />
  </div>
)}
    </main>
  );
}

function StatCard({
  title,
  value,
}: {
  title: string;
  value: string;
}) {
  return (
    <div className="bg-gray-950 border border-gray-800 rounded-xl p-5">
      <div className="text-gray-500 text-sm">{title}</div>
      <div className="text-2xl font-bold mt-2">{value}</div>
    </div>
  );
}

function formatNumber(value: number) {
  if (!value) return "0";

  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`;
  }

  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  }

  return value.toFixed(0);
}
function formatAge(minutes: number) {
  if (!minutes) return "Unknown";

  if (minutes < 60) {
    return `${minutes}m`;
  }

  if (minutes < 1440) {
    return `${Math.floor(minutes / 60)}h`;
  }

  return `${Math.floor(minutes / 1440)}d`;
}
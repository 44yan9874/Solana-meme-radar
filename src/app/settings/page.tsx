"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { PageShell } from "@/components/dashboard/PageShell";
import { Panel } from "@/components/dashboard/ui";
import { formatUsd, shortAddress } from "@/components/dashboard/format";
import { useShowAllNames } from "@/components/dashboard/namePreference";
import { useWatchlist } from "@/components/dashboard/watchlist";
import { MONEY_FILTER } from "@/lib/moneyFilter";

// These live in the background job and server code; shown here so it's
// clear how the radar decides. Change them by editing the code.
const ALERT_SCORE = 65;
const DAILY_X_BUDGET_USD = 1;

export default function SettingsPage() {
  const [showAllNames, setShowAllNames] = useShowAllNames();
  const { watchlist, toggle, clear } = useWatchlist();
  const f = MONEY_FILTER;

  return (
    <PageShell page="settings" title="Settings" intro="Display choices are saved in this browser only.">
      {/* Pages (mainly for phones, where the sidebar is hidden) */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:hidden">
        {[
          ["/winners", "🏆 Results (3x+)"],
          ["/charts", "📈 Charts"],
          ["/social", "💬 Social Intelligence"],
          ["/liquidity", "💧 Liquidity Tracker"],
          ["/analytics", "📊 Analytics"],
        ].map(([href, label]) => (
          <Link key={href} href={href}>
            <Panel className="p-4 text-sm font-semibold hover:border-purple-400/40">{label}</Panel>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-2">
        <Panel className="p-5">
          <h2 className="font-semibold">Display</h2>
          <label className="mt-4 flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={showAllNames}
              onChange={(e) => setShowAllNames(e.target.checked)}
              className="mt-1 accent-purple-500"
            />
            <span>
              <span className="block text-sm">Show all coin names</span>
              <span className="block text-xs text-gray-500">
                Off: coins with slurs or hateful words in their names are hidden (and shown as
                &quot;[name hidden]&quot; in alerts and results).
              </span>
            </span>
          </label>
        </Panel>

        <Panel className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Watchlist ({watchlist.size})</h2>
            {watchlist.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Remove all coins from your watchlist?")) clear();
                }}
                className="text-xs text-red-300 hover:text-red-200"
              >
                Clear all
              </button>
            )}
          </div>
          {watchlist.size === 0 ? (
            <p className="mt-3 text-sm text-gray-500">
              Empty. Tap ☆ next to a coin on the dashboard to add it.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {[...watchlist].map((address) => (
                <li key={address} className="flex items-center justify-between text-sm">
                  <a
                    href={`https://dexscreener.com/solana/${address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-gray-300 hover:text-white"
                  >
                    {shortAddress(address)} ↗
                  </a>
                  <button
                    type="button"
                    onClick={() => toggle(address)}
                    className="text-xs text-gray-500 hover:text-red-300"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="p-5 xl:col-span-2">
          <h2 className="font-semibold">How the radar decides (current rules)</h2>
          <p className="mt-1 text-xs text-gray-500">
            These are set in the code. Ask for a change and it can be adjusted — the Analytics page
            shows which limits are working.
          </p>
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            <Rules title="Money filter (a coin must pass all)">
              <Rule label="Pool (liquidity) at least" value={formatUsd(f.minLiquidityUsd)} />
              <Rule label="Traded in the last hour at least" value={formatUsd(f.minVolume1hUsd)} />
              <Rule label="Buyers vs sellers" value="more buys than sells" />
              <Rule label="Price drop in 1h at most" value={`${Math.abs(f.maxPriceDrop1hPercent)}%`} />
              <Rule label="Pool drop in 1h at most" value={`${f.maxLiquidityDropPercent}%`} />
              <Rule label="Top 10 wallets hold at most" value={`${f.maxTop10HolderPercent}%`} />
              <Rule label="Coin age" value="under 24 hours" />
            </Rules>
            <Rules title="Score (0–100)">
              <Rule label="Money flow" value="35" />
              <Rule label="Momentum" value="20" />
              <Rule label="Safety" value="25" />
              <Rule label="Social" value="20" />
              <Rule label="No socials at all" value="capped at 45" />
              <Rule label="Old X account" value="−15" />
              <Rule label="Room to grow (market cap)" value="+5 under $75K … −25 over $1M" />
              <Rule label="Pool dropping" value="−5 to −30" />
              <Rule label="Insiders bought 40%+ at launch" value="−20" />
              <Rule label="Creator bought 20%+ at launch" value="−15" />
              <Rule label="Bot-like trading (8+ trades/wallet)" value="−10" />
              <Rule label="Shown on the radar" value="60 and above" />
            </Rules>
            <Rules title="Alerts & costs">
              <Rule label="🟢 Telegram alert at score" value={`${ALERT_SCORE}+`} />
              <Rule label="🟢 Only if market cap under" value="$50K" />
              <Rule label="🟢 Only if younger than" value="20 min" />
              <Rule label="Alerts per coin" value="once" />
              <Rule label="Background scan" value="every 5 min" />
              <Rule label="X checks budget" value={`$${DAILY_X_BUDGET_USD} / day`} />
              <Rule label="X profile re-check" value="every 30 min" />
              <Rule label="X mentions (top 5 coins)" value="every 2 h" />
              <Rule label="🟡 Early: coin age" value="2–30 min" />
              <Rule label="🟡 Early: market cap" value="$5K–$150K" />
              <Rule label="🟡 Follow-ups" value="2x/3x/5x/10x, and −40% from high" />
              <Rule label="🟡 Early: last 5 min" value="15+ buys, 1.3× sells, $1.5K+" />
              <Rule label="🟡 Early alert at early score" value="60+" />
              <Rule label="🟡 Early: blocked if insiders hold" value="40%+ (creator 20%+)" />
            </Rules>
          </div>
        </Panel>

        <Panel className="p-5 xl:col-span-2">
          <h2 className="font-semibold">About the data</h2>
          <p className="mt-2 text-sm text-gray-400">
            New coins: PumpPortal live feed · Prices, pools and trades: DEX Screener and
            GeckoTerminal · Wallet holdings: Helius · X: SocialData · Telegram: Telegram Bot API.
          </p>
          <p className="mt-2 text-xs text-gray-600">
            SMR is a research tool, not financial advice. Most meme coins lose most or all of their
            value.
          </p>
        </Panel>
      </div>
    </PageShell>
  );
}

function Rules({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-xs uppercase tracking-wide text-purple-300">{title}</h3>
      <dl className="mt-2 space-y-1.5 text-sm">{children}</dl>
    </div>
  );
}

function Rule({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-gray-400">{label}</dt>
      <dd className="text-right font-medium tabular-nums">{value}</dd>
    </div>
  );
}

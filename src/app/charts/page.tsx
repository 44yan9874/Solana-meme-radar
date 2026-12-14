"use client";

import { useSyncExternalStore } from "react";
import { PageShell } from "@/components/dashboard/PageShell";
import { Panel } from "@/components/dashboard/ui";
import { TradingViewChart } from "@/components/dashboard/TradingViewChart";

// Quick picks. Any other coin TradingView lists can be found with the
// search box at the top left of the chart.
const PICKS: { symbol: string; label: string; hint: string }[] = [
  { symbol: "BINANCE:BTCUSDT", label: "BTC", hint: "Bitcoin" },
  { symbol: "BINANCE:ETHUSDT", label: "ETH", hint: "Ethereum" },
  { symbol: "BINANCE:SOLUSDT", label: "SOL", hint: "Solana: meme coins follow it" },
  { symbol: "CRYPTOCAP:BTC.D", label: "BTC dominance", hint: "Bitcoin's share of the crypto market" },
  {
    symbol: "CRYPTOCAP:USDT.D",
    label: "USDT dominance",
    hint: "Share of the market sitting in USDT. Rising usually means money leaving coins",
  },
  { symbol: "CRYPTOCAP:TOTAL", label: "Total market", hint: "Value of the whole crypto market" },
];

// Last chart picked, saved in this browser only.
const STORAGE_KEY = "smr-chart-symbol";
const EVENT = "smr-chart-symbol-change";

// Used if the browser blocks saving, so the buttons still work.
let unsaved: string | null = null;

function readSaved() {
  if (unsaved) return unsaved;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved && PICKS.some((p) => p.symbol === saved) ? saved : PICKS[0].symbol;
  } catch {
    return PICKS[0].symbol;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

function pick(symbol: string) {
  try {
    localStorage.setItem(STORAGE_KEY, symbol);
  } catch {
    unsaved = symbol;
  }
  window.dispatchEvent(new Event(EVENT));
}

export default function ChartsPage() {
  const symbol = useSyncExternalStore(subscribe, readSaved, () => PICKS[0].symbol);

  const current = PICKS.find((p) => p.symbol === symbol);

  return (
    <PageShell
      page="charts"
      title="Charts"
      intro="Live charts for the big coins and the market as a whole, with TradingView's indicators and drawing tools. Use the toolbar on the left to draw trend lines, Fibonacci levels and more. Drawings reset when the page reloads."
    >
      <Panel className="mt-6 p-3 sm:p-4">
        <div className="flex flex-wrap gap-2">
          {PICKS.map((p) => (
            <button
              key={p.symbol}
              type="button"
              title={p.hint}
              onClick={() => pick(p.symbol)}
              className={`rounded-lg border px-3 py-1.5 text-xs ${
                symbol === p.symbol
                  ? "border-purple-400/60 bg-purple-600/25 text-white"
                  : "border-purple-500/15 text-gray-400 hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {current && <p className="mt-2 text-xs text-gray-500">{current.hint}.</p>}

        <div className="mt-3 h-[70vh] min-h-[480px]">
          <TradingViewChart symbol={symbol} />
        </div>
      </Panel>
    </PageShell>
  );
}

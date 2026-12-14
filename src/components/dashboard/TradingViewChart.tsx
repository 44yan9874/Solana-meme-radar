"use client";

import { useEffect, useRef } from "react";

// TradingView's free Advanced Chart widget: live crypto prices, indicators
// and the drawing toolbar (trend lines, Fibonacci, etc.). The data comes
// from TradingView, so it only covers coins TradingView lists.
// The "by TradingView" credit must stay visible.
export function TradingViewChart({ symbol, interval = "60" }: { symbol: string; interval?: string }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = container.current;
    if (!box) return;
    box.innerHTML = '<div class="tradingview-widget-container__widget" style="height:100%;width:100%"></div>';

    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.type = "text/javascript";
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol,
      interval,
      timezone: "Europe/London",
      theme: "dark",
      style: "1", // candles
      locale: "en",
      backgroundColor: "rgba(12, 10, 24, 1)",
      gridColor: "rgba(168, 85, 247, 0.06)",
      allow_symbol_change: true, // search any coin TradingView lists
      hide_side_toolbar: false, // show the drawing tools
      withdateranges: true,
      save_image: true,
      calendar: false,
      support_host: "https://www.tradingview.com",
    });
    box.appendChild(script);

    return () => {
      box.innerHTML = "";
    };
  }, [symbol, interval]);

  return (
    <div className="flex h-full w-full flex-col">
      <div ref={container} className="tradingview-widget-container min-h-0 flex-1" />
      <p className="pt-2 text-right text-[11px] text-gray-500">
        <a
          href="https://www.tradingview.com/"
          rel="noopener nofollow"
          target="_blank"
          className="text-purple-300 hover:underline"
        >
          Chart by TradingView
        </a>
      </p>
    </div>
  );
}

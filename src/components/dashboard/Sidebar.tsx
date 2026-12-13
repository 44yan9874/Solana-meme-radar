"use client";

export type NavTarget = "dashboard" | "radar" | "launches" | "watchlist" | "alerts";

const ITEMS: { id: NavTarget; label: string; icon: string }[] = [
  { id: "dashboard", label: "Dashboard", icon: "⌂" },
  { id: "radar", label: "Live Radar", icon: "◎" },
  { id: "launches", label: "New Launches", icon: "🚀" },
  { id: "watchlist", label: "Watchlist", icon: "☆" },
  { id: "alerts", label: "Alerts", icon: "🔔" },
];

// Shown but not built yet, so nobody mistakes them for working features.
const SOON = ["Social Intelligence", "Liquidity Tracker", "Analytics", "Settings"];

export function Logo() {
  return (
    <div className="select-none">
      <div className="bg-gradient-to-r from-fuchsia-400 via-purple-400 to-violet-500 bg-clip-text text-4xl font-black italic tracking-tight text-transparent drop-shadow-[0_0_18px_rgba(168,85,247,0.55)]">
        SMR
      </div>
      <div className="text-[10px] font-semibold tracking-[0.2em] text-purple-300/80">
        SOLANA MEME RADAR
      </div>
    </div>
  );
}

export function Sidebar({
  active,
  onNavigate,
}: {
  active: NavTarget;
  onNavigate: (target: NavTarget) => void;
}) {
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-purple-500/10 px-4 py-6 lg:flex">
      <div className="mb-8 px-2">
        <Logo />
      </div>

      <nav className="flex flex-col gap-1">
        {ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
              active === item.id
                ? "bg-gradient-to-r from-purple-600 to-violet-600 font-semibold text-white shadow-[0_0_24px_-6px_rgba(168,85,247,0.8)]"
                : "text-gray-300 hover:bg-purple-500/10 hover:text-white"
            }`}
          >
            <span className="w-5 text-center">{item.icon}</span>
            {item.label}
          </button>
        ))}

        <div className="mt-4 border-t border-purple-500/10 pt-4">
          {SOON.map((label) => (
            <div
              key={label}
              className="flex items-center justify-between rounded-xl px-3 py-2 text-sm text-gray-600"
            >
              {label}
              <span className="rounded bg-purple-500/10 px-1.5 py-0.5 text-[10px] text-purple-300/70">
                Soon
              </span>
            </div>
          ))}
        </div>
      </nav>

      <p className="mt-auto px-2 text-[11px] leading-relaxed text-gray-600">
        Not financial advice. Meme coins are very risky.
      </p>
    </aside>
  );
}

export function MobileNav({
  active,
  onNavigate,
}: {
  active: NavTarget;
  onNavigate: (target: NavTarget) => void;
}) {
  const items = ITEMS.filter((i) => i.id !== "dashboard");
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-purple-500/20 bg-[#0a0816]/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur lg:hidden">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onNavigate(item.id)}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] ${
            active === item.id ? "text-purple-300" : "text-gray-500"
          }`}
        >
          <span className="text-lg leading-none">{item.icon}</span>
          {item.label.replace("Live ", "").replace("New ", "")}
        </button>
      ))}
    </nav>
  );
}

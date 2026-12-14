"use client";

import Link from "next/link";

export type NavTarget = "dashboard" | "radar" | "launches" | "watchlist" | "alerts";

const ITEMS: { id: NavTarget; label: string; icon: string }[] = [
  { id: "dashboard", label: "Dashboard", icon: "⌂" },
  { id: "radar", label: "Live Radar", icon: "◎" },
  { id: "launches", label: "New Launches", icon: "🚀" },
  { id: "watchlist", label: "Watchlist", icon: "☆" },
  { id: "alerts", label: "Alerts", icon: "🔔" },
];

export type PageId =
  | "dashboard"
  | "winners"
  | "analytics"
  | "liquidity"
  | "social"
  | "charts"
  | "settings";

// Separate pages.
const PAGES: { id: PageId; href: string; label: string; icon: string }[] = [
  { id: "winners", href: "/winners", label: "Results (3x+)", icon: "🏆" },
  { id: "charts", href: "/charts", label: "Charts", icon: "📈" },
  { id: "social", href: "/social", label: "Social Intelligence", icon: "💬" },
  { id: "liquidity", href: "/liquidity", label: "Liquidity Tracker", icon: "💧" },
  { id: "analytics", href: "/analytics", label: "Analytics", icon: "📊" },
  { id: "settings", href: "/settings", label: "Settings", icon: "⚙" },
];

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

// On the dashboard, onNavigate scrolls to a section; on other pages the
// items are links back to the dashboard.
export function Sidebar({
  active,
  onNavigate,
  page = "dashboard",
}: {
  active?: NavTarget;
  onNavigate?: (target: NavTarget) => void;
  page?: PageId;
}) {
  const itemClass = (on: boolean) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
      on
        ? "bg-gradient-to-r from-purple-600 to-violet-600 font-semibold text-white shadow-[0_0_24px_-6px_rgba(168,85,247,0.8)]"
        : "text-gray-300 hover:bg-purple-500/10 hover:text-white"
    }`;

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-purple-500/10 px-4 py-6 lg:flex">
      <div className="mb-8 px-2">
        <Logo />
      </div>

      <nav className="flex flex-col gap-1">
        {ITEMS.map((item) =>
          onNavigate ? (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={itemClass(page === "dashboard" && active === item.id)}
            >
              <span className="w-5 text-center">{item.icon}</span>
              {item.label}
            </button>
          ) : (
            <Link
              key={item.id}
              href={item.id === "dashboard" ? "/" : `/#${item.id === "watchlist" ? "radar" : item.id}`}
              className={itemClass(false)}
            >
              <span className="w-5 text-center">{item.icon}</span>
              {item.label}
            </Link>
          )
        )}
        <div className="my-2 border-t border-purple-500/10" />
        {PAGES.map((p) => (
          <Link key={p.href} href={p.href} className={itemClass(page === p.id)}>
            <span className="w-5 text-center">{p.icon}</span>
            {p.label}
          </Link>
        ))}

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
  page = "dashboard",
}: {
  active?: NavTarget;
  onNavigate?: (target: NavTarget) => void;
  page?: PageId;
}) {
  const items = ITEMS.filter((i) => i.id !== "dashboard" && i.id !== "launches");
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-purple-500/20 bg-[#0a0816]/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur lg:hidden">
      {items.map((item) =>
        onNavigate ? (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] ${
              page === "dashboard" && active === item.id ? "text-purple-300" : "text-gray-500"
            }`}
          >
            <span className="text-lg leading-none">{item.icon}</span>
            {item.label.replace("Live ", "")}
          </button>
        ) : (
          <Link
            key={item.id}
            href={`/#${item.id === "watchlist" ? "radar" : item.id}`}
            className="flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] text-gray-500"
          >
            <span className="text-lg leading-none">{item.icon}</span>
            {item.label.replace("Live ", "")}
          </Link>
        )
      )}
      {(
        [
          ["analytics", "/analytics", "📊", "Results"],
          ["settings", "/settings", "⚙", "More"],
        ] as [PageId, string, string, string][]
      ).map(([id, href, icon, label]) => (
        <Link
          key={id}
          href={href}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] ${
            page === id ||
            (id === "settings" &&
              (page === "social" || page === "liquidity" || page === "winners" || page === "charts"))
              ? "text-purple-300"
              : "text-gray-500"
          }`}
        >
          <span className="text-lg leading-none">{icon}</span>
          {label}
        </Link>
      ))}
    </nav>
  );
}

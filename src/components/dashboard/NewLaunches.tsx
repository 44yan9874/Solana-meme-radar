"use client";

import type { Launch } from "./types";
import { formatUsd, shortAddress } from "./format";
import { Panel, TokenAvatar } from "./ui";

export function NewLaunches({ launches, error }: { launches: Launch[]; error: boolean }) {
  const sorted = [...launches].sort((a, b) =>
    a.dexStatus !== b.dexStatus ? (a.dexStatus === "GRADUATED" ? -1 : 1) : a.ageSeconds - b.ageSeconds
  );

  return (
    <Panel className="p-4 sm:p-5">
      <h2 className="text-lg font-semibold">New Launches</h2>
      <p className="mt-1 text-xs text-gray-500">
        Pump.fun coins caught the moment they&apos;re created. <b className="text-purple-300">Graduated</b> =
        moved to a proper trading pool. Most new coins fail — these aren&apos;t filtered yet.
      </p>

      {error && launches.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-500">Launch list unavailable.</p>
      ) : launches.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-500">No new launches spotted yet.</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {sorted.map((l) => {
            const label = l.symbol ? `$${l.symbol}` : shortAddress(l.mint);
            return (
              <a
                key={l.mint}
                href={l.dexUrl && l.dexUrl !== "#" ? l.dexUrl : l.tokenUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-xl border border-purple-500/10 bg-purple-500/[0.03] p-3 transition hover:border-purple-500/30"
              >
                <TokenAvatar src={l.imageUrl} symbol={l.symbol || "?"} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{l.name || "New coin"}</div>
                  <div className="truncate text-xs text-gray-500">
                    {label} · {l.age}
                    {l.marketCap ? ` · ${formatUsd(l.marketCap)} MC` : ""}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    l.dexStatus === "GRADUATED"
                      ? "bg-purple-600 text-white"
                      : "bg-gray-800 text-gray-300"
                  }`}
                >
                  {l.dexStatus === "GRADUATED" ? "Graduated" : "New"}
                </span>
              </a>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

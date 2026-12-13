"use client";

import { useMemo, useSyncExternalStore } from "react";

// The watchlist is kept in this browser only (localStorage).
const KEY = "smr-watchlist";
const EVENT = "smr-watchlist-change";

function read() {
  try {
    return localStorage.getItem(KEY) || "[]";
  } catch {
    return "[]";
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

function save(list: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // Storage unavailable (e.g. private mode); nothing to save to.
  }
}

export function useWatchlist() {
  const json = useSyncExternalStore(subscribe, read, () => "[]");
  const watchlist = useMemo(() => {
    try {
      const list = JSON.parse(json);
      return new Set<string>(Array.isArray(list) ? list.map(String) : []);
    } catch {
      return new Set<string>();
    }
  }, [json]);

  function toggle(address: string) {
    const next = new Set(watchlist);
    if (next.has(address)) next.delete(address);
    else next.add(address);
    save([...next]);
  }

  function clear() {
    save([]);
  }

  return { watchlist, toggle, clear };
}

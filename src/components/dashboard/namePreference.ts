"use client";

import { useSyncExternalStore } from "react";

// "Show all coin names" switch, saved in this browser only.
// Off by default: coins with slurs in their names are hidden.
const KEY = "smr-show-all-names";
const EVENT = "smr-show-all-names-change";

function read() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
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

export function useShowAllNames(): [boolean, (on: boolean) => void] {
  const showAll = useSyncExternalStore(subscribe, read, () => false);
  const set = (on: boolean) => {
    try {
      localStorage.setItem(KEY, on ? "1" : "0");
      window.dispatchEvent(new Event(EVENT));
    } catch {
      // Storage unavailable; nothing to save to.
    }
  };
  return [showAll, set];
}

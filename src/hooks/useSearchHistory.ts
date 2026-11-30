"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { VideoResult } from "@/lib/types";

// The driver's recent music searches (per device): what they typed, and the
// results it found, so tapping a recent search shows its songs again at
// once without using another YouTube search. Passengers don't get this.

export type SearchScope = "music" | "all";

export interface SearchHistoryEntry {
  q: string;
  at: number;
  results: VideoResult[];
  /** Music search, or all of YouTube. */
  scope: SearchScope;
}

const MAX_ENTRIES = 15;
/** Saved results older than this are searched again when tapped. */
export const RESULTS_FRESH_MS = 7 * 24 * 60 * 60 * 1000;
const EVENT = "taxidj-search-history";
const EMPTY: SearchHistoryEntry[] = [];

// Snapshots must keep the same identity while the stored text is unchanged.
const cache = new Map<string, { raw: string | null; value: SearchHistoryEntry[] }>();

function read(key: string): SearchHistoryEntry[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return EMPTY;
  }
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  let value = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) {
      value = parsed
        .filter((e) => e && typeof e.q === "string" && typeof e.at === "number")
        .map((e) => ({
          q: e.q,
          at: e.at,
          results: Array.isArray(e.results) ? e.results : [],
          scope: e.scope === "all" ? ("all" as const) : ("music" as const),
        }));
    }
  } catch {
    // Unreadable: start again.
  }
  cache.set(key, { raw, value });
  return value;
}

function write(key: string, entries: SearchHistoryEntry[]) {
  try {
    localStorage.setItem(key, JSON.stringify(entries));
  } catch {
    // Storage full or blocked: history just isn't kept.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

const same = (a: SearchHistoryEntry, q: string, scope: SearchScope) =>
  a.scope === scope && a.q.trim().toLowerCase() === q.trim().toLowerCase();

/** Recent searches stored under `key`; pass null to turn history off. */
export function useSearchHistory(key: string | null) {
  const entries = useSyncExternalStore(
    subscribe,
    () => (key ? read(key) : EMPTY),
    () => EMPTY,
  );

  const save = useCallback(
    (q: string, results: VideoResult[], scope: SearchScope) => {
      if (!key || !q.trim()) return;
      const rest = read(key).filter((e) => !same(e, q, scope));
      write(key, [{ q: q.trim(), at: Date.now(), results: results.slice(0, 25), scope }, ...rest].slice(0, MAX_ENTRIES));
    },
    [key],
  );
  const remove = useCallback(
    (q: string, scope: SearchScope) => {
      if (key) write(key, read(key).filter((e) => !same(e, q, scope)));
    },
    [key],
  );
  const clear = useCallback(() => {
    if (key) write(key, []);
  }, [key]);

  return { entries, save, remove, clear };
}

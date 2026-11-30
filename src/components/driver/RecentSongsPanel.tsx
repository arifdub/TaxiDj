"use client";

import { useEffect, useState } from "react";
import { Check, History, Plus, Search } from "lucide-react";
import { SourceIcon } from "@/components/music/SourceIcon";
import { Button, Notice, SongSkeleton, Thumbnail } from "@/components/ui";
import { getRecentSongs } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatDuration } from "@/lib/format";
import { songKey, sourceName } from "@/lib/sources";
import type { QueueItem } from "@/lib/types";

/**
 * Driver's "Recent" tab: songs already played (or queued) in their car on
 * this or earlier rides, newest first, one per song, to add again in a tap.
 * Comes from the driver's own ride history, so it's the same on every phone.
 */
export function RecentSongsPanel({
  onAdd,
  adding,
  inQueue,
}: {
  onAdd: (song: QueueItem) => void;
  /** songKey of the song being added. */
  adding: string | null;
  /** songKeys waiting or playing in this ride. */
  inQueue: Set<string>;
}) {
  const [songs, setSongs] = useState<QueueItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let cancelled = false;
    getRecentSongs()
      .then((s) => !cancelled && setSongs(s))
      .catch((err) => !cancelled && setError(friendlyError(err)));
    return () => {
      cancelled = true;
    };
  }, []);

  const f = filter.trim().toLowerCase();
  const shown = songs?.filter((s) => !f || `${s.title} ${s.artist ?? ""} ${s.passenger?.nickname ?? ""}`.toLowerCase().includes(f));

  return (
    <div>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-black">
        <History className="size-5 text-taxi-dark" aria-hidden /> Recent songs
      </h2>
      <p className="mb-3 text-sm text-zinc-500">Songs played in your car before. Tap Add to play one again.</p>

      {songs && songs.length > 6 && (
        <div className="relative mb-3">
          <label htmlFor="recent-filter" className="sr-only">
            Find a recent song
          </label>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-zinc-400" aria-hidden />
          <input
            id="recent-filter"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a recent song…"
            autoComplete="off"
            className="h-12 w-full rounded-2xl border-2 border-zinc-200 bg-zinc-50 pl-12 pr-4 text-base focus:border-taxi-dark focus:bg-white focus:outline-none"
          />
        </div>
      )}

      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !shown ? (
        <SongSkeleton tone="light" count={4} />
      ) : songs!.length === 0 ? (
        <p className="py-8 text-center text-zinc-500">No songs yet. Songs played in your rides will show up here.</p>
      ) : shown.length === 0 ? (
        <p className="py-8 text-center text-zinc-500">No recent song matches &ldquo;{filter.trim()}&rdquo;.</p>
      ) : (
        <ul className="divide-y divide-zinc-100" aria-label="Recent songs">
          {shown.map((s) => {
            const key = songKey(s);
            const busy = adding === key;
            return (
              <li key={key} className="flex items-center gap-3 py-3">
                <Thumbnail src={s.thumbnail_url} className="size-14 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-bold leading-snug">{s.title}</p>
                  <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-500">
                    <SourceIcon song={s} /> {s.artist ?? sourceName(s)}
                    {s.duration_seconds ? ` · ${formatDuration(s.duration_seconds)}` : ""}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-zinc-400">
                    {s.passenger?.nickname ?? "Passenger"} · {new Date(s.created_at).toLocaleDateString()}
                  </p>
                </div>
                {inQueue.has(key) ? (
                  <span className="flex min-h-11 items-center gap-1 rounded-xl bg-zinc-100 px-3 text-xs font-bold text-zinc-600">
                    <Check className="size-4" aria-hidden /> In queue
                  </span>
                ) : (
                  <Button
                    size="md"
                    onClick={() => onAdd(s)}
                    loading={busy}
                    disabled={adding !== null && !busy}
                    aria-label={`Add ${s.title} to the queue again`}
                    className="px-3"
                  >
                    {!busy && <Plus className="size-4" aria-hidden />} Add
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

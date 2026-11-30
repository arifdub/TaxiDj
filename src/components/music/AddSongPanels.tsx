"use client";

// Music search (official YouTube Data API) + paste-a-link panels, shared by the passenger "Add music"
// screen and the driver's "Add song" screen. Light theme; the driver screen
// shows them on a white card.

import { useEffect, useRef, useState } from "react";
import { Check, FileAudio, History, Music, Plus, Search, X } from "lucide-react";
import { Button, Notice, SongSkeleton, Spinner, Thumbnail, YouTubeIcon } from "@/components/ui";
import { RESULTS_FRESH_MS, useSearchHistory, type SearchHistoryEntry, type SearchScope } from "@/hooks/useSearchHistory";
import { friendlyError } from "@/lib/errors";
import { formatDuration } from "@/lib/format";
import type { RequestSource, SpotifyTrack, VideoResult } from "@/lib/types";
import { AUDIO_LINK_MESSAGES, parseAudioLink } from "@/lib/audio/link";
import { looksLikeSpotifyLink, parseSpotifyTrackLink } from "@/lib/spotify/parse";
import { parseYouTubeUrl, type ParseError } from "@/lib/youtube/parse";

export function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 text-sm font-bold ${
        active ? "border-ink bg-ink text-white" : "border-zinc-200 bg-white text-zinc-700"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

// ------------------------------------------------------------- Search ----

export function SearchPanel({
  onAdd,
  adding,
  inQueue,
  disabled,
  onUnavailable,
  historyKey = null,
}: {
  onAdd: (v: VideoResult) => void;
  adding: string | null;
  inQueue: Set<string>;
  disabled: boolean;
  onUnavailable: () => void;
  /** Remember searches (and their results) on this device under this key. Driver only. */
  historyKey?: string | null;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<VideoResult[] | null>(null);
  /** When the results shown are saved ones: when they were found. */
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const history = useSearchHistory(historyKey);
  /** Music-only search, or everything on YouTube (podcasts, talks, …). */
  const [scope, setScope] = useState<SearchScope>("music");
  const all = scope === "all";

  function search(e: React.FormEvent) {
    e.preventDefault();
    void runSearch(query, scope);
  }

  function changeScope(next: SearchScope) {
    if (next === scope) return;
    setScope(next);
    // Already searched: show the same search in the other mode.
    if (query.trim() && (results || error)) void runSearch(query, next);
  }

  /** Recent search tapped: show its saved songs at once, or search again if they're old. */
  function pickRecent(entry: SearchHistoryEntry) {
    setQuery(entry.q);
    setScope(entry.scope);
    setError(null);
    if (entry.results.length && Date.now() - entry.at < RESULTS_FRESH_MS) {
      setResults(entry.results);
      setSavedAt(entry.at);
      history.save(entry.q, entry.results, entry.scope); // move it to the top
    } else {
      void runSearch(entry.q, entry.scope);
    }
  }

  async function runSearch(text: string, searchScope: SearchScope) {
    const q = text.trim();
    if (!q) return;
    inputRef.current?.blur(); // hide the mobile keyboard so results are visible
    setLoading(true);
    setError(null);
    setSavedAt(null);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}${searchScope === "all" ? "&scope=all" : ""}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.error === "NOT_CONFIGURED") return onUnavailable();
        setResults(null);
        setError(
          data.error === "RATE_LIMITED"
            ? "You're searching a little fast. Please wait a moment and try again."
            : "Music search is unavailable right now. You can still paste a YouTube link.",
        );
        return;
      }
      setResults(data.results);
      if (data.results?.length) history.save(q, data.results, searchScope);
    } catch (err) {
      setError(friendlyError(err, "Music search is unavailable right now. You can still paste a YouTube link."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-black">
        <Music className="size-5 text-taxi-dark" aria-hidden /> {all ? "Search YouTube" : "Search Music"}
      </h2>
      <form onSubmit={search} role="search" className="flex gap-2">
        <label htmlFor="search" className="sr-only">
          Search music
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-zinc-400" aria-hidden />
          <input
            ref={inputRef}
            id="search"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              // Clearing the box goes back to the recent searches.
              if (historyKey && !e.target.value) {
                setResults(null);
                setError(null);
              }
            }}
            placeholder={all ? "Podcast, show, song…" : "Song or artist…"}
            enterKeyHint="search"
            autoComplete="off"
            maxLength={100}
            className="h-14 w-full rounded-2xl border-2 border-zinc-200 bg-zinc-50 pl-12 pr-4 text-lg focus:border-taxi-dark focus:bg-white focus:outline-none"
          />
        </div>
        <Button type="submit" className="px-5" aria-label="Search music" loading={loading}>
          {!loading && <Search className="size-5" aria-hidden />}
        </Button>
      </form>
      <div role="radiogroup" aria-label="What to search" className="mt-2 grid grid-cols-2 gap-1 rounded-2xl bg-zinc-100 p-1">
        {(
          [
            ["music", "Music"],
            ["all", "All of YouTube"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={scope === value}
            onClick={() => changeScope(value)}
            className={`min-h-11 rounded-xl text-sm font-bold ${scope === value ? "bg-white text-ink shadow-sm" : "text-zinc-500"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {all && (
        <p className="mt-1.5 text-xs text-zinc-500">Podcasts, talks, comedy, news and more: anything that can play in Taxi DJ.</p>
      )}

      <div className="mt-4" aria-live="polite">
        {loading ? (
          <SongSkeleton tone="light" count={5} />
        ) : error ? (
          <Notice tone="error">{error}</Notice>
        ) : results?.length === 0 ? (
          <p className="py-8 text-center text-zinc-500">No results. Try a different search.</p>
        ) : results ? (
          <section aria-label={all ? "YouTube results" : "Music results"}>
            {savedAt && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-zinc-100 px-3 py-2 text-xs text-zinc-600">
                <span className="flex items-center gap-1.5">
                  <History className="size-4 shrink-0" aria-hidden /> Saved results from {timeAgo(savedAt)}
                </span>
                <button type="button" onClick={() => void runSearch(query, scope)} className="min-h-9 shrink-0 px-1 font-bold text-queue">
                  Search again
                </button>
              </div>
            )}
            <div className="flex items-center justify-between pb-1">
              <h3 className="text-xs font-black uppercase tracking-widest text-zinc-500">{all ? "YouTube results" : "Music results"}</h3>
              {/* Attribution: results come from the official YouTube Data API. */}
              <span className="flex items-center gap-1 text-[11px] font-semibold text-zinc-500">
                from <YouTubeIcon className="h-3 w-auto" />
              </span>
            </div>
            <ul className="divide-y divide-zinc-100">
              {results.map((v) => (
                <ResultRow
                  key={v.videoId}
                  video={v}
                  onAdd={() => onAdd(v)}
                  adding={adding === v.videoId}
                  inQueue={inQueue.has(v.videoId)}
                  disabled={disabled || (adding !== null && adding !== v.videoId)}
                />
              ))}
            </ul>
          </section>
        ) : history.entries.length ? (
          <RecentSearches entries={history.entries} onPick={pickRecent} onRemove={history.remove} onClear={history.clear} />
        ) : (
          <p className="py-8 text-center text-zinc-500">
            {all ? "Search for any podcast, show or video." : "Search for any song or artist."}
          </p>
        )}
      </div>
    </div>
  );
}

/** "3 min ago", "yesterday", "5 days ago". */
function timeAgo(at: number) {
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

function RecentSearches({
  entries,
  onPick,
  onRemove,
  onClear,
}: {
  entries: SearchHistoryEntry[];
  onPick: (e: SearchHistoryEntry) => void;
  onRemove: (q: string, scope: SearchScope) => void;
  onClear: () => void;
}) {
  return (
    <section aria-label="Recent searches">
      <div className="flex items-center justify-between pb-1">
        <h3 className="text-xs font-black uppercase tracking-widest text-zinc-500">Recent searches</h3>
        <button type="button" onClick={onClear} className="min-h-9 px-1 text-xs font-bold text-zinc-500 hover:text-ink">
          Clear all
        </button>
      </div>
      <ul className="divide-y divide-zinc-100">
        {entries.map((e) => (
          <li key={`${e.scope}:${e.q}`} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onPick(e)}
              className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-1 text-left hover:bg-zinc-50"
            >
              <History className="size-5 shrink-0 text-zinc-400" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-bold">{e.q}</span>
                <span className="block text-xs text-zinc-500">
                  {e.scope === "all" ? "All of YouTube · " : ""}
                  {e.results.length ? `${e.results.length} ${e.scope === "all" ? "results" : "songs"} · ` : ""}
                  {timeAgo(e.at)}
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(e.q, e.scope)}
              aria-label={`Remove “${e.q}” from recent searches`}
              className="grid size-11 shrink-0 place-items-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-ink"
            >
              <X className="size-5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ResultRow({
  video,
  onAdd,
  adding,
  inQueue,
  disabled,
}: {
  video: VideoResult;
  onAdd: () => void;
  adding: boolean;
  inQueue: boolean;
  disabled: boolean;
}) {
  return (
    <li className="flex items-center gap-3 py-3">
      <Thumbnail src={video.thumbnailUrl} className="h-16 w-24 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm font-bold leading-snug">{video.title}</p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-500">
          <YouTubeIcon className="h-3 w-auto shrink-0" /> {video.channel}
        </p>
        {video.durationSeconds ? (
          <p className="mt-0.5 font-mono text-xs font-semibold text-zinc-500">{formatDuration(video.durationSeconds)}</p>
        ) : null}
      </div>
      {inQueue ? (
        <span className="flex min-h-11 items-center gap-1 rounded-xl bg-zinc-100 px-3 text-xs font-bold text-zinc-600">
          <Check className="size-4" aria-hidden /> In queue
        </span>
      ) : (
        <Button
          size="md"
          onClick={onAdd}
          loading={adding}
          disabled={disabled}
          aria-label={`Add ${video.title} to the queue`}
          className="px-3"
        >
          {!adding && <Plus className="size-4" aria-hidden />} Add
        </Button>
      )}
    </li>
  );
}

// -------------------------------------------------------------- Paste ----

const PARSE_MESSAGES: Record<ParseError, string> = {
  EMPTY: "",
  NOT_YOUTUBE: "That isn't a YouTube or YouTube Music link.",
  PLAYLIST_ONLY: "Playlists aren't supported yet. Please paste a link to a single song.",
  NO_VIDEO: "We couldn't find a video in that link. Try copying the song's share link.",
};

export function PastePanel({
  onAdd,
  adding,
  inQueue,
  disabled,
  onAudioLink,
}: {
  onAdd: (v: VideoResult, source: RequestSource) => void;
  adding: string | null;
  inQueue: Set<string>;
  disabled: boolean;
  /** A link to a song file was pasted here: offer to add it as a file instead. */
  onAudioLink?: (link: string) => void;
}) {
  const [value, setValue] = useState("");
  // Result of the metadata lookup, keyed by the video it belongs to.
  const [lookup, setLookup] = useState<
    { videoId: string; preview: { video: VideoResult; source: RequestSource } | null; error: string | null } | null
  >(null);

  const parsed = parseYouTubeUrl(value);
  const videoId = parsed.ok ? parsed.videoId : null;
  const source: RequestSource = parsed.ok ? parsed.source : "youtube";
  const current = lookup && lookup.videoId === videoId ? lookup : null;
  const loading = Boolean(videoId) && !current;
  const preview = current?.preview ?? null;
  const error = parsed.ok ? (current?.error ?? null) : parsed.error === "EMPTY" ? null : PARSE_MESSAGES[parsed.error];
  const audioLink = onAudioLink && !parsed.ok && parsed.error === "NOT_YOUTUBE" && "url" in parseAudioLink(value);

  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;
    const done = (preview: { video: VideoResult; source: RequestSource } | null, error: string | null) => {
      if (!cancelled) setLookup({ videoId, preview, error });
    };
    fetch(`/api/youtube/video?id=${videoId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.status === 404) return done(null, "That video is unavailable or private.");
        if (!res.ok) {
          // Metadata lookup is best-effort: still allow adding by ID.
          return done(
            {
              video: {
                videoId,
                title: "YouTube video",
                channel: null,
                thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                durationSeconds: null,
              },
              source,
            },
            null,
          );
        }
        done({ video: data.video, source }, null);
      })
      .catch((err) => done(null, friendlyError(err)));
    return () => {
      cancelled = true;
    };
  }, [videoId, source]);

  async function pasteFromClipboard() {
    try {
      setValue(await navigator.clipboard.readText());
    } catch {
      // Clipboard permission denied: the user can paste manually.
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="url" className="text-sm font-bold text-zinc-700">
          Paste a YouTube link
        </label>
        <div className="relative mt-2">
          <input
            id="url"
            type="url"
            inputMode="url"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="https://youtube.com/…"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? "url-error" : undefined}
            className="h-14 w-full rounded-2xl border-2 border-zinc-200 bg-zinc-50 pl-4 pr-12 text-base focus:border-taxi-dark focus:bg-white focus:outline-none"
          />
          {value && (
            <button
              type="button"
              onClick={() => setValue("")}
              aria-label="Clear link"
              className="absolute right-1.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </div>
        {!value && (
          <button type="button" onClick={pasteFromClipboard} className="mt-2 min-h-11 text-sm font-bold text-queue">
            Paste from clipboard
          </button>
        )}
        <p className="mt-1 text-xs text-zinc-500">Works with YouTube and YouTube Music links.</p>
      </div>

      {audioLink ? (
        <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-200">
          <p className="font-semibold">That isn&apos;t a YouTube link. Is it a song file (Google Drive, Dropbox, MP3)?</p>
          <Button size="md" className="mt-3 w-full" onClick={() => onAudioLink(value)}>
            <FileAudio className="size-4" aria-hidden /> Add it as a song file
          </Button>
        </div>
      ) : (
        error && (
          <p id="url-error" role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {error}
          </p>
        )
      )}

      {loading && <SongSkeleton tone="light" count={1} />}

      {preview && !loading && (
        <div className="rounded-3xl border border-zinc-200 p-3">
          <div className="flex items-center gap-3">
            <Thumbnail src={preview.video.thumbnailUrl} className="h-20 w-28" />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 font-bold leading-snug">{preview.video.title}</p>
              <p className="mt-0.5 flex items-center gap-1 truncate text-sm text-zinc-500">
                <YouTubeIcon className="h-3 w-auto shrink-0" />
                {preview.video.channel ?? (preview.source === "youtube_music" ? "YouTube Music" : "YouTube")}
                {preview.video.durationSeconds ? ` · ${formatDuration(preview.video.durationSeconds)}` : ""}
              </p>
            </div>
          </div>
          {inQueue.has(preview.video.videoId) ? (
            <p className="mt-3 rounded-2xl bg-zinc-100 py-4 text-center font-bold text-zinc-600">
              Already in the queue
            </p>
          ) : (
            <Button
              size="xl"
              className="mt-3 w-full"
              onClick={() => onAdd(preview.video, preview.source)}
              loading={adding === preview.video.videoId}
              disabled={disabled}
            >
              ADD TO QUEUE
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------- Spotify ----

/**
 * Spotify tab.
 * * With Spotify API keys: search Spotify, or paste a song link. Picking a song
 *   calls `onAdd(track)`; the caller matches it to YouTube automatically.
 * * Without keys (no Spotify developer account needed): paste a song link.
 *   Taxi DJ reads the title from Spotify's public link preview, shows the
 *   best YouTube versions, and the rider picks one via `onAddVideo`.
 */
export function SpotifyPanel({
  searchEnabled,
  onAdd,
  onAddVideo,
  adding,
  inQueue,
  videoInQueue,
  disabled,
}: {
  searchEnabled: boolean;
  onAdd: (track: SpotifyTrack) => void;
  onAddVideo: (video: VideoResult, spotifyTrackId: string) => void;
  adding: string | null;
  /** Spotify IDs already waiting/playing in the ride. */
  inQueue: Set<string>;
  /** YouTube video IDs already waiting/playing in the ride. */
  videoInQueue: Set<string>;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SpotifyTrack[] | null>(null);
  const [linkResult, setLinkResult] = useState<{
    spotifyId: string;
    title: string;
    imageUrl: string | null;
    spotifyUrl: string;
    videos: VideoResult[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function getJson(url: string) {
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 404 ? "NOT_FOUND" : (data.error ?? "UPSTREAM"));
    return data;
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    inputRef.current?.blur();
    setLoading(true);
    setError(null);
    setResults(null);
    setLinkResult(null);
    try {
      if (looksLikeSpotifyLink(q)) {
        const id = parseSpotifyTrackLink(q);
        if (!id) {
          setError("That Spotify link isn't a single song. Share a song link, not a playlist or album.");
          return;
        }
        if (searchEnabled) {
          setResults([(await getJson(`/api/spotify/track?id=${id}`)).track]);
        } else {
          const { track } = await getJson(`/api/spotify/link?id=${id}`);
          const { videos } = await getJson(`/api/music/match?list=1&title=${encodeURIComponent(track.title)}`);
          setLinkResult({ ...track, videos: videos.slice(0, 5) });
        }
      } else if (searchEnabled) {
        setResults((await getJson(`/api/spotify/search?q=${encodeURIComponent(q)}`)).results);
      } else {
        setError("Paste a Spotify song link: in Spotify tap ⋯ or Share on a song → Copy link.");
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(
        code === "NOT_FOUND"
          ? "We couldn't find that Spotify song."
          : code === "RATE_LIMITED"
            ? "You're going a little fast. Please wait a moment and try again."
            : friendlyError(err, "Spotify is unavailable right now. You can still search YouTube."),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <form onSubmit={search} role="search" className="flex gap-2">
        <label htmlFor="spotify-search" className="sr-only">
          {searchEnabled ? "Search Spotify or paste a Spotify song link" : "Paste a Spotify song link"}
        </label>
        <div className="relative flex-1">
          <SpotifyIcon className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2" />
          <input
            ref={inputRef}
            id="spotify-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchEnabled ? "Search Spotify or paste a link…" : "Paste a Spotify song link…"}
            enterKeyHint={searchEnabled ? "search" : "go"}
            inputMode={searchEnabled ? "search" : "url"}
            autoComplete="off"
            autoCapitalize="off"
            maxLength={200}
            className="h-14 w-full rounded-2xl border-2 border-zinc-200 bg-zinc-50 pl-12 pr-4 text-lg focus:border-[#1DB954] focus:bg-white focus:outline-none"
          />
        </div>
        <button
          type="submit"
          aria-label={searchEnabled ? "Search Spotify" : "Find Spotify song"}
          disabled={loading}
          className="grid min-h-14 min-w-14 place-items-center rounded-2xl bg-[#1DB954] px-4 text-black hover:bg-[#1ed760] disabled:opacity-60 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#1DB954]"
        >
          {loading ? <Spinner className="size-5" /> : <Search className="size-5" aria-hidden />}
        </button>
      </form>
      {!searchEnabled && !query && (
        <button
          type="button"
          onClick={async () => {
            try {
              setQuery(await navigator.clipboard.readText());
            } catch {
              // Clipboard permission denied: the user can paste manually.
            }
          }}
          className="mt-2 min-h-11 text-sm font-bold text-[#1a8f45]"
        >
          Paste from clipboard
        </button>
      )}

      <div className="mt-4" aria-live="polite">
        {loading ? (
          <SongSkeleton tone="light" count={searchEnabled ? 5 : 3} />
        ) : error ? (
          <Notice tone="error">{error}</Notice>
        ) : linkResult ? (
          <LinkMatches result={linkResult} {...{ onAddVideo, adding, inQueue, videoInQueue, disabled }} />
        ) : results?.length === 0 ? (
          <p className="py-8 text-center text-zinc-500">No results. Try a different search.</p>
        ) : results ? (
          <ul className="divide-y divide-zinc-100">
            {results.map((t) => {
              const busy = adding === t.spotifyId;
              return (
                <li key={t.spotifyId} className="flex items-center gap-3 py-3">
                  <div className="relative">
                    <Thumbnail src={t.imageUrl} className="size-16" />
                    <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 font-mono text-[10px] font-bold text-white">
                      {formatDuration(t.durationSeconds)}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-bold leading-snug">{t.title}</p>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-500">
                      <SpotifyIcon className="size-3 shrink-0" /> {t.artist}
                    </p>
                    <a
                      href={t.spotifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-0.5 inline-block text-[11px] font-semibold text-[#1a8f45] underline"
                    >
                      Listen on Spotify
                    </a>
                  </div>
                  {inQueue.has(t.spotifyId) ? (
                    <span className="flex min-h-11 items-center gap-1 rounded-xl bg-zinc-100 px-3 text-xs font-bold text-zinc-600">
                      <Check className="size-4" aria-hidden /> In queue
                    </span>
                  ) : (
                    <Button
                      size="md"
                      onClick={() => onAdd(t)}
                      loading={busy}
                      disabled={disabled || (adding !== null && !busy)}
                      aria-label={`Add ${t.title} to the queue`}
                      className="px-3"
                    >
                      {!busy && <Plus className="size-4" aria-hidden />} Add
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : searchEnabled ? (
          <p className="py-8 text-center text-sm text-zinc-500">
            Search Spotify for any song, or paste a Spotify song link. Songs play through YouTube in
            the car.
          </p>
        ) : (
          <div className="rounded-2xl bg-zinc-50 p-4 text-sm text-zinc-600">
            <p className="font-bold text-ink">Add a song from Spotify</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>In Spotify, tap ⋯ (or Share) on a song.</li>
              <li>Tap <strong>Copy link</strong>.</li>
              <li>Paste it above and pick the right version.</li>
            </ol>
            <p className="mt-2 text-xs text-zinc-500">Works with free and Premium Spotify. Songs play through YouTube in the car.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Pasted Spotify link (no API keys): pick which YouTube version to add. */
function LinkMatches({
  result,
  onAddVideo,
  adding,
  inQueue,
  videoInQueue,
  disabled,
}: {
  result: { spotifyId: string; title: string; imageUrl: string | null; spotifyUrl: string; videos: VideoResult[] };
  onAddVideo: (video: VideoResult, spotifyTrackId: string) => void;
  adding: string | null;
  inQueue: Set<string>;
  videoInQueue: Set<string>;
  disabled: boolean;
}) {
  const already = inQueue.has(result.spotifyId);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-2xl bg-[#1DB954]/10 p-3 ring-1 ring-[#1DB954]/30">
        <Thumbnail src={result.imageUrl} className="size-14" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-[#1a8f45]">
            <SpotifyIcon className="size-3" /> From Spotify
          </p>
          <p className="truncate font-bold">{result.title}</p>
          <a href={result.spotifyUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold text-[#1a8f45] underline">
            Listen on Spotify
          </a>
        </div>
      </div>
      {already ? (
        <p className="rounded-2xl bg-zinc-100 py-4 text-center font-bold text-zinc-600">Already in the queue</p>
      ) : (
        <>
          <p className="text-sm font-bold text-zinc-700">Pick the version to play:</p>
          <ul className="divide-y divide-zinc-100">
            {result.videos.map((v, i) => (
              <ResultRow
                key={v.videoId}
                video={i === 0 ? { ...v, channel: `${v.channel ?? "YouTube"} · Best match` } : v}
                onAdd={() => onAddVideo({ ...v, title: result.title }, result.spotifyId)}
                adding={adding === v.videoId}
                inQueue={videoInQueue.has(v.videoId)}
                disabled={disabled || (adding !== null && adding !== v.videoId)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function SpotifyIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} role="img" aria-label="Spotify">
      <circle cx="12" cy="12" r="12" fill="#1DB954" />
      <path
        d="M17.3 16.4a.75.75 0 0 1-1 .25c-2.8-1.7-6.3-2.1-10.4-1.1a.75.75 0 1 1-.35-1.46c4.5-1 8.4-.6 11.5 1.3.35.2.46.66.25 1ZM18.7 13.2a.94.94 0 0 1-1.3.3c-3.2-2-8.1-2.5-11.9-1.4a.94.94 0 1 1-.54-1.8c4.3-1.3 9.7-.7 13.4 1.6.44.27.58.85.3 1.3Zm.13-3.3C15 7.6 8.6 7.4 4.9 8.5a1.13 1.13 0 1 1-.65-2.16c4.2-1.3 11.3-1 15.7 1.6a1.13 1.13 0 0 1-1.15 1.96Z"
        fill="#000"
      />
    </svg>
  );
}

export function SoundCloudIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} role="img" aria-label="SoundCloud">
      <circle cx="12" cy="12" r="12" fill="#FF5500" />
      <path
        d="M14.2 8.6c-.5 0-1 .1-1.4.3v6.5h5c1.2 0 2.2-1 2.2-2.2s-1-2.2-2.2-2.2c-.3 0-.5 0-.8.1-.3-1.4-1.5-2.5-2.8-2.5ZM11.8 9.2v6.2h.6V9.4l-.6-.2Zm-1.4.6v5.6h.6V9.6l-.6.2Zm-1.4.6v5h.6v-5h-.6Zm-1.4.8v4.2h.6v-4.2h-.6Zm-1.4 1v3.2h.6v-3.2h-.6Zm-1.2.6v2.4h.5v-2.4h-.5Z"
        fill="#fff"
      />
    </svg>
  );
}

// ---------------------------------------------------------- SoundCloud ----

/** A SoundCloud track as returned by /api/soundcloud/search. */
export interface SoundCloudResult {
  id: string;
  title: string;
  artist: string | null;
  durationSeconds: number | null;
  artworkUrl: string | null;
  permalinkUrl: string;
}

const SC_ERRORS: Record<string, string> = {
  RATE_LIMITED: "You're searching a little fast. Please wait a moment and try again.",
  NOT_FOUND: "We couldn't find that SoundCloud track. Check the link, or search by name.",
  NOT_PLAYABLE: "That track can't be played outside SoundCloud. Try another one.",
  QUOTA: "SoundCloud has reached today's play limit for Taxi DJ. Try the Music tab instead.",
};

export function SoundCloudPanel({
  onAdd,
  adding,
  inQueue,
  disabled,
  onUnavailable,
}: {
  onAdd: (t: SoundCloudResult) => void;
  adding: string | null;
  inQueue: Set<string>;
  disabled: boolean;
  onUnavailable: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SoundCloudResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    inputRef.current?.blur();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/soundcloud/search?q=${encodeURIComponent(q)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.error === "NOT_CONFIGURED") return onUnavailable();
        setResults(null);
        setError(SC_ERRORS[data.error] ?? "SoundCloud search is unavailable right now. Try the Music tab.");
        return;
      }
      setResults(data.results);
    } catch (err) {
      setError(friendlyError(err, "SoundCloud search is unavailable right now. Try the Music tab."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-black">
        <SoundCloudIcon className="size-5" /> Search SoundCloud
      </h2>
      <p className="mb-3 text-sm text-zinc-500">Search by song or artist, or paste a soundcloud.com link.</p>
      <form onSubmit={search} role="search" className="flex gap-2">
        <label htmlFor="sc-search" className="sr-only">
          Search SoundCloud
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-zinc-400" aria-hidden />
          <input
            ref={inputRef}
            id="sc-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Song, artist or link…"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={300}
            className="h-14 w-full rounded-2xl border-2 border-zinc-200 bg-zinc-50 pl-12 pr-4 text-lg focus:border-taxi-dark focus:bg-white focus:outline-none"
          />
        </div>
        <Button type="submit" className="px-5" aria-label="Search SoundCloud" loading={loading}>
          {!loading && <Search className="size-5" aria-hidden />}
        </Button>
      </form>

      <div className="mt-4" aria-live="polite">
        {loading ? (
          <SongSkeleton tone="light" count={5} />
        ) : error ? (
          <Notice tone="error">{error}</Notice>
        ) : results?.length === 0 ? (
          <p className="py-8 text-center text-zinc-500">No playable tracks found. Try a different search.</p>
        ) : results ? (
          <section aria-label="SoundCloud results">
            <div className="flex items-center justify-between pb-1">
              <h3 className="text-xs font-black uppercase tracking-widest text-zinc-500">SoundCloud results</h3>
              <span className="text-[11px] font-semibold text-zinc-500">Powered by SoundCloud</span>
            </div>
            <ul className="divide-y divide-zinc-100">
              {results.map((t) => {
                const isIn = inQueue.has(t.id);
                const busy = adding === t.id;
                return (
                  <li key={t.id} className="flex items-center gap-3 py-3">
                    <Thumbnail src={t.artworkUrl ?? "/icons/512"} className="size-16 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-bold leading-snug">{t.title}</p>
                      {/* Attribution: uploader + link back to the track on SoundCloud. */}
                      <a
                        href={t.permalinkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 flex items-center gap-1 truncate text-xs text-[#CC4400] underline-offset-2 hover:underline"
                      >
                        <SoundCloudIcon className="size-3 shrink-0" /> {t.artist ?? "SoundCloud"}
                      </a>
                      {t.durationSeconds ? (
                        <p className="mt-0.5 font-mono text-xs font-semibold text-zinc-500">{formatDuration(t.durationSeconds)}</p>
                      ) : null}
                    </div>
                    {isIn ? (
                      <span className="flex min-h-11 items-center gap-1 rounded-xl bg-zinc-100 px-3 text-xs font-bold text-zinc-600">
                        <Check className="size-4" aria-hidden /> In queue
                      </span>
                    ) : (
                      <Button
                        size="md"
                        onClick={() => onAdd(t)}
                        loading={busy}
                        disabled={disabled || (adding !== null && !busy)}
                        aria-label={`Add ${t.title} to the queue`}
                        className="px-3"
                      >
                        {!busy && <Plus className="size-4" aria-hidden />} Add
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <p className="py-8 text-center text-zinc-500">Search SoundCloud for any song or artist.</p>
        )}
      </div>
    </div>
  );
}

// --------------------------------------------------------- Audio file link ----

/** An audio file link ready to add to the queue. */
export interface AudioLinkPick {
  url: string;
  title: string;
  artist: string;
  durationSeconds: number | null;
}

type FileCheck = { url: string; state: "ok"; duration: number | null } | { url: string; state: "failed" };

/**
 * "File link" tab: paste a share link to a song file (Google Drive, Dropbox
 * or any https audio file). The driver's phone plays it straight from that
 * address in Taxi DJ's audio player; nothing is uploaded or stored.
 */
export function AudioLinkPanel({
  onAdd,
  adding,
  inQueue,
  disabled,
  initialValue = "",
}: {
  onAdd: (pick: AudioLinkPick) => void;
  adding: string | null;
  inQueue: Set<string>;
  disabled: boolean;
  initialValue?: string;
}) {
  const [value, setValue] = useState(initialValue);
  const [title, setTitle] = useState<{ url: string; text: string } | null>(null);
  const [check, setCheck] = useState<FileCheck | null>(null);

  const parsed = value.trim() ? parseAudioLink(value) : null;
  const link = parsed && "url" in parsed ? parsed : null;
  const error = parsed && "error" in parsed ? AUDIO_LINK_MESSAGES[parsed.error] : null;
  const name = title && title.url === link?.url ? title.text : (link?.titleGuess ?? "");
  const fileCheck = check && check.url === link?.url ? check : null;

  // Peek at the file (length only) so a link that isn't a public audio file
  // is caught now rather than in the car. Some phones skip this; that's fine.
  const linkUrl = link?.url ?? null;
  useEffect(() => {
    if (!linkUrl) return;
    const a = new Audio();
    a.preload = "metadata";
    a.muted = true;
    const done = (r: FileCheck) => {
      setCheck(r);
      a.removeAttribute("src");
      a.load();
    };
    a.addEventListener("loadedmetadata", () =>
      done({ url: linkUrl, state: "ok", duration: Number.isFinite(a.duration) ? Math.round(a.duration) : null }),
    );
    a.addEventListener("error", () => done({ url: linkUrl, state: "failed" }));
    a.src = linkUrl;
    return () => {
      a.removeAttribute("src");
    };
  }, [linkUrl]);

  async function pasteFromClipboard() {
    try {
      setValue(await navigator.clipboard.readText());
    } catch {
      // Clipboard permission denied: the user can paste manually.
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="mb-1 flex items-center gap-2 text-lg font-black">
          <FileAudio className="size-5 text-taxi-dark" aria-hidden /> Play a song file
        </h2>
        <p className="text-sm text-zinc-500">
          Paste a share link to a song file in <strong>Google Drive</strong> or <strong>Dropbox</strong>, or any link to an MP3 or
          M4A file. Share the file as &ldquo;Anyone with the link&rdquo;.
        </p>
      </div>
      <div>
        <label htmlFor="audio-url" className="text-sm font-bold text-zinc-700">
          Song file link
        </label>
        <div className="relative mt-2">
          <input
            id="audio-url"
            type="url"
            inputMode="url"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="https://drive.google.com/file/d/…"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? "audio-url-error" : undefined}
            className="h-14 w-full rounded-2xl border-2 border-zinc-200 bg-zinc-50 pl-4 pr-12 text-base focus:border-taxi-dark focus:bg-white focus:outline-none"
          />
          {value && (
            <button
              type="button"
              onClick={() => setValue("")}
              aria-label="Clear link"
              className="absolute right-1.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </div>
        {!value && (
          <button type="button" onClick={pasteFromClipboard} className="mt-2 min-h-11 text-sm font-bold text-queue">
            Paste from clipboard
          </button>
        )}
      </div>

      {error && (
        <p id="audio-url-error" role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
          {error}
        </p>
      )}

      {link && (
        <div className="space-y-3 rounded-3xl border border-zinc-200 p-3">
          <div className="flex items-center gap-3">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-ink text-taxi">
              <FileAudio className="size-7" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{link.sourceLabel}</p>
              <p className="text-xs text-zinc-500">
                {fileCheck?.state === "ok"
                  ? `Audio file found${fileCheck.duration ? ` · ${formatDuration(fileCheck.duration)}` : ""}`
                  : fileCheck?.state === "failed"
                    ? "Couldn't open it as audio here"
                    : "Plays in Taxi DJ, also in the background"}
              </p>
            </div>
          </div>
          {fileCheck?.state === "failed" && (
            <Notice tone="info">
              This phone couldn&apos;t play that link. Check it&apos;s a song file (not a folder) and shared as &ldquo;Anyone
              with the link&rdquo;. You can still add it.
            </Notice>
          )}
          <div>
            <label htmlFor="audio-title" className="text-sm font-bold text-zinc-700">
              Song name
            </label>
            <input
              id="audio-title"
              value={name}
              onChange={(e) => setTitle({ url: link.url, text: e.target.value })}
              placeholder="e.g. My road trip mix"
              maxLength={200}
              autoComplete="off"
              className="mt-2 h-12 w-full rounded-2xl border-2 border-zinc-200 bg-zinc-50 px-4 text-base focus:border-taxi-dark focus:bg-white focus:outline-none"
            />
          </div>
          {inQueue.has(link.url) ? (
            <p className="rounded-2xl bg-zinc-100 py-4 text-center font-bold text-zinc-600">Already in the queue</p>
          ) : (
            <Button
              size="xl"
              className="w-full"
              onClick={() =>
                onAdd({
                  url: link.url,
                  title: name.trim() || (link.sourceLabel === "Google Drive" ? "Google Drive audio" : "Audio file"),
                  artist: link.sourceLabel,
                  durationSeconds: fileCheck?.state === "ok" ? fileCheck.duration : null,
                })
              }
              loading={adding === link.url}
              disabled={disabled}
            >
              ADD TO QUEUE
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

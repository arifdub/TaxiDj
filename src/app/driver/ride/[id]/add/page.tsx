"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, ChevronLeft, FileAudio, History, Link2, Search } from "lucide-react";
import { RecentSongsPanel } from "@/components/driver/RecentSongsPanel";
import { useDriverRide } from "@/components/driver/RideContext";
import {
  AudioLinkPanel,
  PastePanel,
  SearchPanel,
  SoundCloudIcon,
  SoundCloudPanel,
  SpotifyIcon,
  SpotifyPanel,
  TabButton,
  type AudioLinkPick,
  type SoundCloudResult,
} from "@/components/music/AddSongPanels";
import { Notice } from "@/components/ui";
import { driverAddAudioLink, driverAddSong, driverAddSoundCloudSong } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { matchSpotifyTrack } from "@/lib/music/client";
import { songKey } from "@/lib/sources";
import type { QueueItem, RequestSource, SpotifyTrack, VideoResult } from "@/lib/types";

type Tab = "search" | "recent" | "soundcloud" | "spotify" | "paste" | "file";

/** Driver adds songs to their own ride: YouTube search or paste a link. */
export default function DriverAddSongPage() {
  const { ride, queue, refresh } = useDriverRide();
  const [tab, setTab] = useState<Tab>("search");
  const [searchConfigured, setSearchConfigured] = useState<boolean | null>(null);
  // Spotify tab: pasted links work without Spotify keys; search needs keys.
  const [spotifyConfigured, setSpotifyConfigured] = useState(false);
  const [spotifySearch, setSpotifySearch] = useState(false);
  const [soundCloudConfigured, setSoundCloudConfigured] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  // A song-file link pasted into the YouTube box, handed to the File link tab.
  const [fileLink, setFileLink] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) => {
        setSearchConfigured(Boolean(c.youtubeSearch));
        setSpotifyConfigured(Boolean(c.spotifyLinks ?? c.spotifySearch));
        setSpotifySearch(Boolean(c.spotifySearch));
        setSoundCloudConfigured(Boolean(c.soundcloud));
        if (!c.youtubeSearch) setTab("paste");
      })
      .catch(() => setSearchConfigured(false));
  }, []);

  const inQueue = new Set(
    queue
      .filter((q) => q.status === "pending" || q.status === "queued" || q.status === "playing")
      .map((q) => q.youtube_video_id)
      .filter((id): id is string => Boolean(id)),
  );
  const soundCloudInQueue = new Set(
    queue
      .filter((q) => q.soundcloud_track_id && (q.status === "pending" || q.status === "queued" || q.status === "playing"))
      .map((q) => q.soundcloud_track_id!),
  );
  const keysInQueue = new Set(
    queue.filter((q) => q.status === "pending" || q.status === "queued" || q.status === "playing").map(songKey),
  );
  const audioInQueue = new Set(
    queue
      .filter((q) => q.audio_url && (q.status === "pending" || q.status === "queued" || q.status === "playing"))
      .map((q) => q.audio_url!),
  );
  const spotifyInQueue = new Set(
    queue
      .filter((q) => q.spotify_track_id && (q.status === "pending" || q.status === "queued" || q.status === "playing"))
      .map((q) => q.spotify_track_id!),
  );

  const add = useCallback(
    async (
      video: VideoResult | (() => Promise<VideoResult>),
      source: RequestSource,
      opts: { spotifyTrackId?: string; key?: string } = {},
    ) => {
      setAdding(opts.key ?? (typeof video === "function" ? "" : video.videoId));
      setError(null);
      setAdded(null);
      try {
        // Spotify picks resolve to their YouTube match first.
        if (typeof video === "function") video = await video();
        await driverAddSong({
          rideId: ride.id,
          videoId: video.videoId,
          title: video.title,
          artist: video.channel,
          durationSeconds: video.durationSeconds,
          source,
          spotifyTrackId: opts.spotifyTrackId,
        });
        setAdded(video.title);
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setAdding(null);
        refresh();
      }
    },
    [ride.id, refresh],
  );
  const addSoundCloud = useCallback(
    async (t: SoundCloudResult) => {
      setAdding(t.id);
      setError(null);
      setAdded(null);
      try {
        await driverAddSoundCloudSong({
          rideId: ride.id,
          trackId: t.id,
          title: t.title,
          artist: t.artist,
          durationSeconds: t.durationSeconds,
          url: t.permalinkUrl,
          artworkUrl: t.artworkUrl,
        });
        setAdded(t.title);
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setAdding(null);
        refresh();
      }
    },
    [ride.id, refresh],
  );
  /** Recent tab: add a song from an earlier ride again. */
  const addAgain = useCallback(
    async (song: QueueItem) => {
      setAdding(songKey(song));
      setError(null);
      setAdded(null);
      const base = { rideId: ride.id, title: song.title, artist: song.artist, durationSeconds: song.duration_seconds };
      try {
        if (song.provider === "audio" && song.audio_url) {
          await driverAddAudioLink({ ...base, url: song.audio_url });
        } else if (song.provider === "soundcloud" && song.soundcloud_track_id && song.soundcloud_url) {
          await driverAddSoundCloudSong({
            ...base,
            trackId: song.soundcloud_track_id,
            url: song.soundcloud_url,
            artworkUrl: song.thumbnail_url.startsWith("https://") ? song.thumbnail_url : null,
          });
        } else if (song.youtube_video_id) {
          await driverAddSong({
            ...base,
            videoId: song.youtube_video_id,
            source: song.source,
            spotifyTrackId: song.spotify_track_id,
          });
        }
        setAdded(song.title);
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setAdding(null);
        refresh();
      }
    },
    [ride.id, refresh],
  );
  const addAudioLink = useCallback(
    async (pick: AudioLinkPick) => {
      setAdding(pick.url);
      setError(null);
      setAdded(null);
      try {
        await driverAddAudioLink({ rideId: ride.id, ...pick });
        setAdded(pick.title);
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setAdding(null);
        refresh();
      }
    },
    [ride.id, refresh],
  );
  const addSpotify = (track: SpotifyTrack) =>
    add(() => matchSpotifyTrack(track), "youtube", { spotifyTrackId: track.spotifyId, key: track.spotifyId });


  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center gap-2">
        <Link
          href={`/driver/ride/${ride.id}/queue`}
          aria-label="Back to queue"
          className="-ml-2 grid size-11 place-items-center rounded-full hover:bg-white/5"
        >
          <ChevronLeft className="size-7" aria-hidden />
        </Link>
        <h1 className="text-3xl font-black tracking-tight">Add a song</h1>
      </div>
      <p className="text-sm text-mist">
        Your songs go straight into the queue as <strong className="text-white">Driver</strong>, with
        no limit.
      </p>

      {added && (
        <div role="status" className="flex animate-fade-in items-center gap-3 rounded-2xl border border-go/40 bg-go/10 p-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-go text-white">
            <Check className="size-5" aria-hidden />
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <strong className="block truncate">{added}</strong> added to the queue.
          </p>
          <Link href={`/driver/ride/${ride.id}/queue`} className="rounded-xl px-2 py-2 text-sm font-bold text-taxi underline">
            View queue
          </Link>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      {/* The shared search/paste panels are light-themed: show them on a card. */}
      <div className="rounded-3xl bg-white p-4 text-ink">
        <div
          role="tablist"
          aria-label="How to add a song"
          // 4 tabs: two per row; 5 or 6: three per row.
          className={`grid ${spotifyConfigured || soundCloudConfigured ? "grid-cols-3" : "grid-cols-2"} gap-2`}
        >
          <TabButton active={tab === "search"} onClick={() => setTab("search")} icon={<Search className="size-4" />}>
            YouTube
          </TabButton>
          <TabButton active={tab === "recent"} onClick={() => setTab("recent")} icon={<History className="size-4" />}>
            Recent
          </TabButton>
          {soundCloudConfigured && (
            <TabButton active={tab === "soundcloud"} onClick={() => setTab("soundcloud")} icon={<SoundCloudIcon className="size-4" />}>
              SoundCloud
            </TabButton>
          )}
          {spotifyConfigured && (
            <TabButton active={tab === "spotify"} onClick={() => setTab("spotify")} icon={<SpotifyIcon className="size-4" />}>
              Spotify
            </TabButton>
          )}
          <TabButton active={tab === "paste"} onClick={() => setTab("paste")} icon={<Link2 className="size-4" />}>
            Paste link
          </TabButton>
          <TabButton active={tab === "file"} onClick={() => setTab("file")} icon={<FileAudio className="size-4" />}>
            File link
          </TabButton>
        </div>
        <div className="mt-4">
          {tab === "recent" ? (
            <RecentSongsPanel onAdd={addAgain} adding={adding} inQueue={keysInQueue} />
          ) : tab === "file" ? (
            <AudioLinkPanel
              key={fileLink}
              initialValue={fileLink}
              onAdd={addAudioLink}
              adding={adding}
              inQueue={audioInQueue}
              disabled={false}
            />
          ) : tab === "soundcloud" ? (
            <SoundCloudPanel
              onAdd={addSoundCloud}
              adding={adding}
              inQueue={soundCloudInQueue}
              disabled={false}
              onUnavailable={() => {
                setSoundCloudConfigured(false);
                setTab("search");
              }}
            />
          ) : tab === "spotify" ? (
            <SpotifyPanel
              searchEnabled={spotifySearch}
              onAdd={addSpotify}
              onAddVideo={(v, spotifyTrackId) => add(v, "youtube", { spotifyTrackId })}
              adding={adding}
              inQueue={spotifyInQueue}
              videoInQueue={inQueue}
              disabled={false}
            />
          ) : tab === "search" ? (
            searchConfigured === false ? (
              <Notice tone="info">
                YouTube search isn&apos;t set up yet (add YOUTUBE_API_KEY in Vercel).{" "}
                <button type="button" className="font-bold underline" onClick={() => setTab("paste")}>
                  Paste a YouTube link instead
                </button>
                .
              </Notice>
            ) : (
              <SearchPanel
                onAdd={(v) => add(v, "youtube")}
                adding={adding}
                inQueue={inQueue}
                disabled={false}
                onUnavailable={() => setSearchConfigured(false)}
                // Driver only: remember searches on this phone.
                historyKey={`taxidj-search-history:${ride.driver_id}`}
              />
            )
          ) : (
            <PastePanel
              onAdd={add}
              adding={adding}
              inQueue={inQueue}
              disabled={false}
              onAudioLink={(link) => {
                setFileLink(link);
                setTab("file");
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

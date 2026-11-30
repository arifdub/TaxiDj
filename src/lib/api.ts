"use client";

// Taxi DJ data service. Thin, typed wrappers over the Supabase tables and
// Postgres functions. The UI only talks to the backend through this module,
// and a future native iOS/CarPlay client can call the same functions.

import type {
  CarCodeTarget,
  Driver,
  DriverRequestAction,
  Passenger,
  PublicRide,
  QueueItem,
  RequestSource,
  Ride,
  RideHistoryEntry,
  SongRequest,
} from "@/lib/types";
import { notifyDriverOfRequest } from "@/lib/push/client";
import { songKey } from "@/lib/sources";
import { supabase } from "@/lib/supabase/client";

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

// ---------------------------------------------------------------- auth ----

export async function getSessionUserId(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  return data.session?.user.id ?? null;
}

/** Ensures the browser has a Supabase session, signing in anonymously if needed. */
export async function ensureAnonymousSession(): Promise<string> {
  const existing = await getSessionUserId();
  if (existing) return existing;
  const { data, error } = await supabase().auth.signInAnonymously();
  if (error || !data.user) throw new Error(error?.message ?? "NOT_AUTHENTICATED");
  return data.user.id;
}

// -------------------------------------------------------------- driver ----

export const ensureDriver = () => rpc<Driver>("ensure_driver");

export const updateDriverSettings = (s: {
  displayName: string;
  autoApprove: boolean;
  maxRequestsPerPassenger: number;
  playbackMode?: "embedded" | "external";
}) =>
  rpc<Driver>("update_driver_settings", {
    p_display_name: s.displayName,
    p_auto_approve: s.autoApprove,
    p_max_requests_per_passenger: s.maxRequestsPerPassenger,
    p_playback_mode: s.playbackMode ?? null,
  });

export const savePlaybackMode = (mode: "embedded" | "external") =>
  rpc<Driver>("set_playback_mode", { p_mode: mode });

/** The driver's permanent car QR code (created on first use). `reset` makes a new one. */
export const getCarCode = (reset = false) => rpc<string>("driver_car_code", { p_reset: reset });

/** Removes a passenger from the ride: their waiting songs go and they can't add or rejoin. */
export const removePassenger = (passengerId: string) =>
  rpc<Passenger>("driver_remove_passenger", { p_passenger_id: passengerId });

/** The signed-in driver's saved playback mode, if they have a driver profile. */
export async function getSavedPlaybackMode(): Promise<"embedded" | "external" | null> {
  const uid = await getSessionUserId();
  if (!uid) return null;
  const { data } = await supabase().from("drivers").select("playback_mode").eq("id", uid).maybeSingle();
  return (data?.playback_mode as "embedded" | "external" | undefined) ?? null;
}

export const startRide = () => rpc<Ride>("start_ride");

export const endRide = (rideId: string) => rpc<Ride>("end_ride", { p_ride_id: rideId });

export const updateRequest = (requestId: string, action: DriverRequestAction) =>
  rpc<SongRequest>("driver_update_request", { p_request_id: requestId, p_action: action });

/** Returns the request now playing, or null if the queue is empty. */
export async function skip(rideId: string, direction: "next" | "previous") {
  const row = await rpc<SongRequest | null>("driver_skip", {
    p_ride_id: rideId,
    p_direction: direction,
  });
  return row && row.id ? row : null;
}

/** Driver adds a song to their own ride (no limit, no approval). */
export const driverAddSong = (req: {
  rideId: string;
  videoId: string;
  title: string;
  artist: string | null;
  durationSeconds: number | null;
  source: RequestSource;
  spotifyTrackId?: string | null;
}) =>
  rpc<SongRequest>("driver_add_song", {
    p_ride_id: req.rideId,
    p_video_id: req.videoId,
    p_title: req.title,
    p_artist: req.artist,
    p_duration_seconds: req.durationSeconds,
    p_source: req.source,
    p_spotify_track_id: req.spotifyTrackId ?? null,
  });

export interface SoundCloudSongInput {
  rideId: string;
  trackId: string;
  title: string;
  artist: string | null;
  durationSeconds: number | null;
  url: string;
  artworkUrl: string | null;
}

const soundCloudParams = (req: SoundCloudSongInput) => ({
  p_ride_id: req.rideId,
  p_track_id: req.trackId,
  p_title: req.title,
  p_artist: req.artist,
  p_duration_seconds: req.durationSeconds,
  p_url: req.url,
  p_artwork_url: req.artworkUrl,
});

export interface AudioLinkInput {
  rideId: string;
  url: string;
  title: string;
  artist: string | null;
  durationSeconds?: number | null;
}

const audioLinkParams = (req: AudioLinkInput) => ({
  p_ride_id: req.rideId,
  p_url: req.url,
  p_title: req.title,
  p_artist: req.artist,
  p_duration_seconds: req.durationSeconds ?? null,
});

export const driverAddAudioLink = (req: AudioLinkInput) =>
  rpc<SongRequest>("driver_add_audio_link", audioLinkParams(req));

export const driverAddSoundCloudSong = (req: SoundCloudSongInput) =>
  rpc<SongRequest>("driver_add_soundcloud_song", soundCloudParams(req));

/** Hand a batch of songs to the YouTube app; the first becomes "playing". */
export const sendToYouTube = (rideId: string, requestIds: string[]) =>
  rpc<SongRequest[]>("driver_send_to_youtube", { p_ride_id: rideId, p_request_ids: requestIds });

export const rideHistory = () => rpc<RideHistoryEntry[]>("driver_ride_history", { p_limit: 100 });

export async function getActiveRide(): Promise<Ride | null> {
  const uid = await getSessionUserId();
  if (!uid) return null;
  const { data, error } = await supabase()
    .from("rides")
    .select("*")
    .eq("driver_id", uid)
    .eq("status", "active")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Ride | null;
}

// --------------------------------------------------------- ride & queue ----

/** Reads a ride the caller is allowed to see (their own, or one they joined). */
export async function getRide(rideId: string): Promise<Ride | null> {
  const { data, error } = await supabase().from("rides").select("*").eq("id", rideId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Ride | null;
}

export async function getQueue(rideId: string): Promise<QueueItem[]> {
  const { data, error } = await supabase()
    .from("song_requests")
    .select("*, passenger:passengers(nickname)")
    .eq("ride_id", rideId)
    .order("position", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as QueueItem[];
}

/**
 * Songs from the driver's own rides, newest first, one per song: the
 * driver's "Recent" list for adding a song again. Skips songs that were
 * turned down or taken out before they played.
 */
export async function getRecentSongs(limit = 60): Promise<QueueItem[]> {
  const uid = await getSessionUserId();
  if (!uid) return [];
  const { data, error } = await supabase()
    .from("song_requests")
    .select("*, passenger:passengers(nickname), ride:rides!inner(driver_id)")
    .eq("ride.driver_id", uid)
    .or("status.in.(queued,playing,played),and(status.eq.removed,started_at.not.is.null)")
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  const songs: QueueItem[] = [];
  for (const row of (data ?? []) as (QueueItem & { ride?: unknown })[]) {
    const key = songKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    delete row.ride;
    songs.push(row);
    if (songs.length >= limit) break;
  }
  return songs;
}

export async function getPassengers(rideId: string): Promise<Passenger[]> {
  const { data, error } = await supabase()
    .from("passengers")
    .select("*")
    .eq("ride_id", rideId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Passenger[];
}

// ----------------------------------------------------------- passenger ----

/** Where a scanned car QR code leads now (null = unknown or replaced code). */
export async function resolveCarCode(code: string): Promise<CarCodeTarget | null> {
  const rows = await rpc<CarCodeTarget[]>("resolve_car_code", { p_code: code });
  return rows?.[0] ?? null;
}

export async function getRideByCode(code: string): Promise<PublicRide | null> {
  const rows = await rpc<PublicRide[]>("get_ride_by_code", { p_code: code });
  return rows?.[0] ?? null;
}

/** The current session's passenger record for a ride, if they've joined. */
export async function getMyPassenger(rideId: string): Promise<Passenger | null> {
  const uid = await getSessionUserId();
  if (!uid) return null;
  const { data, error } = await supabase()
    .from("passengers")
    .select("*")
    .eq("ride_id", rideId)
    .eq("session_identifier", uid)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Passenger | null;
}

export async function joinRide(code: string, nickname: string): Promise<Passenger> {
  await ensureAnonymousSession();
  return rpc<Passenger>("join_ride", { p_code: code, p_nickname: nickname || null });
}

/** Passenger removes one of their own songs that hasn't played yet. */
export const removeMyRequest = (requestId: string) =>
  rpc<SongRequest>("passenger_remove_request", { p_request_id: requestId });

export const addSongRequest = (req: {
  rideId: string;
  videoId: string;
  title: string;
  artist: string | null;
  durationSeconds: number | null;
  source: RequestSource;
  spotifyTrackId?: string | null;
}) =>
  rpc<SongRequest>("add_song_request", {
    p_ride_id: req.rideId,
    p_video_id: req.videoId,
    p_title: req.title,
    p_artist: req.artist,
    p_duration_seconds: req.durationSeconds,
    p_source: req.source,
    p_spotify_track_id: req.spotifyTrackId ?? null,
  }).then((song) => {
    // Push notification to the driver (best-effort, in the background).
    void notifyDriverOfRequest(song.id);
    return song;
  });

export const addSoundCloudRequest = (req: SoundCloudSongInput) =>
  rpc<SongRequest>("add_soundcloud_request", soundCloudParams(req)).then((song) => {
    void notifyDriverOfRequest(song.id);
    return song;
  });

export const addAudioLinkRequest = (req: AudioLinkInput) =>
  rpc<SongRequest>("add_audio_link_request", audioLinkParams(req)).then((song) => {
    void notifyDriverOfRequest(song.id);
    return song;
  });

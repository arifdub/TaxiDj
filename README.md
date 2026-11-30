# 🚕🎵 Taxi DJ — Your Ride. Your Music.

**Live:** deployed on Vercel from the `main` branch.

Taxi DJ lets a taxi or private-hire driver start a ride and show a QR code. Passengers scan it with their phone camera, land on a mobile web page (**no app install, no account**), search YouTube or paste a YouTube / YouTube Music link, and add songs to the driver's queue. The driver sees the queue live, manages it with large, simple controls, and plays each song in the official YouTube app, which then plays through CarPlay and the car speakers.

```
Driver:     Start Ride → Show QR → Passenger joins → Song appears in queue → Manage → Play on YouTube
Passenger:  Scan QR → Join → Search music OR paste link → Add song → See request status
```

---

## 1. What's in the box

| Area | Routes |
| --- | --- |
| Driver home | `/` |
| Start ride | `/driver/ride/new` |
| Active ride dashboard (or summary if ended) | `/driver/ride/[id]` |
| QR code | `/driver/ride/[id]/qr` |
| Now playing | `/driver/ride/[id]/player` |
| Queue | `/driver/ride/[id]/queue` |
| Ride history | `/driver/history` |
| Settings / Help | `/driver/settings`, `/driver/help` |
| Passenger join | `/join/[code]` |
| Passenger add music | `/join/[code]/music` |
| Passenger requests | `/join/[code]/requests` |
| Music search (server, official YouTube Data API) | `/api/youtube/search?q=` |
| YouTube link metadata (server) | `/api/youtube/video?id=` |

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, Realtime) · Vercel.

## 2. Architecture

```
Passenger phone (web)          Driver iPhone (web / PWA)            Future native iOS + CarPlay app
        │                               │                                      │
        └──────── supabase-js (anon key + user JWT) ───────────────────────────┘
                                        │
                           ┌────────────▼─────────────┐
                           │         Supabase          │
                           │  Postgres + RLS           │  ← all rules live here
                           │  SECURITY DEFINER RPCs    │
                           │  Realtime (row changes)   │
                           │  Auth (email + anonymous) │
                           └────────────┬─────────────┘
                                        │ queue: YouTube video IDs + metadata only
                                        ▼
                     Driver taps Play → official YouTube / YouTube Music app
                                        → iPhone audio → CarPlay → car speakers

Next.js server (Vercel): /api/youtube/* → YouTube Data API v3 / oEmbed (key stays server-side)
```

Key design decisions:

- **The queue is separate from the media.** Supabase holds the queue. Playback goes through a `PlaybackProvider` interface (`src/lib/playback`). The MVP provider opens the song's official YouTube link. A future native provider can report real play/pause, progress and volume, and the existing player UI will use them without a redesign.
- **The backend is the source of truth.** Clients can only `SELECT`, and RLS limits what they see. Every write goes through a Postgres function that checks the caller and the ride state. Any client (web, native iOS, CarPlay) gets the same guarantees.
- **The YouTube code lives in one module.** `src/lib/youtube/` (`parse.ts` is pure URL validation; `service.ts` is server-only API access). No scraping and no downloading.

### Source layout

```
src/app/                 routes (driver, passenger, api, manifest, icons)
src/components/          UI (ui.tsx primitives, Logo, QrCode, driver/, passenger/)
src/hooks/useRide.ts     live ride/queue data (Realtime + refetch)
src/lib/api.ts           typed data service over Supabase tables/RPCs
src/lib/playback/        playback provider abstraction
src/lib/youtube/         URL parsing + server-side YouTube API
supabase/migrations/     database schema, RLS, functions, realtime publication
supabase/tests/          SQL test suite (runs against plain PostgreSQL)
```

## 3. Create the Supabase project

1. Create a project at [supabase.com](https://supabase.com/dashboard).
2. **Enable anonymous sign-ins** (passengers use them, and drivers can use them for "Continue as guest"): **Authentication → Sign In / Providers → Allow anonymous sign-ins → On**.
   - Recommended: turn on CAPTCHA (Authentication → Attack Protection) or keep the default anonymous rate limit (30 per hour per IP) to prevent abuse.
3. **Driver sign-in (works in the Home Screen app).** On iPhone, an app added to the Home Screen has its own storage, separate from Safari, so an emailed *link* signs in Safari instead of the app. Drivers therefore sign in **inside the app**:
   - **Email + password (default, no setup needed).** "Create account" sends Supabase's default confirmation email. Tapping it may open Safari, which is fine; the driver then signs in with the password in the app. "Forgot password?" emails a reset link that opens `/reset-password`.
   - **Emailed 6-digit code (optional).** This needs `{{ .Token }}` in the **Magic Link** and **Confirm signup** templates (`supabase/templates/`). On hosted Supabase, editing templates requires **custom SMTP** (Authentication → Emails → SMTP Settings, e.g. Resend).
   - Under **Authentication → URL Configuration**, set the Site URL to your domain and add `https://your-domain/**` (and `http://localhost:3000/**`) to Redirect URLs, so the confirmation and reset links are allowed.
   - For production, configure custom SMTP anyway, because Supabase's built-in email sender is heavily rate limited.

## 4. Run the database migrations

The schema is in `supabase/migrations/` (apply every file in order; `npx supabase db push` does this for you):

- Tables: `drivers`, `rides`, `passengers`, `song_requests`. All use UUID primary keys, foreign keys, and indexes on `ride_id`, `status`, `position` and `created_at`. `join_code` is unique.
- RLS policies, plus RPC functions: `start_ride`, `end_ride`, `join_ride`, `add_song_request`, `driver_update_request`, `driver_skip`, `driver_ride_history`, `get_ride_by_code`, `update_driver_settings`, `ensure_driver`.
- Adds `rides`, `passengers` and `song_requests` to the `supabase_realtime` publication.

**Option A: Supabase CLI (recommended)**

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

**Option B: Dashboard.** Open **SQL Editor**, paste the migration file, and run it.

**Local Supabase:** `npx supabase start` (Docker required). This uses `supabase/config.toml`, which already enables anonymous sign-ins, and applies the migration automatically.

### Database tests

`supabase/tests/queue_flow.test.sql` covers the full flow: joining, limits, duplicates, invalid IDs, RLS isolation between passengers, strangers and other drivers, blocked direct writes, reordering, next/previous, approval mode, ending a ride, and history. It runs against any local PostgreSQL (with a small Supabase `auth` stub):

```bash
PGHOST=localhost PGUSER=postgres npm run test:db
```

## 5. Environment variables

Copy `.env.example` to `.env.local`:

| Variable | Where it's used | Required |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser + server. Supabase project URL (Settings → API). | ✅ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser + server. Anon/publishable key. Safe to expose because RLS protects the data. | ✅ |
| `YOUTUBE_API_KEY` | **Server only**, in `/api/youtube/*`. Enables search. | Optional |
| `SOUNDCLOUD_CLIENT_ID`, `SOUNDCLOUD_CLIENT_SECRET` | **Server only**, in `/api/soundcloud/*`. Enables the SoundCloud tab. | Optional |
| `NEXT_PUBLIC_SITE_URL` | Browser. Base URL encoded in QR codes (e.g. `https://taxidj.com`). Defaults to the current origin. | Optional |

The app **never uses a service-role key**. Don't add one.

If the Supabase variables are missing, the app shows a friendly "Taxi DJ isn't connected yet" screen instead of crashing.

## 6. YouTube API access

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project.
2. **APIs & Services → Library → YouTube Data API v3 → Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**.
4. Restrict the key: **API restrictions → YouTube Data API v3**. It is only called from the server, so don't add HTTP-referrer restrictions.
5. Set `YOUTUBE_API_KEY` in `.env.local` and in Vercel.

**Music search.** Passenger search asks the official `search.list` for videos in YouTube's Music category (`videoCategoryId=10`, `regionCode=IE`, `relevanceLanguage=en`, `safeSearch=moderate`, `order=relevance`). The query is sent as typed. Because the category alone doesn't guarantee songs, results are then re-ranked locally (`src/lib/youtube/music-rank.ts`):

- **Pushed up:** official video/audio, lyrics, full song, title track, label and artist channels (" - Topic", VEVO, T-Series, Sony Music…), "Provided to YouTube by" releases, and 2–10 minute durations.
- **Pushed down:** reactions, reviews, interviews, news, trailers, scenes, tutorials, vlogs, gaming, and Shorts (portrait player, `#shorts`, very short).

Nothing is removed, and a word the passenger typed (e.g. "reaction") is never penalised. Results stay normal YouTube videos. Nothing is downloaded, and audio is never separated from the video.

Quota notes: a music search costs about 101 units (`search.list` plus one `videos.list` for durations, categories and player shape). If the Music category returns fewer than 8 videos, a second all-categories search tops it up (about 201 units in total). The default quota is 10,000 units per day. Identical searches are cached on Vercel's CDN for an hour, and each IP is limited to 30 searches per minute (best effort, per server instance).

**All of YouTube.** A **Music / All of YouTube** switch under the search box (passengers and driver) searches every kind of video instead: podcasts, talks, comedy, news and so on (`/api/youtube/search?scope=all`, `searchEverything` in `src/lib/youtube/service.ts`). It's the same official `search.list` without the Music category or music ranking, in YouTube's own relevance order, still limited to videos that may be embedded, with `safeSearch=moderate`; live and upcoming streams are left out. About 101 units per search.

**Driver search history.** On the driver's Add song page, YouTube searches are remembered on that phone (last 15, with the results each found, `src/hooks/useSearchHistory.ts`); tapping one shows its saved results without a new search. The **Recent** tab lists songs from the driver's own rides to add again (`getRecentSongs` in `src/lib/api.ts`).

**Without a key:** search shows "Music search isn't set up on this Taxi DJ yet" and switches to paste-link mode. Pasted links still work: their metadata comes from YouTube's official keyless **oEmbed** endpoint.

Accepted links: `youtube.com/watch?v=…`, `m.youtube.com`, `youtu.be/…`, `/shorts/…`, `/embed/…`, `/live/…`, and `music.youtube.com/watch?v=…`. Links on any other domain are rejected. Playlist-only links are politely declined.

## 6b. Spotify (optional)

Riders and drivers get a **Spotify** tab whenever `YOUTUBE_API_KEY` is set. Spotify picks play through a matching YouTube video, so they work with the in-app player, **Play all in YouTube playlist** and background play. Each card also gets a green **Spotify** button that opens the exact track in the Spotify app.

**Without Spotify keys (default, no Spotify developer account or Premium needed):** riders paste a Spotify **song link** (in Spotify: ⋯ / Share → Copy link). Taxi DJ reads the song title from Spotify's public link preview (oEmbed, `/api/spotify/link`), shows the top YouTube versions (`/api/music/match?list=1`), and the rider picks one. Playlist and album links are politely rejected.

**With Spotify keys (optional):** riders can also *search* Spotify, and picks are matched to YouTube automatically using title, artist and duration (`src/lib/music/match.ts`).
1. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) → **Create app** (Web API). Spotify may require the account to meet its current developer requirements (e.g. Premium).
2. Set `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` (server only) and redeploy.

Each Spotify pick uses one YouTube search (about 100 quota units). Taxi DJ only reads track metadata and shows "Listen on Spotify" links. It never streams Spotify audio.

## 7. Run locally

```bash
npm install
cp .env.example .env.local     # fill in values
npm run dev                    # http://localhost:3000
```

To test with a real phone on the same Wi-Fi, run `npm run dev -- -H 0.0.0.0`, set `NEXT_PUBLIC_SITE_URL=http://<your-LAN-IP>:3000` so the QR code points to your machine, and add that URL to Supabase's redirect URLs.

Checks:

```bash
npm run lint        # ESLint
npm run typecheck   # TypeScript
npm test            # unit tests (YouTube URL parsing)
npm run test:db     # SQL tests (needs local PostgreSQL)
npm run build       # production build
```

## 8. Deploy to Vercel

1. Push the repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the repo. The framework (Next.js) is detected automatically.
3. Add the environment variables from section 5 for **Production** and **Preview**.
   - You can use the **Supabase Vercel integration** to fill in the Supabase variables automatically.
4. Deploy, then add your production domain (e.g. `taxidj.com`) and set `NEXT_PUBLIC_SITE_URL` to it.
5. In Supabase **Authentication → URL Configuration**, set the Site URL and redirect URL to that domain.

## 9. How the passenger QR system works

1. `start_ride()` creates a ride with a random 5-character code. The alphabet leaves out look-alike characters such as `0/O` and `1/I`. Codes are unique, and each driver can have only one active ride.
2. The QR code encodes `NEXT_PUBLIC_SITE_URL/join/<CODE>` and is rendered in the browser as a crisp SVG. The driver can also share or copy the link.
3. The join page calls `get_ride_by_code` (callable without an account). It exposes only the ride's display name and whether it is active, ended or expired.
4. On **JOIN RIDE**, the browser signs in anonymously with Supabase Auth and calls `join_ride(code, nickname)`. The passenger row is tied to that anonymous user ID (`session_identifier`), so refreshing or scanning again resumes the same passenger. The nickname defaults to "Passenger N".
5. `add_song_request` locks the ride row and then checks that the ride is active and not expired, the caller is a passenger of this ride, the video ID is valid, the per-passenger limit (default 10, set by the driver) isn't reached, and the song isn't already waiting or playing. The canonical YouTube URL and thumbnail are built on the server from the validated video ID and never taken from the client.
6. Passengers can remove their own songs that haven't played yet (`passenger_remove_request`), which frees a slot so they can swap in something else. They can also tap **Play again** on a song that has played; this re-requests it and uses one slot.
7. Rides expire automatically after 12 hours if the driver never ends them. Once a ride is ended or expired, the passenger link shows "This Taxi DJ ride has ended." and no more requests are accepted.

## 10. How real-time queue updates work

- The migration adds `rides`, `passengers` and `song_requests` to Supabase's `supabase_realtime` publication.
- `useRide()` subscribes to `postgres_changes` filtered by `ride_id`. Realtime applies RLS to each subscriber, so passengers only receive events for the ride they joined.
- On any change the hook refetches the ride's queue. This keeps ordering and nickname joins consistent. The driver gets a calm **NEW SONG REQUEST** card for newly arrived songs, and passengers see their status badge change (Pending → Queued #N → Playing → Played / Removed).
- Mobile browsers drop WebSockets in the background, so the hook also refetches when the page becomes visible or the network comes back, and runs a 30-second safety poll.

## 11. Playback modes and YouTube limitations (important)

Taxi DJ **never downloads, extracts, proxies, re-streams or stores YouTube audio or video**. It stores only the video ID, the link, and display metadata. Drivers choose how songs play under **Settings → Play music in** (saved per device):

**Taxi DJ player (default).** Uses YouTube's official embedded player ([IFrame Player API](https://developers.google.com/youtube/iframe_api_reference)) inside the app:
- Real **Play / Pause / Stop / Next / Previous**, a seekable progress bar, mute and volume.
- When a song ends, the next queued song starts automatically, and passengers see the status change.
- Music-player layout: the YouTube player is shown as a small square, like album art (256px on the Player tab, 200px when docked). YouTube's API policies require it to stay visible and at least 200×200px, so it is never hidden. An audio-only player isn't possible: separating YouTube audio from video breaks YouTube's terms.
- The player lives in the ride layout, so music keeps playing while switching between Ride, Queue, Player and QR. On other tabs it docks with compact controls.
- The screen is kept awake while music plays (Screen Wake Lock API).
- Limits:
  - **iPhone:** locking the screen or switching apps pauses embedded playback, which is a platform rule. The first song may need one tap on the video itself; after that, Taxi DJ's controls and auto-advance work.
  - **Embedding:** some videos' owners block playback in other apps. Taxi DJ shows "Open in YouTube" and "Skip song" for those.
  - **Volume:** iOS ignores web volume control, so use the phone or car buttons.
- Audio plays through CarPlay/Bluetooth like any other phone audio.

**Background play (YouTube Premium).** Embedded players can't play in the background: Safari blocks YouTube's sign-in cookies inside other sites (so Premium isn't recognised), iOS pauses embeds when the screen locks, and YouTube's API terms reserve background play for YouTube's own apps. For locked-screen, hands-free playback, the Player and Queue tabs have one button, **Play all in YouTube playlist**. It opens the current and queued songs (up to 50) as one temporary YouTube playlist (`youtube.com/watch_videos?video_ids=…`). YouTube then plays them back-to-back itself, in the background and through CarPlay, for Premium members. Taxi DJ can't see YouTube's progress, so tap it again after passengers add songs. The in-app player pauses and stays quiet until you press Play in Taxi DJ again. After the first hand-off, Taxi DJ remembers which songs were sent (`song_requests.sent_to_youtube_at`), and the button changes to **Send N new songs**. Tap it when YouTube finishes the previous batch. Songs stay in the ride's queue for the whole ride, whether waiting, playing or played, until the rider or driver removes them or the ride ends. **Play whole ride playlist** sends every song in the ride, including played ones. YouTube doesn't let other apps add to its "Up next" queue, so each batch starts playing when opened. Each queue card also has **YouTube Music** / **YouTube** buttons to open a single song. (YouTube Music doesn't accept multi-song playlist links, so batches always go to the YouTube app.)

**YouTube app.** Each song opens in the official YouTube / YouTube Music app, which keeps playing with the screen locked. A web app can't control another app, so the driver taps Next in Taxi DJ for each song, and the progress bar is an estimate.

The logic is in `src/components/driver/PlayerProvider.tsx` and `src/lib/playback/`.

## 12. Future native iOS / CarPlay architecture

A native iOS client can reuse this backend without changes:

- **Auth:** Supabase Swift SDK, signing in with email or anonymously just like the web app.
- **Data:** call the same RPCs (`start_ride`, `driver_update_request`, `driver_skip`, `end_ride`, …) and subscribe to the same Realtime channels. All validation and security already lives in Postgres.
- **Playback:** implement a native `PlaybackProvider` that uses only an officially permitted playback integration, reporting `remoteControl`, `progress` and `volume` capabilities. The web player UI already switches on those capabilities.
- **CarPlay:** an audio-app CarPlay template (`CPListTemplate` for Up Next and `CPNowPlayingTemplate`) backed by the same queue. This needs Apple's CarPlay audio entitlement and a playback source that is allowed to run in the background and on CarPlay. Plain web apps can't become CarPlay apps, so this stays a native-only phase.

## PWA

The site includes a web app manifest (`/manifest.webmanifest`), generated PNG icons (including a maskable icon), an Apple touch icon, theme colours and a mobile viewport. Drivers can "Add to Home Screen" for a full-screen app feel. Passengers never need to install anything.

## Safety

The driver UI uses big touch targets, high contrast, minimal text and no flashing animation, and it respects reduced-motion settings. Only interact with the app when it's safe and legal to do so.

## Search engines (SEO)

- **What Google sees:** the home page includes a server-rendered "About Taxi DJ" section (what it is, how it works, features, FAQ). It's hidden once a driver signs in. The section is in `src/components/AboutTaxiDj.tsx`, and the shared title, description and keywords are in `src/lib/site.ts`.
- **Files for search engines:**
  - `/robots.txt` and `/sitemap.xml` come from `src/app/robots.ts` and `src/app/sitemap.ts`.
  - `/opengraph-image` is the link-preview picture.
  - The home page carries WebSite, WebApplication and FAQPage structured data (JSON-LD).
- **What's indexed:** the home page, the guides `/play-music-in-a-taxi` (for passengers) and `/taxi-music-app` (for drivers), `/join` (type a code) and `/driver/help`. Ride, passenger, account and API pages are blocked from crawling, and the passenger join pages are also marked `noindex`.
- **Site address:** set `NEXT_PUBLIC_SITE_URL` (e.g. `https://taxidj.app`) in Vercel. Without it, Vercel's production domain is used.
- **Google Search Console:**
  - A **Domain** property is verified with a DNS TXT record.
  - A **URL prefix** property can use the HTML-tag method: put the tag's `content` value in `GOOGLE_SITE_VERIFICATION` and redeploy.
  - After verifying, submit `https://<your-domain>/sitemap.xml`.

## Permanent car QR card

Menu → **Car QR card** (`/driver/car-qr`) shows a permanent QR code for the driver's car, to print once and stick in the car. It links to `/c/<car code>`:

- **Ride running:** scanning opens that ride's join page. Every ride still gets its own new join code.
- **No ride running:** passengers are asked to say to the driver "Can you start a Taxi DJ ride so I can play my music?". The page checks again every 5 seconds and opens the ride once it starts.
- **Ride ended:** nobody can join it or add songs, even with the page still open. The next ride starts with an empty queue and no passengers.
- **Removing someone:** the ride screen lists **Passengers** with **Remove**. For example, someone who kept a photo of the card but isn't in the car. Their waiting songs are removed, and they can't add songs, see the ride, or rejoin it.
- **Lost card:** **Get a new code** makes the old printed card stop working immediately.

Database: `supabase/migrations/20261001000000_car_qr.sql` (run `npx supabase db push`).

## Local radio

The Player tab has a **Local radio** section for when the queue is empty.

- **Stations:** from [Radio Browser](https://www.radio-browser.info), a free, open directory of internet radio with an official public API.
  - It starts with the most popular stations in the driver's country, which Vercel detects from the connection, so there's no location prompt.
  - **Near me** uses the phone's GPS to show nearby stations first. The driver can also search by station name.
- **Playback:** each station's own public stream plays in a normal audio player. Nothing is downloaded or re-hosted. Only secure (https) streams are listed, because browsers block others.
- **Taking turns with the queue:** when a passenger's song plays, the radio pauses, and it comes back on when the queue runs out. Starting the radio pauses the song player. The radio keeps playing across the ride tabs, with a small "on air" bar.
- **Code:** `src/lib/radio/*` (Radio Browser client), `/api/radio/stations` and `/api/radio/click` (play count, as Radio Browser asks). No API key needed.

Radio Garden has no official embed or public API, so it isn't used.

## Song files from a link (Google Drive, Dropbox, any web address)

Passengers and the driver have a **File link** tab. Paste a share link to a song file, and it joins the same queue as YouTube songs. No keys or setup needed.

- **Google Drive:** a file's share link (`drive.google.com/file/d/…`) is turned into Drive's direct-file address. The file must be shared as "Anyone with the link". Folder links are refused with a message.
- **Dropbox:** share links are switched from the preview page (`dl=0`) to the file itself (`raw=1`).
- **Anything else:** any `https://` link that serves an audio file (MP3, M4A, AAC, WAV, OGG…). The song name is guessed from the file name and can be edited.
- **Playback:** the driver's phone plays the file straight from that address in Taxi DJ's audio player, like the radio, so it keeps playing in the background and with the screen locked, and shows on the lock screen, CarPlay, Android Auto and Bluetooth with play/pause/next. Nothing is uploaded to or stored by Taxi DJ, and no server fetches the file.
- **Checks:** the Add screen tries the link on the phone first and says if it doesn't open as audio (the passenger can still add it). If a file can't play in the car, the player says so and offers to skip.
- **Safety:** only `https` links are accepted, and links to the phone itself or private network addresses (e.g. `192.168.…`, `.local`) are refused, in the app and again in the database (`audio_link_ok`).
- If a YouTube box gets a Drive or Dropbox link, it offers to add it as a song file instead.
- **Code:** `src/lib/audio/link.ts` (link reading, unit-tested), `src/lib/sources.ts`, the `AudioLinkPanel` in `src/components/music/AddSongPanels.tsx`, migration `20261007000000_audio_links.sql`.
- Very large Google Drive files (over about 100 MB) show a virus-scan page instead of the file and won't play. Songs are far smaller than that.

## SoundCloud (optional)

With SoundCloud keys set, passengers and the driver get a **SoundCloud** tab next to Music search. They can search by song or artist, or paste a soundcloud.com link, and add tracks to the same queue as YouTube songs.

- **Playback:** SoundCloud songs play inside Taxi DJ in a normal audio player, like the radio. Because there's no video, they keep playing when the screen is locked or another app is open (where the phone allows it), and they show on the lock screen, CarPlay, Android Auto and Bluetooth with play/pause/next.
- **Mixed queue:** the queue can mix YouTube and SoundCloud songs; auto-play moves from one to the other. SoundCloud songs always play in Taxi DJ (they can't go to the YouTube app).
- **No downloading or re-hosting:** `/api/soundcloud/stream` asks SoundCloud's official API for the track's stream link and redirects the player to it. The audio comes straight from SoundCloud.
- **Only full, playable tracks** are listed. Preview-only (30-second) and blocked tracks are hidden.
- **Attribution:** every result shows the uploader and links back to the track on SoundCloud.
- **Limits:** SoundCloud allows about 15,000 plays a day per app. If that runs out, the tab says so and YouTube still works.
- **Keys:** register an app at [soundcloud.com/you/apps](https://soundcloud.com/you/apps), then set `SOUNDCLOUD_CLIENT_ID` and `SOUNDCLOUD_CLIENT_SECRET` (server only). SoundCloud reviews new apps, and its terms restrict commercial use. Taxi DJ uses it for personal, non-commercial playback.
- **Code:** `src/lib/soundcloud/*`, `/api/soundcloud/search`, `/api/soundcloud/stream`, migration `20261004000000_soundcloud.sql`.

## Push notifications and auto-play

**Notifications:** drivers get a notification when a passenger adds a song, even with Taxi DJ closed or the phone locked. Tapping it opens the ride's queue. On Android, the notification also has a **Play in YouTube Music** button.

- It uses standard Web Push: `public/sw.js`, `src/lib/push/*` and `/api/push/*`.
- iPhone needs iOS 16.4 or later, with Taxi DJ opened from the Home Screen.
- The driver turns notifications on in **Settings → Notifications**, or from the banner on the ride screen.

Setup (Vercel → Settings → Environment Variables, then redeploy):

1. Run `npx web-push generate-vapid-keys`. Set `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` from the output, and optionally `VAPID_SUBJECT=mailto:you@example.com`.
2. Set `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API → `service_role`). It's server-only and never sent to the browser.
3. Run `npx supabase db push` to apply `20261002000000_push_notifications.sql`.

A notification is sent once per song, and only the passenger who just added the song can trigger it.

**Auto-play new songs** (Settings, on by default): when the Taxi DJ player is idle and a song joins the queue, it starts by itself. Taxi DJ must be open on screen. A web app can't start songs inside the YouTube Music app or play YouTube with the phone locked.

## Updating the database without the command line

`supabase/fix-database.sql` brings a Taxi DJ database fully up to date, whatever updates it's missing. It's safe to run any number of times.

1. On GitHub, open `supabase/fix-database.sql` and click **Copy raw file**.
2. In Supabase, open **SQL Editor → New query**, paste, and click **Run**.

It's generated from `supabase/migrations/` by `npm run db:fix-file`. Regenerate it after adding a migration.

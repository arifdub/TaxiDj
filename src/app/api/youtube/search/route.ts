import { NextResponse } from "next/server";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { isYouTubeSearchConfigured, searchEverything, searchMusic, YouTubeError } from "@/lib/youtube/service";

// GET /api/youtube/search?q=blinding+lights[&scope=all]
// Default: music-focused search via the official YouTube Data API (Music
// category + local ranking). scope=all: every kind of video (podcasts,
// talks, …). Runs on the server so the API key stays secret.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const q = params.get("q")?.trim() ?? "";
  const all = params.get("scope") === "all";

  if (!isYouTubeSearchConfigured()) {
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }
  if (q.length < 1 || q.length > 100) {
    return NextResponse.json({ error: "INVALID_QUERY" }, { status: 400 });
  }
  if (!rateLimit(`search:${clientKey(req)}`, 30)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    const results = all ? await searchEverything(q) : await searchMusic(q);
    return NextResponse.json(
      { results },
      // Identical searches are served from Vercel's CDN to save API quota.
      { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } },
    );
  } catch (err) {
    const code = err instanceof YouTubeError ? err.code : "UPSTREAM";
    console.error("YouTube search failed", err);
    return NextResponse.json({ error: code }, { status: code === "QUOTA" ? 503 : 502 });
  }
}

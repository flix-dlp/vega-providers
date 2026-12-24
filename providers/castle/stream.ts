import { ProviderContext, Stream, TextTracks } from "../types";
import {
  CASTLE_BASE,
  CHANNEL,
  CLIENT,
  LANG,
  PLAYBACK_HEADERS,
  PKG,
  castleGetDecrypted,
  castlePostDecrypted,
  extractDataBlock,
} from "./shared";
import { mimeFromSubUrl, normalizeQualityDigits, parseJsonSafe, qualitySortValue } from "../extractors/http";

function hasAdultUrl(u: string): boolean {
  return /\/(?:01_)?erotic\//i.test(String(u || ""));
}

function formatSize(bytes: any): string {
  if (typeof bytes !== "number" || bytes <= 0) return "";
  if (bytes > 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
  return `${Math.round(bytes / 1_000_000)} MB`;
}

function processVideoBlock(raw: any, label: string): Stream[] {
  const out: Stream[] = [];
  const block = extractDataBlock(raw);
  const mainUrl = String(block.videoUrl || "");
  if (!mainUrl) return out;

  const subtitles: TextTracks = [];
  if (Array.isArray(block.subtitles)) {
    for (const s of block.subtitles) {
      if (!s || !s.url) continue;
      const uri = String(s.url);
      subtitles.push({
        title: String(s.title || s.abbreviate || "Subtitle"),
        language: String(s.abbreviate || "en"),
        type: mimeFromSubUrl(uri),
        uri,
      });
    }
  }

  const videos = Array.isArray(block.videos) && block.videos.length > 0 ? block.videos : [null];
  for (const v of videos) {
    const streamUrl = String(v?.url || mainUrl);
    if (!streamUrl || hasAdultUrl(streamUrl)) continue;
    const isHls = /\.m3u8(?:$|[?#])/i.test(streamUrl);
    const quality = normalizeQualityDigits(v?.resolutionDescription || v?.resolution || "720");
    const size = formatSize(v?.size ?? block.size);
    const serverName = `Castle ${label}${size ? ` (${size})` : ""}`.trim();
    out.push({
      server: serverName,
      link: streamUrl,
      type: isHls ? "m3u8" : "mp4",
      quality,
      headers: PLAYBACK_HEADERS,
      subtitles: subtitles.length > 0 ? subtitles : undefined,
    });
  }
  return out;
}

async function fetchVideo(
  movieId: string,
  episodeId: string,
  languageId: string | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const url = `${CASTLE_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=${CLIENT}&packageName=${PKG}&channel=${CHANNEL}&lang=${LANG}`;
  const body: Record<string, string> = {
    mode: "1",
    appMarket: "GuanWang",
    clientType: CLIENT,
    woolUser: "false",
    apkSignKey: "ED0955EB04E67A1D9F3305B95454FED485261475",
    androidVersion: "13",
    movieId: String(movieId),
    episodeId: String(episodeId),
    isNewUser: "true",
    resolution: "2",
    packageName: PKG,
  };
  if (languageId) body.languageId = String(languageId);
  return castlePostDecrypted(url, body, providerContext, signal);
}

export const getStream = async function ({
  link,
  signal,
  providerContext,
  isDownload,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  try {
    let parsed = parseJsonSafe(link);
    let movieId = parsed?.movieId ? String(parsed.movieId) : String(link || "").trim();
    let episodeId = parsed?.episodeId ? String(parsed.episodeId) : "";
    let tracks: { id: string; name: string }[] = Array.isArray(parsed?.tracks) ? parsed.tracks : [];

    if (!episodeId && movieId) {
      const detUrl =
        `${CASTLE_BASE}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}` +
        `&lang=${LANG}&movieId=${encodeURIComponent(movieId)}&packageName=${PKG}`;
      const detDec = await castleGetDecrypted(detUrl, providerContext, signal);
      const ep = extractDataBlock(detDec).episodes?.[0];
      if (!ep || !ep.id) return [];
      episodeId = String(ep.id);
      tracks = Array.isArray(ep.tracks)
        ? ep.tracks
            .filter((t: any) => t && t.existIndividualVideo && t.languageId)
            .map((t: any) => ({
              id: String(t.languageId),
              name: String(t.languageName || t.abbreviate || "Audio"),
            }))
        : [];
    }

    let streams: Stream[] = [];
    if (tracks.length > 0) {
      const results = await Promise.all(
        tracks.map((t) =>
          fetchVideo(movieId, episodeId, t.id, providerContext, signal)
            .then((r) => processVideoBlock(r, `[${t.name}]`))
            .catch(() => [] as Stream[])
        )
      );
      for (const list of results) streams.push(...list);
    }

    if (streams.length === 0) {
      const sharedRes = await fetchVideo(movieId, episodeId, undefined, providerContext, signal);
      streams = processVideoBlock(sharedRes, "[Multi]");
    }

    // Dedup by URL
    const seen: Record<string, boolean> = {};
    const deduped = streams.filter((s) => {
      if (!s.link || seen[s.link]) return false;
      seen[s.link] = true;
      return true;
    });

    deduped.sort((a, b) => {
      if (isDownload) {
        const aMp4 = a.type === "mp4" ? 1 : 0;
        const bMp4 = b.type === "mp4" ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
      } else {
        const aHls = a.type === "m3u8" ? 1 : 0;
        const bHls = b.type === "m3u8" ? 1 : 0;
        if (aHls !== bHls) return bHls - aHls;
      }
      return qualitySortValue(b.quality) - qualitySortValue(a.quality);
    });

    return deduped;
  } catch (err) {
    console.error("[Castle] getStream error:", err);
    return [];
  }
};

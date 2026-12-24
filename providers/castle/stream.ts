import { ProviderContext, Stream, TextTracks } from "../types";
import {
  CASTLE_BASE,
  CHANNEL,
  CLIENT,
  LANG,
  PLAYBACK_HEADERS,
  PKG,
  castlePostDecrypted,
  extractDataBlock,
  getCastleDetail,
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

function langPriority(label: string): number {
  const l = label.toLowerCase();
  if (l.includes("hindi")) return 100;
  if (l.includes("dual") || l.includes("multi")) return 90;
  if (l.includes("english")) return 80;
  if (l.includes("tamil")) return 60;
  if (l.includes("telugu")) return 55;
  return 20;
}

function processVideoBlock(raw: any, langLabel: string): (Stream & { _lp: number })[] {
  const out: (Stream & { _lp: number })[] = [];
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
    const tags = [langLabel, `${quality}p`, isHls ? "HLS" : "MP4"];
    if (size) tags.push(size);
    out.push({
      server: `Castle [${langLabel}]${size ? ` (${size})` : ""}`,
      link: streamUrl,
      type: isHls ? "m3u8" : "mp4",
      quality,
      tag: langLabel,
      tags,
      headers: PLAYBACK_HEADERS,
      subtitles: subtitles.length > 0 ? subtitles : undefined,
      _lp: langPriority(langLabel),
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
    const parsed = parseJsonSafe(link);
    const movieId = parsed?.movieId ? String(parsed.movieId) : String(link || "").trim();
    let episodeId = parsed?.episodeId ? String(parsed.episodeId) : "";
    let tracks: { id: string; name: string }[] = Array.isArray(parsed?.tracks) ? parsed.tracks : [];

    if (!episodeId && movieId) {
      const det = await getCastleDetail(movieId, providerContext, signal);
      const ep = det?.episodes?.[0];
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

    let streams: (Stream & { _lp: number })[] = [];
    if (tracks.length > 0) {
      // Query top 4 prioritized language tracks in parallel so Hindi/English return instantly
      const orderedTracks = tracks
        .slice()
        .sort((a, b) => langPriority(b.name) - langPriority(a.name))
        .slice(0, 4);
      const results = await Promise.all(
        orderedTracks.map((t) =>
          fetchVideo(movieId, episodeId, t.id, providerContext, signal)
            .then((r) => processVideoBlock(r, t.name))
            .catch(() => [] as (Stream & { _lp: number })[])
        )
      );
      for (const list of results) streams.push(...list);
    }

    if (streams.length === 0) {
      const sharedRes = await fetchVideo(movieId, episodeId, undefined, providerContext, signal);
      streams = processVideoBlock(sharedRes, "Multi");
    }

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
      const qDiff = qualitySortValue(b.quality) - qualitySortValue(a.quality);
      if (qDiff !== 0) return qDiff;
      return b._lp - a._lp;
    });

    return deduped.map(({ _lp, ...rest }) => rest);
  } catch (err) {
    console.error("[Castle] getStream error:", err);
    return [];
  }
};

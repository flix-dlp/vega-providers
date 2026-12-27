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

function isSignedUrl(u: string): boolean {
  return /(?:Signature|KeyName|Expires)=/i.test(String(u || ""));
}

function detectQualityFromUrl(u: string, fallback: string): string {
  const s = String(u || "");
  if (/\/(?:2160|4k)\//i.test(s)) return "2160";
  if (/\/1080\//i.test(s)) return "1080";
  if (/\/720\//i.test(s)) return "720";
  if (/\/480\//i.test(s)) return "480";
  if (/\/360\//i.test(s)) return "360";
  return fallback;
}

function qualityFromResolutionCode(resCode: number): string {
  if (resCode === 1) return "480";
  if (resCode === 2) return "720";
  if (resCode === 3) return "1080";
  if (resCode === 4) return "2160";
  return "720";
}

function resolutionCodeFromQuality(qDigits: string): number {
  if (qDigits === "480") return 1;
  if (qDigits === "720") return 2;
  if (qDigits === "1080") return 3;
  if (qDigits === "2160") return 4;
  return 0;
}

function extractSubtitles(block: any): TextTracks {
  const subtitles: TextTracks = [];
  if (Array.isArray(block?.subtitles)) {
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
  return subtitles;
}

function findSizeForQuality(videos: any[], qDigits: string, fallback: any): any {
  const targetCode = resolutionCodeFromQuality(qDigits);
  for (const v of videos) {
    if (!v) continue;
    const vQ = normalizeQualityDigits(v.resolutionDescription || qualityFromResolutionCode(Number(v.resolution)));
    if ((targetCode && Number(v.resolution) === targetCode) || vQ === qDigits) {
      if (typeof v.size === "number" && v.size > 0) return v.size;
    }
  }
  return fallback;
}

function buildStreamEntry(
  streamUrl: string,
  qualityDigits: string,
  sizeBytes: any,
  isPreview: boolean,
  langLabel: string,
  subtitles: TextTracks
): (Stream & { _lp: number }) | null {
  if (!streamUrl || hasAdultUrl(streamUrl)) return null;
  const isHls = /\.m3u8(?:$|[?#])/i.test(streamUrl);
  const size = formatSize(sizeBytes);
  const tags = [langLabel, `${qualityDigits}p`, isHls ? "HLS" : "MP4"];
  if (isPreview) tags.push("Preview");
  if (size) tags.push(size);
  return {
    server: `Castle [${langLabel}]${isPreview ? " [Preview]" : ""}${size ? ` (${size})` : ""}`,
    link: streamUrl,
    type: isHls ? "m3u8" : "mp4",
    quality: qualityDigits,
    tag: langLabel,
    tags,
    headers: PLAYBACK_HEADERS,
    subtitles: subtitles.length > 0 ? subtitles : undefined,
    _lp: langPriority(langLabel),
  };
}

function processVideoBlock(raw: any, langLabel: string, requestedRes = 2): (Stream & { _lp: number })[] {
  const out: (Stream & { _lp: number })[] = [];
  const block = extractDataBlock(raw);
  if (!block || block.permissionDenied) return out;
  const mainUrl = String(block.videoUrl || "");
  if (!mainUrl || hasAdultUrl(mainUrl)) return out;

  const subtitles = extractSubtitles(block);
  const isPreview = Boolean(block.isPreview || /index_preview/i.test(mainUrl));
  const videos = Array.isArray(block.videos) ? block.videos : [];
  const hasPerItemUrls = videos.some((v: any) => Boolean(v && v.url));

  if (hasPerItemUrls) {
    for (const v of videos) {
      if (!v || !v.url) continue;
      const quality = normalizeQualityDigits(v.resolutionDescription || qualityFromResolutionCode(Number(v.resolution)));
      const entry = buildStreamEntry(String(v.url), quality, v.size ?? block.size, isPreview, langLabel, subtitles);
      if (entry) out.push(entry);
    }
    return out;
  }

  // Castle getVideo2 returns metadata-only `videos` entries (no `.url`).
  // Emit only the actual URL returned so we never label 720p as 1080p/480p.
  const actualQuality = detectQualityFromUrl(mainUrl, qualityFromResolutionCode(requestedRes));
  const entry = buildStreamEntry(
    mainUrl,
    actualQuality,
    findSizeForQuality(videos, actualQuality, block.size),
    isPreview,
    langLabel,
    subtitles
  );
  if (entry) out.push(entry);
  return out;
}

async function probeHeadOk(
  url: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    const res = await providerContext.axios.head(url, {
      headers: { "User-Agent": PLAYBACK_HEADERS["User-Agent"] },
      timeout: 3500,
      signal,
    });
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}

async function fetchVideo(
  movieId: string,
  episodeId: string,
  languageId: string | undefined,
  resolution: number,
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
    resolution: String(resolution || 2),
    packageName: PKG,
  };
  if (languageId) body.languageId = String(languageId);
  return castlePostDecrypted(url, body, providerContext, signal);
}

async function resolveTrackStreams(
  movieId: string,
  episodeId: string,
  languageId: string | undefined,
  langLabel: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<(Stream & { _lp: number })[]> {
  const baseRes = await fetchVideo(movieId, episodeId, languageId, 2, providerContext, signal);
  const block = extractDataBlock(baseRes);
  if (!block || block.permissionDenied || !block.videoUrl || hasAdultUrl(String(block.videoUrl))) {
    return [];
  }

  const baseUrl = String(block.videoUrl);
  const videos = Array.isArray(block.videos) ? block.videos : [];
  if (videos.some((v: any) => Boolean(v && v.url))) {
    return processVideoBlock(baseRes, langLabel, 2);
  }

  const subtitles = extractSubtitles(block);
  const isPreview = Boolean(block.isPreview || /index_preview/i.test(baseUrl));
  const collected = processVideoBlock(baseRes, langLabel, 2);
  const have = new Set(collected.map((s) => s.quality));

  const extraTasks: Promise<(Stream & { _lp: number })[]>[] = [];
  if (videos.some((v: any) => v && Number(v.resolution) === 1 && !v.premiumProPermission) && !have.has("480")) {
    extraTasks.push(
      fetchVideo(movieId, episodeId, languageId, 1, providerContext, signal)
        .then((r) => processVideoBlock(r, langLabel, 1))
        .catch(() => [] as (Stream & { _lp: number })[])
    );
  }
  if (videos.some((v: any) => v && Number(v.resolution) === 3 && !v.premiumProPermission) && !have.has("1080")) {
    extraTasks.push(
      fetchVideo(movieId, episodeId, languageId, 3, providerContext, signal)
        .then((r) => processVideoBlock(r, langLabel, 3))
        .catch(() => [] as (Stream & { _lp: number })[])
    );
  }

  const extraLists = await Promise.all(extraTasks);
  for (const list of extraLists) {
    for (const s of list) {
      collected.push(s);
      have.add(s.quality);
    }
  }

  // AnyFilm signed-URL guard: NEVER rewrite /720/ on signed CDN URLs (403 Error 98).
  if (!isSignedUrl(baseUrl) && baseUrl.includes("/720/")) {
    if (!have.has("1080")) {
      const u1080 = baseUrl.replace("/720/", "/1080/");
      if (await probeHeadOk(u1080, providerContext, signal)) {
        const entry1080 = buildStreamEntry(
          u1080,
          "1080",
          findSizeForQuality(videos, "1080", null),
          isPreview,
          langLabel,
          subtitles
        );
        if (entry1080) collected.push(entry1080);
      }
    }
    if (!have.has("480")) {
      const u480 = baseUrl.replace("/720/", "/480/");
      const entry480 = buildStreamEntry(
        u480,
        "480",
        findSizeForQuality(videos, "480", null),
        isPreview,
        langLabel,
        subtitles
      );
      if (entry480) collected.push(entry480);
    }
  }

  return collected;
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
          resolveTrackStreams(movieId, episodeId, t.id, t.name, providerContext, signal)
            .catch(() => [] as (Stream & { _lp: number })[])
        )
      );
      for (const list of results) streams.push(...list);
    }

    if (streams.length === 0) {
      streams = await resolveTrackStreams(movieId, episodeId, undefined, "Multi", providerContext, signal);
    }

    const byBase = new Map<string, Stream & { _lp: number }>();
    const deduped: (Stream & { _lp: number })[] = [];
    for (const s of streams) {
      if (!s.link) continue;
      const baseKey = `${s.link.split("?")[0]}|${s.quality || ""}`;
      const existing = byBase.get(baseKey);
      if (!existing) {
        byBase.set(baseKey, s);
        deduped.push(s);
      } else if (s.tag && existing.tag && !existing.tag.includes(s.tag)) {
        const mergedTag = `${existing.tag} / ${s.tag}`;
        existing.server = existing.server.replace(`Castle [${existing.tag}]`, `Castle [${mergedTag}]`);
        existing.tag = mergedTag;
        if (Array.isArray(existing.tags) && !existing.tags.includes(s.tag)) {
          existing.tags.unshift(s.tag);
        }
      }
    }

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

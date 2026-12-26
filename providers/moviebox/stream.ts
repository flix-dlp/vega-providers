import { ProviderContext, Stream, TextTracks } from "../types";
import { throwProviderError } from "../providerErrors";
import {
  absoluteUrl,
  decodeLink,
  getProviderBaseUrl,
  parseNuxtDetail,
} from "./utils";
import { fetchPlayV2 } from "./playCrypto";
import {
  baseMediaUrl,
  fetchTvBffFallback,
  getDetailH5,
  H5_API_BASE,
  isUsableMovieBoxStream,
} from "./webApi";

type PlayStream = {
  format?: string;
  id?: string;
  url?: string;
  resolutions?: string;
  vipLocked?: boolean;
  drm?: any;
  duration?: number;
  signCookie?: string;
  signHeaderKey?: string;
  isSameUrlMultiRes?: boolean;
};

// DASH sources carry a per-stream token the website player adds as a request
// header (e.g. X-MB-Token) on every manifest and segment request.
function sourceHeaders(
  source: PlayStream,
  base: Record<string, string>,
): Record<string, string> {
  const key = source.signHeaderKey;
  if (!key || !source.signCookie) return base;
  if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(key)) return base;
  return { ...base, [key]: source.signCookie };
}

type Caption = {
  lan?: string;
  lanName?: string;
  url?: string;
};

const defaultUserAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const requestHeaders = {
  // This provider uses the public anonymous API, not a saved website session.
  // An explicit empty token overrides that cookie in the app's author jar.
  Cookie: "token=",
  Accept: "application/json",
  "User-Agent": defaultUserAgent,
  "x-client-info": JSON.stringify({ timezone: "Asia/Colombo" }),
  "x-source": "",
};

function getQuality(resolutions?: string): Stream["quality"] {
  const values = (resolutions || "")
    .split(",")
    .map(Number)
    .filter((value) => [360, 480, 720, 1080, 2160].includes(value));
  const quality = Math.max(...values);
  return Number.isFinite(quality)
    ? (String(quality) as Stream["quality"])
    : undefined;
}

function getStreamType(format?: string, url?: string): string {
  const normalized = format?.toUpperCase();
  if (normalized === "HLS" || normalized === "M3U8") return "m3u8";
  if (normalized === "DASH" || normalized === "MPD") return "mpd";
  if (url) {
    const cleanUrl = url.split("?")[0].toLowerCase();
    if (cleanUrl.endsWith(".m3u8")) return "m3u8";
    if (cleanUrl.endsWith(".mpd")) return "mpd";
  }
  return "mp4";
}

function mapCaptions(captions: Caption[]): TextTracks {
  return captions
    .filter((caption) => Boolean(caption.url))
    .map((caption) => ({
      title: caption.lanName || caption.lan || "Subtitle",
      language: caption.lan || "und",
      type: caption.url?.includes(".vtt")
        ? ("text/vtt" as const)
        : ("application/x-subrip" as const),
      uri: caption.url || "",
    }));
}

async function getCaptionsFromBase(
  apiBase: string,
  playback: ReturnType<typeof decodeLink>,
  stream: PlayStream,
  referer: string,
  userAgent: string,
  providerContext?: ProviderContext,
  signal?: AbortSignal,
): Promise<TextTracks> {
  const qs = [
    `format=${encodeURIComponent(stream.format || "")}`,
    `id=${encodeURIComponent(stream.id || "")}`,
    `subjectId=${encodeURIComponent(playback.subjectId)}`,
    `detailPath=${encodeURIComponent(playback.detailPath)}`,
  ].join("&");
  const url = absoluteUrl(
    apiBase,
    `/wefeed-h5api-bff/subject/caption?${qs}`,
  );
  const headers = { ...requestHeaders, "User-Agent": userAgent, Referer: referer };

  if (providerContext?.axios) {
    const res = await providerContext.axios.get(url, {
      headers,
      signal,
      timeout: 10000,
      validateStatus: () => true,
    });
    if (res.status >= 200 && res.status < 300) {
      const parsed = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
      return mapCaptions(parsed?.data?.captions || []);
    }
    return [];
  }

  const response = await fetch(url, { headers, signal });
  if (!response.ok) return [];

  const data = await response.json();
  return mapCaptions(data?.data?.captions || []);
}

async function getCaptions(
  baseUrl: string,
  playback: ReturnType<typeof decodeLink>,
  stream: PlayStream,
  referer: string,
  userAgent: string = defaultUserAgent,
  providerContext?: ProviderContext,
  signal?: AbortSignal,
): Promise<TextTracks> {
  try {
    if (!stream.id || !stream.format) return [];
    const primary = await getCaptionsFromBase(
      baseUrl,
      playback,
      stream,
      referer,
      userAgent,
      providerContext,
      signal,
    );
    if (primary.length > 0 || baseUrl === H5_API_BASE) return primary;
    return await getCaptionsFromBase(
      H5_API_BASE,
      playback,
      stream,
      referer,
      userAgent,
      providerContext,
      signal,
    );
  } catch {
    return [];
  }
}

function hasPlayableStreams(result: any, isSeries = false): boolean {
  if (!result || result.noContent || result.code !== 0 || result.data?.hasResource === false) {
    return false;
  }
  const sources = [
    ...(result.data?.streams || []),
    ...(result.data?.hls || []),
    ...(result.data?.dash || []),
  ] as PlayStream[];
  return sources.some((s) => isUsableMovieBoxStream(s, isSeries));
}

class MovieBoxPlaybackLimitError extends Error {}

function checkPlaybackLimit(result: any): void {
  if (result?.data?.limited && !hasPlayableStreams(result)) {
    throw new MovieBoxPlaybackLimitError(
      "MovieBox is limiting playback for this session. Please try again later.",
    );
  }
}

async function fetchPlayData(
  apiBase: string,
  params: Array<[string, string]>,
  refererUrl: string,
  ua: string,
  providerContext?: ProviderContext,
  signal?: AbortSignal,
): Promise<any | null> {
  const headers = {
    ...requestHeaders,
    "User-Agent": ua,
    Referer: refererUrl,
    Origin: apiBase,
    "X-Request-Lang": "en",
  };
  try {
    const { status, data: json } = await fetchPlayV2(
      apiBase,
      params,
      headers,
      providerContext,
      signal,
    );
    if (status === 429) {
      throw new MovieBoxPlaybackLimitError(
        "MovieBox is temporarily rate limiting playback. Please try again later.",
      );
    }
    if (status === 406) return { noContent: true };
    if (status < 200 || status >= 300) {
      console.warn(`[movieBoxWeb] Play V2 API HTTP ${status} for ${apiBase}`);
      return null;
    }
    checkPlaybackLimit(json);
    if (json?.code === 406 || json?.message?.includes("find no content")) {
      return { noContent: true };
    }
    return json;
  } catch (err: any) {
    if (err instanceof MovieBoxPlaybackLimitError) throw err;
    console.warn(`[movieBoxWeb] Play V2 API fetch error:`, err?.message || err);
    return null;
  }
}

export const getStream = async function ({
  link,
  type,
  signal,
  providerContext,
  isDownload,
}: {
  link: string;
  type?: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  try {
    const playback = decodeLink(link);
    const baseUrl = await getProviderBaseUrl();
    const userAgent =
      providerContext?.commonHeaders?.["User-Agent"] || defaultUserAgent;
    const streamHeaders = {
      Referer: `${baseUrl}/`,
      Origin: baseUrl,
      "User-Agent": userAgent,
    };

    if (!playback.subjectId && playback.detailPath) {
      try {
        const jsonDetail = await getDetailH5(playback.detailPath, undefined, {
          userAgent,
          providerContext,
          signal,
        });
        if (jsonDetail?.subject?.subjectId) {
          playback.subjectId = jsonDetail.subject.subjectId;
          if (!playback.fallbackSubjectId) {
            playback.fallbackSubjectId = jsonDetail.subject.subjectId;
          }
        }
      } catch {}
    }

    if (!playback.subjectId && playback.detailPath) {
      try {
        const detailUrl = absoluteUrl(baseUrl, `/moviesDetail/${playback.detailPath}`);
        const res = await providerContext.axios.get(detailUrl, {
          headers: {
            Cookie: "token=",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            Referer: `${baseUrl}/`,
            "User-Agent": userAgent,
          },
          timeout: 12000,
          validateStatus: () => true,
        });
        if (res.status >= 200 && res.status < 300) {
          const html = typeof res.data === "string" ? res.data : String(res.data || "");
          const detail = parseNuxtDetail(html, providerContext.cheerio);
          if (detail?.subject?.subjectId) {
            playback.subjectId = detail.subject.subjectId;
            if (!playback.fallbackSubjectId) {
              playback.fallbackSubjectId = detail.subject.subjectId;
            }
          }
        }
      } catch (e: any) {
        console.warn("[movieBoxWeb] Failed to resolve missing subjectId:", e?.message || e);
      }
    }

    const isSeries = Boolean(
      (playback.season !== undefined && playback.season > 0) ||
      (playback.seasons && playback.seasons.some((s) => (s.se || 0) > 0))
    );

    const seasonNumber =
      playback.season !== undefined
        ? playback.season
        : (playback.seasons?.find((s) => (s.se || 0) > 0)?.se || 1);

    const episodeNumber =
      playback.episode !== undefined
        ? playback.episode
        : 1;

    const toQuery = (pairs: Array<[string, string]>) =>
      pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");

    const watchParams: Array<[string, string]> = [
      ["id", playback.subjectId],
      ["type", "/movie/detail"],
      ["detailSe", isSeries && seasonNumber > 0 ? String(seasonNumber) : ""],
      ["detailEp", isSeries && episodeNumber > 0 ? String(episodeNumber) : ""],
      ["lang", "en"],
    ];
    const referer = absoluteUrl(
      baseUrl,
      `/movies/${playback.detailPath}?${toQuery(watchParams)}`,
    );
    const playParams: Array<[string, string]> = [
      ["subjectId", playback.subjectId],
      ["detailPath", playback.detailPath],
    ];
    if (isSeries && seasonNumber > 0) {
      playParams.push(["se", String(seasonNumber)]);
      playParams.push(["ep", String(episodeNumber)]);
    }

    let limitError: MovieBoxPlaybackLimitError | null = null;
    let playResult: any = null;
    try {
      playResult = await fetchPlayData(
        baseUrl,
        playParams,
        referer,
        userAgent,
        providerContext,
        signal,
      );
    } catch (err) {
      if (err instanceof MovieBoxPlaybackLimitError) limitError = err;
      else throw err;
    }

    if (!hasPlayableStreams(playResult, isSeries) && baseUrl !== H5_API_BASE) {
      try {
        const h5Result = await fetchPlayData(
          H5_API_BASE,
          playParams,
          referer,
          userAgent,
          providerContext,
          signal,
        );
        if (hasPlayableStreams(h5Result, isSeries)) {
          playResult = h5Result;
        }
      } catch (err) {
        if (err instanceof MovieBoxPlaybackLimitError) limitError = limitError || err;
        else throw err;
      }
    }

    // If no playable streams found and fallback subjectId/detailPath is available, try fallback
    if (
      !hasPlayableStreams(playResult, isSeries) &&
      (playback.fallbackSubjectId || playback.fallbackDetailPath)
    ) {
      const fbSubjectId = playback.fallbackSubjectId || playback.subjectId;
      const fbDetailPath = playback.fallbackDetailPath || playback.detailPath;
      const fbParams: Array<[string, string]> = [
        ["subjectId", fbSubjectId],
        ["detailPath", fbDetailPath],
      ];
      if (isSeries && seasonNumber > 0) {
        fbParams.push(["se", String(seasonNumber)]);
        fbParams.push(["ep", String(episodeNumber)]);
      }
      const fbWatchParams: Array<[string, string]> = [
        ["id", fbSubjectId],
        ["type", "/movie/detail"],
        ["detailSe", isSeries && seasonNumber > 0 ? String(seasonNumber) : ""],
        ["detailEp", isSeries && episodeNumber > 0 ? String(episodeNumber) : ""],
        ["lang", "en"],
      ];
      const fbReferer = absoluteUrl(
        baseUrl,
        `/movies/${fbDetailPath}?${toQuery(fbWatchParams)}`,
      );
      try {
        let fbResult = await fetchPlayData(
          baseUrl,
          fbParams,
          fbReferer,
          userAgent,
          providerContext,
          signal,
        );
        if (!hasPlayableStreams(fbResult, isSeries) && baseUrl !== H5_API_BASE) {
          const fbH5 = await fetchPlayData(
            H5_API_BASE,
            fbParams,
            fbReferer,
            userAgent,
            providerContext,
            signal,
          );
          if (hasPlayableStreams(fbH5, isSeries)) fbResult = fbH5;
        }
        if (hasPlayableStreams(fbResult, isSeries)) {
          playResult = fbResult;
        }
      } catch (err) {
        if (err instanceof MovieBoxPlaybackLimitError) limitError = limitError || err;
        else throw err;
      }
    }

    // If still no playable streams, try without se/ep
    if (!hasPlayableStreams(playResult, isSeries)) {
      const cleanParams: Array<[string, string]> = [
        ["subjectId", playback.subjectId],
        ["detailPath", playback.detailPath],
      ];
      try {
        const cleanResult = await fetchPlayData(
          baseUrl,
          cleanParams,
          referer,
          userAgent,
          providerContext,
          signal,
        );
        if (hasPlayableStreams(cleanResult, isSeries)) {
          playResult = cleanResult;
        }
      } catch (err) {
        if (err instanceof MovieBoxPlaybackLimitError) limitError = limitError || err;
        else throw err;
      }
    }

    let availableSources: PlayStream[] = [];
    if (hasPlayableStreams(playResult, isSeries)) {
      const playData = playResult.data;
      const sources = [
        ...(playData.streams || []),
        ...(playData.hls || []),
        ...(playData.dash || []),
      ] as PlayStream[];
      const seenBase = new Set<string>();
      for (const source of sources) {
        if (!isUsableMovieBoxStream(source, isSeries)) continue;
        const base = baseMediaUrl(source.url || "");
        if (!base || seenBase.has(base)) continue;
        seenBase.add(base);
        availableSources.push(source);
      }
    }

    // Last-resort TV BFF fallback when play/v2 fails or only returns previews/trap clips
    if (!availableSources.length) {
      const tvSources = await fetchTvBffFallback(
        playback.subjectId,
        seasonNumber,
        episodeNumber,
        isSeries,
        providerContext,
        signal,
      );
      if (!tvSources.length && playback.fallbackSubjectId && playback.fallbackSubjectId !== playback.subjectId) {
        const fbTv = await fetchTvBffFallback(
          playback.fallbackSubjectId,
          seasonNumber,
          episodeNumber,
          isSeries,
          providerContext,
          signal,
        );
        availableSources.push(...fbTv);
      } else {
        availableSources.push(...tvSources);
      }
    }

    if (!availableSources.length) {
      if (limitError) throw limitError;
      console.warn("[movieBoxWeb] No playable resource found for:", playback.detailPath);
      return [];
    }

    console.log("MovieBox Web stream sources", availableSources);
    const streams = await Promise.all(
      availableSources.map(async (source) => ({
        server:
          `${playback.language} ${source.isSameUrlMultiRes ? "Auto" : (source.resolutions || source.format || "")}`.trim(),
        link: source.url || "",
        type: getStreamType(source.format, source.url),
        quality: source.isSameUrlMultiRes ? undefined : getQuality(source.resolutions),
        subtitles: await getCaptions(
          baseUrl,
          playback,
          source,
          referer,
          userAgent,
          providerContext,
          signal,
        ),
        headers: sourceHeaders(source, streamHeaders),
      })),
    );
    streams.sort((a, b) => {
      const aMp4 = a.type === "mp4" ? 1 : 0;
      const bMp4 = b.type === "mp4" ? 1 : 0;
      if (aMp4 !== bMp4) return bMp4 - aMp4;
      return (Number(b.quality) || 0) - (Number(a.quality) || 0);
    });
    if (isDownload) {
      const [preferred, subtitlePreference] = await Promise.all([
        providerContext.kvStore?.get<string>("downloadQuality"),
        providerContext.kvStore?.get<string>("downloadSubtitle"),
      ]);
      const normalizeLanguage = (value: string) => value.trim().toLowerCase().replace(/_/g, "-");
      const language = normalizeLanguage(subtitlePreference || "");
      if (language) {
        for (const { subtitles } of streams) {
          let index = subtitles.findIndex(track =>
            normalizeLanguage(track.language) === language || normalizeLanguage(track.title) === language,
          );
          if (index < 0) {
            index = subtitles.findIndex(track => normalizeLanguage(track.language).startsWith(language + "-"));
          }
          if (index > 0) subtitles.unshift(...subtitles.splice(index, 1));
        }
      }
      const target = preferred === "highest" || !preferred ? 0 : Number(preferred);
      streams.sort((a, b) => {
        const qa = Number(a.quality) || 0;
        const qb = Number(b.quality) || 0;
        if (!qa || !qb) return Number(Boolean(qb)) - Number(Boolean(qa));
        return target > 0
          ? Math.abs(qa - target) - Math.abs(qb - target) || qb - qa
          : qb - qa;
      });
    }
    return streams;
  } catch (error) {
    throwProviderError("MovieBox Web", "stream", error);
  }
};

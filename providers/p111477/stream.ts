import { ProviderContext, Stream, TextTracks } from "../types";
import { ADDON_STREAM, IDX_BASE, SUB_ADDON_BASE, UA, makeAddonCfg } from "./shared";
import { mimeFromSubUrl, normalizeQualityDigits, parseJsonSafe, qualitySortValue } from "../extractors/http";

const SEARCH_PLAN: { sort: string | null; limit: number }[] = [
  { sort: null, limit: 6 },
  { sort: "file-asc", limit: 4 },
  { sort: "file-desc", limit: 4 },
];

function episodeMatch(name: string, season: number, episode: number): boolean {
  const m = String(name || "").match(/S(\d+)E(\d+)/i);
  if (m) return parseInt(m[1], 10) === season && parseInt(m[2], 10) === episode;
  const m2 = String(name || "").match(/(?:^|[^A-Za-z0-9])E(\d{1,2})(?:[^0-9]|$)/);
  if (m2) return parseInt(m2[1], 10) === episode;
  return false;
}

function codecRank(name: string): number {
  if (/x264|avc|h\.?264/i.test(name)) return 0;
  if (/x265|hevc|h\.?265/i.test(name)) return 2;
  if (/av1/i.test(name)) return 3;
  return 1;
}

async function fetchImdbSubs(
  imdbId: string,
  isSeries: boolean,
  season: number,
  episode: number,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<TextTracks> {
  try {
    const path = isSeries
      ? `/subtitles/series/${encodeURIComponent(imdbId)}:${season}:${episode}.json`
      : `/subtitles/movie/${encodeURIComponent(imdbId)}.json`;
    const res = await providerContext.axios.get(`${SUB_ADDON_BASE}${path}`, {
      headers: { "User-Agent": UA },
      timeout: 4500,
      signal,
      validateStatus: () => true,
    });
    const list = parseJsonSafe(res.data)?.subtitles || [];
    const out: TextTracks = [];
    for (const s of list) {
      if (!s || !s.url || !String(s.url).startsWith("https://")) continue;
      out.push({
        title: String(s.movieReleaseName || s.subtitleFileName || s.lang || "English").slice(0, 48),
        language: String(s.lang || "en"),
        type: mimeFromSubUrl(String(s.url)),
        uri: String(s.url),
      });
      if (out.length >= 6) break;
    }
    return out;
  } catch {
    return [];
  }
}

export const getStream = async function ({
  link,
  signal,
  providerContext,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  try {
    const parts = String(link || "").split("|");
    const isSeries = parts[0] === "series";
    const imdbId = parts[1] || parts[0];
    const season = parseInt(parts[2] || "1", 10) || 1;
    const episode = parseInt(parts[3] || "1", 10) || 1;
    if (!/^tt\d+$/i.test(imdbId)) return [];

    const subsPromise = fetchImdbSubs(imdbId, isSeries, season, episode, providerContext, signal);
    const streamPath = isSeries
      ? `series/${imdbId}:${season}:${episode}.json`
      : `movie/${imdbId}.json`;

    const files: { name: string; url: string; size: string; probe: number }[] = [];
    const seenUrl: Record<string, boolean> = {};

    for (const step of SEARCH_PLAN) {
      const cfg = makeAddonCfg(step.sort, step.limit);
      let data: any = null;
      try {
        const res = await providerContext.axios.get(`${ADDON_STREAM}${cfg}/stream/${streamPath}`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          timeout: 10000,
          signal,
          validateStatus: () => true,
        });
        if (res.status >= 200 && res.status < 300) data = parseJsonSafe(res.data);
      } catch {}
      const list: any[] = Array.isArray(data?.streams) ? data.streams : [];
      const fresh: { name: string; url: string; size: string; probe: number }[] = [];
      for (const st of list) {
        if (!st || !st.url || !st.title || seenUrl[st.url]) continue;
        const m = String(st.title).match(/^(.+?)\s*\[[^\]]*?([\d.]+\s*(?:GB|MB|KB))\]\s*$/i);
        const name = m ? m[1] : String(st.title);
        const size = m ? m[2].trim() : "";
        if (isSeries && !episodeMatch(name, season, episode)) continue;
        seenUrl[st.url] = true;
        fresh.push({ name, url: String(st.url), size, probe: 1 });
      }
      if (fresh.length === 0) continue;

      await Promise.all(
        fresh.map(async (f) => {
          try {
            const hRes = await providerContext.axios.head(f.url, {
              headers: { Referer: `${IDX_BASE}/`, "User-Agent": UA },
              timeout: 4500,
              signal,
              validateStatus: () => true,
            });
            if (hRes.status >= 200 && hRes.status < 300) f.probe = 0;
            else if (hRes.status === 429 && String(hRes.headers?.["content-type"] || "").includes("text/plain")) f.probe = 2;
            else f.probe = 3;
          } catch {
            f.probe = 1;
          }
        })
      );

      files.push(...fresh);
      if (fresh.some((f) => f.probe === 0)) break;
    }

    if (files.length === 0) return [];
    const subs = await subsPromise;

    files.sort((a, b) => {
      if (a.probe !== b.probe) return a.probe - b.probe;
      const qa = qualitySortValue(normalizeQualityDigits(a.name));
      const qb = qualitySortValue(normalizeQualityDigits(b.name));
      if (qa !== qb) return qb - qa;
      return codecRank(a.name) - codecRank(b.name);
    });

    const headers = { Referer: `${IDX_BASE}/`, "User-Agent": UA };
    return files.slice(0, 10).map((f) => {
      const ext = /\.mp4\b/i.test(f.name || f.url) ? "mp4" : "mkv";
      const quality = normalizeQualityDigits(f.name);
      const statusTag = f.probe === 0 ? "" : f.probe === 2 ? " [Busy]" : "";
      return {
        server: `111477 ${ext.toUpperCase()}${f.size ? ` (${f.size})` : ""}${statusTag}`,
        link: f.url,
        type: ext,
        quality,
        headers,
        subtitles: subs.length > 0 ? subs : undefined,
      };
    });
  } catch (err) {
    console.error("[111477] getStream error:", err);
    return [];
  }
};

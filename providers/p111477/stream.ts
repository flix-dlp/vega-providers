import { ProviderContext, Stream, TextTracks } from "../types";
import { ADDON_STREAM, IDX_BASE, SUB_ADDON_BASE, UA, makeAddonCfg } from "./shared";
import { mimeFromSubUrl, normalizeQualityDigits, parseJsonSafe, qualitySortValue } from "../extractors/http";

const SEARCH_PLAN: { sort: string | null; limit: number }[] = [
  { sort: null, limit: 6 },
  { sort: "file-asc", limit: 4 },
  { sort: "file-desc", limit: 4 },
];

interface FileEntry {
  name: string;
  url: string;
  size: string;
  sizeMb: number;
  probe: number;
}

function parseSizeMb(s: string): number {
  const m = String(s || "").match(/([\d.]+)\s*(TB|GB|MB|KB)/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  if (unit === "TB") return val * 1024 * 1024;
  if (unit === "GB") return val * 1024;
  if (unit === "MB") return val;
  return val / 1024;
}

function episodeMatch(name: string, season: number, episode: number): boolean {
  const m = String(name || "").match(/S(\d+)E(\d+)/i);
  if (m) return parseInt(m[1], 10) === season && parseInt(m[2], 10) === episode;
  const m2 = String(name || "").match(/(?:^|[^A-Za-z0-9])E(\d{1,2})(?:[^0-9]|$)/);
  if (m2) return parseInt(m2[1], 10) === episode;
  return false;
}

function codecLabel(name: string): { label: string; rank: number } {
  if (/x264|avc|h\.?264/i.test(name)) return { label: "x264", rank: 0 };
  if (/x265|hevc|h\.?265/i.test(name)) return { label: "x265", rank: 2 };
  if (/av1/i.test(name)) return { label: "AV1", rank: 3 };
  return { label: "", rank: 1 };
}

function isReasonableStreamSize(quality: string, sizeMb: number): boolean {
  if (sizeMb <= 0) return true;
  if (quality === "2160") return sizeMb <= 14000;
  if (quality === "1080") return sizeMb <= 7000;
  return sizeMb <= 4000;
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
      timeout: 2500,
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

function probeFilesFast(
  files: FileEntry[],
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve) => {
    let settled = 0;
    let playable = false;
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    if (files.length === 0) return finish();

    const timer = setTimeout(finish, 3000);
    const check = () => {
      if (settled === files.length || (playable && settled >= 3)) {
        clearTimeout(timer);
        finish();
      }
    };

    for (const f of files) {
      providerContext.axios
        .head(f.url, {
          headers: { Referer: `${IDX_BASE}/`, "User-Agent": UA },
          timeout: 2800,
          signal,
          validateStatus: () => true,
        })
        .then(
          (hRes) => {
            if (hRes.status >= 200 && hRes.status < 300) {
              f.probe = 0;
              playable = true;
            } else if (hRes.status === 429 && String(hRes.headers?.["content-type"] || "").includes("text/plain")) {
              f.probe = 2;
            } else {
              f.probe = 3;
            }
            settled++;
            check();
          },
          () => {
            f.probe = 1;
            settled++;
            check();
          }
        );
    }
  });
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
    const parts = String(link || "").split("|");
    const isSeries = parts[0] === "series";
    const imdbId = parts[1] || parts[0];
    const season = parseInt(parts[2] || "1", 10) || 1;
    const episode = parseInt(parts[3] || "1", 10) || 1;
    if (!/^tt\d+$/i.test(imdbId)) return [];

    // Fetch subtitles in parallel with bounded 2.5s budget so slow subs never stall playback
    const subsPromise = Promise.race([
      fetchImdbSubs(imdbId, isSeries, season, episode, providerContext, signal),
      new Promise<TextTracks>((r) => setTimeout(() => r([]), 2600)),
    ]);

    const streamPath = isSeries
      ? `series/${imdbId}:${season}:${episode}.json`
      : `movie/${imdbId}.json`;

    const files: FileEntry[] = [];
    const seenUrl: Record<string, boolean> = {};

    for (const step of SEARCH_PLAN) {
      const cfg = makeAddonCfg(step.sort, step.limit);
      let data: any = null;
      try {
        const res = await providerContext.axios.get(`${ADDON_STREAM}${cfg}/stream/${streamPath}`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
          timeout: 6500,
          signal,
          validateStatus: () => true,
        });
        if (res.status >= 200 && res.status < 300) data = parseJsonSafe(res.data);
      } catch {}
      const list: any[] = Array.isArray(data?.streams) ? data.streams : [];
      const fresh: FileEntry[] = [];
      for (const st of list) {
        if (!st || !st.url || !st.title || seenUrl[st.url]) continue;
        const m = String(st.title).match(/^(.+?)\s*\[[^\]]*?([\d.]+\s*(?:TB|GB|MB|KB))\]\s*$/i);
        const name = m ? m[1] : String(st.title);
        const size = m ? m[2].trim() : "";
        if (isSeries && !episodeMatch(name, season, episode)) continue;
        seenUrl[st.url] = true;
        fresh.push({ name, url: String(st.url), size, sizeMb: parseSizeMb(size), probe: 1 });
      }
      if (fresh.length === 0) continue;

      await probeFilesFast(fresh, providerContext, signal);
      files.push(...fresh);
      if (fresh.some((f) => f.probe === 0)) break;
    }

    if (files.length === 0) return [];
    const subs = await subsPromise;

    files.sort((a, b) => {
      if (a.probe !== b.probe) return a.probe - b.probe;
      const qaStr = normalizeQualityDigits(a.name);
      const qbStr = normalizeQualityDigits(b.name);

      // For streaming (not download), prefer mobile-friendly sizes before huge 50-100GB remuxes
      if (!isDownload) {
        const aOk = isReasonableStreamSize(qaStr, a.sizeMb) ? 1 : 0;
        const bOk = isReasonableStreamSize(qbStr, b.sizeMb) ? 1 : 0;
        if (aOk !== bOk) return bOk - aOk;
      }

      const qa = qualitySortValue(qaStr);
      const qb = qualitySortValue(qbStr);
      if (qa !== qb) return qb - qa;
      const ca = codecLabel(a.name).rank;
      const cb = codecLabel(b.name).rank;
      if (ca !== cb) return ca - cb;
      if (a.sizeMb > 0 && b.sizeMb > 0) return a.sizeMb - b.sizeMb;
      return 0;
    });

    const headers = { Referer: `${IDX_BASE}/`, "User-Agent": UA };
    return files.slice(0, 10).map((f) => {
      const ext = /\.mp4\b/i.test(f.name || f.url) ? "mp4" : "mkv";
      const quality = normalizeQualityDigits(f.name);
      const codec = codecLabel(f.name).label;
      const statusTag = f.probe === 2 ? " [Busy]" : "";
      const tags = [`${quality}p`, ext.toUpperCase()];
      if (codec) tags.push(codec);
      if (f.size) tags.push(f.size);
      return {
        server: `111477 ${ext.toUpperCase()}${codec ? ` ${codec}` : ""}${f.size ? ` (${f.size})` : ""}${statusTag}`,
        link: f.url,
        type: ext,
        quality,
        tag: codec || ext.toUpperCase(),
        tags,
        headers,
        subtitles: subs.length > 0 ? subs : undefined,
      };
    });
  } catch (err) {
    console.error("[111477] getStream error:", err);
    return [];
  }
};

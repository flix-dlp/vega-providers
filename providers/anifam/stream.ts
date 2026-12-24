import { ProviderContext, Stream, TextTracks } from "../types";
import { ANIFAM_BASE_URL, aniFamPost, buildMediaHeaders, normalizeVideoQuality } from "./shared";
import { mimeFromSubUrl, parseJsonSafe, qualitySortValue, resolveRelativeUrl } from "../extractors/http";

function isPlayable(src: any): boolean {
  if (!src || !src.url) return false;
  const kind = String(src.kind || "").toLowerCase();
  if (kind === "iframe") return false;
  const u = String(src.url).toLowerCase();
  return u.includes(".m3u8") || u.includes(".mp4") || kind === "hls" || kind === "mp4";
}

function getTopQuality(qualities: any): string {
  if (!Array.isArray(qualities) || qualities.length === 0) return "1080";
  let maxH = 0;
  let maxW = 0;
  for (const q of qualities) {
    const h = Number(q?.height || 0);
    const w = Number(q?.width || 0);
    if (h > maxH) maxH = h;
    if (w > maxW) maxW = w;
  }
  return maxH > 0 || maxW > 0 ? normalizeVideoQuality(maxW, maxH) : "1080";
}

function formatSubs(rawSubs: any[]): TextTracks {
  const out: TextTracks = [];
  const seen: Record<string, boolean> = {};
  for (const s of rawSubs || []) {
    if (!s || !s.url || seen[s.url]) continue;
    seen[s.url] = true;
    const label = String(s.label || s.lang || "English").trim();
    out.push({
      title: /english/i.test(label) && /subtitled\s+by/i.test(label) ? "English" : label,
      language: String(s.lang || "en"),
      type: mimeFromSubUrl(String(s.url)),
      uri: String(s.url),
    });
  }
  return out;
}

async function inspectMasterM3u8(
  url: string,
  headers: Record<string, string>,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ quality: string; audios: string[]; subs: any[] } | null> {
  if (!/\.m3u8(?:$|\?)/i.test(url)) return null;
  try {
    const res = await providerContext.axios.get(url, {
      headers,
      timeout: 2800,
      signal,
      transformResponse: [(d: any) => d],
    });
    const text = typeof res.data === "string" ? res.data : "";
    if (!text.includes("#EXTM3U")) return null;
    const audios: string[] = [];
    const seenA: Record<string, boolean> = {};
    const subs: any[] = [];
    let maxW = 0;
    let maxH = 0;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith("#EXT-X-MEDIA:TYPE=AUDIO")) {
        const lang = line.match(/LANGUAGE="([^"]+)"/)?.[1] || line.match(/NAME="([^"]+)"/)?.[1] || "";
        const tag = lang.toUpperCase().slice(0, 3);
        if (tag && tag !== "UND" && !seenA[tag]) {
          seenA[tag] = true;
          audios.push(tag);
        }
      } else if (line.startsWith("#EXT-X-MEDIA:TYPE=SUBTITLES")) {
        const uri = line.match(/URI="([^"]+)"/)?.[1];
        if (uri) {
          const abs = resolveRelativeUrl(uri, url);
          if (/\.vtt(?:$|\?)/i.test(abs)) {
            subs.push({
              url: abs,
              lang: line.match(/LANGUAGE="([^"]+)"/)?.[1] || "en",
              label: line.match(/NAME="([^"]+)"/)?.[1] || "Subtitle",
            });
          }
        }
      } else if (line.startsWith("#EXT-X-STREAM-INF:")) {
        const rm = line.match(/RESOLUTION=(\d+)x(\d+)/i);
        if (rm) {
          const w = parseInt(rm[1], 10);
          const h = parseInt(rm[2], 10);
          if (w > maxW) maxW = w;
          if (h > maxH) maxH = h;
        }
      }
    }
    return { quality: maxW > 0 || maxH > 0 ? normalizeVideoQuality(maxW, maxH) : "1080", audios, subs };
  } catch {
    return null;
  }
}

async function fetchTrack(
  episodeId: string | number,
  track: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ streams: Stream[]; extraTracks: string[] }> {
  try {
    const playResp = await aniFamPost(
      `api/v1/app/episodes/${encodeURIComponent(String(episodeId))}/play`,
      { track },
      providerContext,
      signal,
      4500
    );
    const sources: any[] = Array.isArray(playResp?.sources) ? playResp.sources : [];
    const availableTracks: string[] = Array.isArray(playResp?.tracks) ? playResp.tracks.map(String) : [];

    const direct = sources.filter(isPlayable);
    const resolvers = sources.filter((s) => !isPlayable(s) && s?.server_id != null);

    // Resolve top mirror concurrently with inspecting direct HLS streams (saves ~1s!)
    const mirrorPromise: Promise<any[]> =
      resolvers.length > 0
        ? aniFamPost(
            `api/v1/app/episodes/${encodeURIComponent(String(episodeId))}/resolve`,
            { server_id: resolvers[0].server_id, track },
            providerContext,
            signal,
            3200
          )
            .then((res) => (isPlayable(res) ? [res] : []))
            .catch(() => [])
        : Promise.resolve([]);

    const [enrichedDirect, resolvedMirrors] = await Promise.all([
      Promise.all(
        direct.map(async (src) => {
          const headers = buildMediaHeaders(String(src.url), src.media_headers);
          const meta = await inspectMasterM3u8(String(src.url), headers, providerContext, signal);
          return { src, headers, meta };
        })
      ),
      mirrorPromise,
    ]);

    const enrichedMirrors = await Promise.all(
      resolvedMirrors.map(async (src) => {
        const headers = buildMediaHeaders(String(src.url), src.media_headers);
        const meta = await inspectMasterM3u8(String(src.url), headers, providerContext, signal);
        return { src, headers, meta };
      })
    );

    const enriched = enrichedDirect.concat(enrichedMirrors);
    if (enriched.length === 0) return { streams: [], extraTracks: availableTracks };

    const trackLabel = track === "dub" ? "DUB" : track === "hsub" ? "HARDSUB" : "SUB";
    let fallbackSubs: TextTracks = [];
    for (const e of enriched) {
      const f = formatSubs([...(e.src.subtitles || []), ...(e.meta?.subs || [])]);
      if (f.length > 0) {
        fallbackSubs = f;
        break;
      }
    }

    const streams: Stream[] = [];
    for (const { src, headers, meta } of enriched) {
      const url = String(src.url);
      const isMp4 = String(src.kind || "").toLowerCase() === "mp4" || /\.mp4(?:$|[?#])/i.test(url);
      const quality = meta?.quality || getTopQuality(src.qualities);
      const audioTag = meta && meta.audios.length > 1 ? `MULTI [${meta.audios.join("·")}]` : trackLabel;
      const serverName = String(src.server || "AniFam");
      const subs = formatSubs([...(src.subtitles || []), ...(meta?.subs || [])]);
      streams.push({
        server: `AniFam ${serverName} [${audioTag}]`,
        link: url,
        type: isMp4 ? "mp4" : "m3u8",
        quality,
        tag: audioTag,
        tags: [audioTag, `${quality}p`, isMp4 ? "MP4" : "HLS"],
        headers: headers || { Referer: `${ANIFAM_BASE_URL}/` },
        subtitles: subs.length > 0 ? subs : fallbackSubs.length > 0 ? fallbackSubs : undefined,
      });
    }

    return { streams, extraTracks: availableTracks };
  } catch {
    return { streams: [], extraTracks: [] };
  }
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
    const parsed = parseJsonSafe(link) || {};
    const episodeId = parsed.episodeId ?? link;
    if (!episodeId) return [];

    const tracks: string[] = [];
    if (parsed.has_sub !== false) tracks.push("sub");
    if (parsed.has_dub) tracks.push("dub");
    if (parsed.has_hsub) tracks.push("hsub");
    if (tracks.length === 0) tracks.push("sub");

    const queried: Record<string, boolean> = {};
    tracks.forEach((t) => (queried[t] = true));

    const first = await Promise.all(tracks.map((t) => fetchTrack(episodeId, t, providerContext, signal)));
    const extra: string[] = [];
    for (const grp of first) {
      for (const t of grp.extraTracks) {
        if (t && !queried[t] && (t === "hin" || t === "hindi" || t === "multi" || t === "dub" || t === "sub")) {
          queried[t] = true;
          extra.push(t);
        }
      }
    }
    const second =
      extra.length > 0 ? await Promise.all(extra.map((t) => fetchTrack(episodeId, t, providerContext, signal))) : [];

    const seen: Record<string, boolean> = {};
    const all: Stream[] = [];
    for (const grp of [...first, ...second]) {
      for (const s of grp.streams) {
        const key = s.link.split("?")[0];
        if (seen[key]) continue;
        seen[key] = true;
        all.push(s);
      }
    }

    all.sort((a, b) => {
      if (isDownload) {
        const aMp4 = a.type === "mp4" ? 1 : 0;
        const bMp4 = b.type === "mp4" ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
      }
      const aSub = /SUB|MULTI/i.test(a.server) ? 1 : 0;
      const bSub = /SUB|MULTI/i.test(b.server) ? 1 : 0;
      if (aSub !== bSub) return bSub - aSub;
      return qualitySortValue(b.quality) - qualitySortValue(a.quality);
    });

    return all;
  } catch (err) {
    console.error("[AniFam] getStream error:", err);
    return [];
  }
};

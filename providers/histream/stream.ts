import { ProviderContext, Stream, TextTracks } from "../types";
import { DEFAULT_UA, formatBytes, hiStreamGetJson } from "./shared";
import { mapWithLimit, mimeFromSubUrl, normalizeQualityDigits, parseJsonSafe, qualitySortValue } from "../extractors/http";

const PREFERRED_OPTIONS = ["fsl2", "fsl", "server1", "gdirect"];
const BLOCKED_OPTIONS: Record<string, boolean> = { ten: true, pixel: true };
const WYZIE_SUB_KEY = "wyzie-bdc33980f1590134693cda293930eade";

async function fetchImdbSubs(
  imdbId: string,
  season: number | undefined,
  episode: number | undefined,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<TextTracks> {
  if (!/^tt\d+$/i.test(imdbId)) return [];
  try {
    const epQuery = season && episode ? `&season=${season}&episode=${episode}` : "";
    const res = await providerContext.axios.get(
      `https://sub.wyzie.io/search?id=${encodeURIComponent(imdbId)}${epQuery}&key=${WYZIE_SUB_KEY}`,
      { headers: { "User-Agent": DEFAULT_UA }, timeout: 2800, signal, validateStatus: () => true }
    );
    const list = parseJsonSafe(res.data);
    if (!Array.isArray(list)) return [];
    const out: TextTracks = [];
    const seen: Record<string, boolean> = {};
    for (const s of list) {
      if (!s || !s.url || seen[s.url]) continue;
      seen[s.url] = true;
      out.push({
        title: String(s.display || s.language || "English"),
        language: String(s.language || "en"),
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

async function probeDirect(
  url: string,
  fileHint: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ url: string; ext: string; sizeStr: string; isR2: boolean } | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const res = await providerContext.axios.get(url, {
      headers: {
        "User-Agent": DEFAULT_UA,
        "Accept-Encoding": "identity",
        Range: "bytes=0-63",
      },
      responseType: "arraybuffer",
      timeout: 3200,
      signal,
      validateStatus: () => true,
    });
    if (res.status !== 200 && res.status !== 206) return null;
    const ct = String(res.headers?.["content-type"] || "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json") || ct.includes("text/plain")) return null;

    let ext = /\.mkv(?:$|\?)/i.test(url) || /\.mkv$/i.test(fileHint) || ct.includes("matroska") ? "mkv" : "mp4";
    const cr = String(res.headers?.["content-range"] || "");
    const totalMatch = cr.match(/\/(\d+)$/);
    const totalBytes = totalMatch ? Number(totalMatch[1]) : res.status === 200 ? Number(res.headers?.["content-length"] || 0) : 0;

    if (res.data) {
      const b = new Uint8Array(res.data);
      if (b.length >= 8) {
        if (b[0] === 0x3c && (b[1] === 0x21 || b[1] === 0x68 || b[1] === 0x48 || b[1] === 0x3f)) return null;
        if (b[0] === 0x7b || b[0] === 0x5b) return null;
        if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) ext = "mkv";
        else if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) ext = "mp4";
      }
    }
    return {
      url,
      ext,
      sizeStr: formatBytes(totalBytes),
      isR2: /r2\.cloudflarestorage\.com/i.test(url),
    };
  } catch {
    return null;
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
    const parsed = parseJsonSafe(link) || {};
    const imdbId = String(parsed.imdbId || "");
    const head = String(parsed.head || "");
    const subsPromise = imdbId
      ? fetchImdbSubs(imdbId, parsed.season, parsed.episode, providerContext, signal)
      : Promise.resolve([] as TextTracks);

    let hosts: any[] = Array.isArray(parsed.hosts) ? parsed.hosts : [];
    if (hosts.length === 0 && parsed.groupKey) {
      const gJson = await hiStreamGetJson(`/sapi/g?k=${encodeURIComponent(parsed.groupKey)}`, providerContext, signal, 4500);
      hosts = Array.isArray(gJson?.items?.[0]?.hosts) ? gJson.items[0].hosts : [];
    }

    hosts.sort((a, b) => {
      const score = (h: any) => (String(h?.id || "").toLowerCase() === "vcloud" ? 100 : 50);
      return score(b) - score(a);
    });

    interface OptEntry {
      opt: any;
      file: string;
      size: string;
      hostName: string;
      prio: number;
    }

    // Fetch /sapi/dl for all hosts in parallel
    const dlList: OptEntry[][] = await Promise.all(
      hosts
        .filter((h) => h && h.k)
        .map(async (host): Promise<OptEntry[]> => {
          const dlJson = await hiStreamGetJson(`/sapi/dl?k=${encodeURIComponent(host.k)}`, providerContext, signal, 4500);
          if (!dlJson || dlJson.error || !Array.isArray(dlJson.options)) return [];
          return dlJson.options
            .filter((o: any) => o && (o.ks || o.k) && !BLOCKED_OPTIONS[String(o.id || "").toLowerCase()])
            .map((o: any): OptEntry => ({
              opt: o,
              file: String(dlJson.file || ""),
              size: String(dlJson.size || parsed.size || ""),
              hostName: String(host.name || "Direct"),
              prio: (() => {
                const idx = PREFERRED_OPTIONS.indexOf(String(o.id || "").toLowerCase());
                return idx >= 0 ? 100 - idx * 15 : o.kind === "direct" ? 60 : 10;
              })(),
            }));
        })
    );

    const flatOpts: OptEntry[] = dlList
      .reduce<OptEntry[]>((acc, cur) => acc.concat(cur), [])
      .sort((a, b) => b.prio - a.prio)
      .slice(0, 6);

    // Resolve /sapi/go and probe Range bytes concurrently (bounded concurrency 4)
    const probedList = await mapWithLimit(flatOpts, 4, async (entry) => {
      const optKey = String(entry.opt.ks || entry.opt.k);
      const goJson = await hiStreamGetJson(`/sapi/go?k=${encodeURIComponent(optKey)}&m=u`, providerContext, signal, 4000);
      if (!goJson || !goJson.url) return null;
      const probed = await probeDirect(String(goJson.url), entry.file, providerContext, signal);
      if (!probed) return null;
      return { entry, probed };
    });

    const seen: Record<string, boolean> = {};
    const streams: (Stream & { _r2?: boolean })[] = [];
    for (const hit of probedList) {
      if (!hit || seen[hit.probed.url]) continue;
      seen[hit.probed.url] = true;
      const { entry, probed } = hit;
      const quality = normalizeQualityDigits(`${head} ${entry.file}`);
      const sizeLabel = probed.sizeStr || entry.size;
      const hostTag = probed.isR2 ? "R2 Direct" : String(entry.opt.id || entry.hostName).toUpperCase();
      const tags = [hostTag, `${quality}p`, probed.ext.toUpperCase()];
      if (sizeLabel) tags.push(sizeLabel);
      streams.push({
        server: `HiStream ${hostTag}${sizeLabel ? ` (${sizeLabel})` : ""}`,
        link: probed.url,
        type: probed.ext,
        quality,
        tag: hostTag,
        tags,
        _r2: probed.isR2,
      });
    }

    const subs = await subsPromise;
    streams.sort((a, b) => {
      if (Boolean(a._r2) !== Boolean(b._r2)) return a._r2 ? -1 : 1;
      return qualitySortValue(b.quality) - qualitySortValue(a.quality);
    });

    return streams.map(({ _r2, ...rest }) => ({
      ...rest,
      subtitles: subs.length > 0 ? subs : undefined,
    }));
  } catch (err) {
    console.error("[HiStream] getStream error:", err);
    return [];
  }
};

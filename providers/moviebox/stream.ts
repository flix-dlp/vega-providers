import { ProviderContext, Stream, TextTracks } from "../types";
import {
  H5_HOST_POOL,
  buildMediaHeaders,
  ensureSession,
  extractDetailPath,
  extractPolicyResource,
  getMbSubjectDetail,
  isDummySubtitle,
  isPlaceholderStream,
  isPreviewStream,
  mbRequest,
} from "./shared";
import { mimeFromSubUrl, normalizeQualityDigits, parseJsonSafe, qualitySortValue } from "../extractors/http";

const LANG_MAP: Record<string, string> = {
  ar: "Arabic",
  bn: "Bengali",
  de: "German",
  en: "English",
  es: "Spanish",
  fr: "French",
  hi: "Hindi",
  id: "Indonesian",
  it: "Italian",
  ja: "Japanese",
  kn: "Kannada",
  ko: "Korean",
  ml: "Malayalam",
  mr: "Marathi",
  pt: "Portuguese",
  ru: "Russian",
  ta: "Tamil",
  te: "Telugu",
  th: "Thai",
  tr: "Turkish",
  ur: "Urdu",
  vi: "Vietnamese",
  zh: "Chinese",
};

interface DubEntry {
  id: string;
  label: string;
  priority: number;
}

function resolveLangLabel(rawLang: string, lanCode: string, isSubOnly: boolean): string {
  const code = String(lanCode || "").toLowerCase().trim();
  let label = LANG_MAP[code] || String(rawLang || "").replace(/\b(dub|dubbed|audio)\b/gi, "").trim() || "Original";
  if (isSubOnly && !/sub/i.test(label)) label += " Sub";
  return label;
}

function prioritizeDubs(dubsList: any[], primaryId: string, primaryLang: string): DubEntry[] {
  const seen: Record<string, boolean> = {};
  const list: DubEntry[] = [];

  const push = (id: string, rawLang: string, lanCode: string, isSubOnly: boolean) => {
    if (!id || seen[id]) return;
    seen[id] = true;
    const label = resolveLangLabel(rawLang, lanCode, isSubOnly);
    const l = `${label} ${lanCode}`.toLowerCase();
    let priority = 20;
    if (lanCode === "hi" || l.includes("hindi")) priority = 95;
    else if (lanCode === "en" || l.includes("english")) priority = 90;
    else if (l.includes("original")) priority = 85;
    else if (lanCode === "ta" || l.includes("tamil")) priority = 70;
    else if (lanCode === "te" || l.includes("telugu")) priority = 65;
    else if (lanCode === "ja" || l.includes("japanese")) priority = 60;
    list.push({ id, label, priority });
  };

  if (Array.isArray(dubsList)) {
    for (const d of dubsList) {
      if (d?.subjectId) push(String(d.subjectId), String(d.lanName || ""), String(d.lanCode || ""), d.type === 1);
    }
  }
  push(primaryId, primaryLang || "Original", "", false);
  list.sort((a, b) => b.priority - a.priority);
  return list.slice(0, 4);
}

function formatBytes(bytesVal: any): string {
  const n = Number(bytesVal);
  if (!isFinite(n) || n <= 0) return "";
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
  if (n >= 1048576) return `${Math.round(n / 1048576)} MB`;
  return "";
}

function formatSubs(caps: any[], langLabel: string): TextTracks {
  const out: TextTracks = [];
  const seen: Record<string, boolean> = {};
  for (const cap of caps || []) {
    if (isDummySubtitle(cap)) continue;
    const uri = String(cap.url);
    const key = uri.split("?")[0];
    if (seen[key]) continue;
    seen[key] = true;
    const langName = cap.lanName || LANG_MAP[String(cap.lan || "").toLowerCase()] || cap.language || "English";
    out.push({
      title: `${langName}${langLabel ? ` (${langLabel})` : ""}`,
      language: String(cap.lan || cap.language || "en"),
      type: mimeFromSubUrl(uri),
      uri,
    });
    if (out.length >= 6) break;
  }
  return out;
}

let h5CooldownUntil = 0;

async function fetchH5Play(
  subjectId: string,
  se: number,
  ep: number,
  detailPath: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any | null> {
  if (!detailPath || Date.now() < h5CooldownUntil) return null;
  const session = await ensureSession(providerContext, false);
  if (!session.token) return null;

  // Query H5 hosts in parallel with tight timeout so a dead mirror never stalls playback
  const attempts = H5_HOST_POOL.map(async (host) => {
    const url =
      `${host}/wefeed-h5api-bff/subject/play?subjectId=${encodeURIComponent(subjectId)}` +
      `&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}` +
      `&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;
    const res = await providerContext.axios.get(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
        Referer: `${host}/movies/${detailPath}?id=${encodeURIComponent(subjectId)}&type=/movie/detail&lang=en`,
        Accept: "application/json",
        "x-client-info": '{"timezone":"Asia/Kolkata"}',
        "x-request-lang": "en",
        "x-vip-restrict": "0",
        "x-no-high-risk-restrict": "0",
        "x-source": "moviebox",
        Authorization: `Bearer ${session.token}`,
      },
      timeout: 3200,
      signal,
      validateStatus: () => true,
    });
    const parsed = parseJsonSafe(res.data);
    if (parsed && parsed.code === 0 && parsed.data) {
      return { ...parsed.data, mediaHost: host };
    }
    throw new Error("H5 miss");
  });

  return new Promise<any | null>((resolve) => {
    let left = attempts.length;
    let done = false;
    if (!left) return resolve(null);
    for (const p of attempts) {
      p.then(
        (val) => {
          if (!done && val) {
            done = true;
            resolve(val);
          } else if (--left === 0 && !done) {
            h5CooldownUntil = Date.now() + 20_000;
            resolve(null);
          }
        },
        () => {
          if (--left === 0 && !done) {
            h5CooldownUntil = Date.now() + 20_000;
            resolve(null);
          }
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
    const parsed = parseJsonSafe(link) || {};
    const primaryId = String(parsed.subjectId || link).trim();
    const se = Number(parsed.se || 0);
    const ep = Number(parsed.ep || 0);
    const isMovie = se === 0 && ep === 0;

    const session = await ensureSession(providerContext, false);
    const primaryData = await getMbSubjectDetail(primaryId, providerContext, signal);
    if (!primaryData) return [];

    const dubs = prioritizeDubs(primaryData.dubs, primaryId, String(primaryData.language || ""));
    const allStreams: (Stream & { _preview?: boolean; _prio?: number })[] = [];
    const seenKeys: Record<string, boolean> = {};

    await Promise.all(
      dubs.map(async (dub) => {
        const dubData =
          dub.id === primaryId
            ? primaryData
            : await getMbSubjectDetail(dub.id, providerContext, signal).catch(() => null);
        const detailPath = extractDetailPath(dubData);

        const [h5Data, playInfo, resList] = await Promise.all([
          fetchH5Play(dub.id, se, ep, detailPath, providerContext, signal).catch(() => null),
          mbRequest(
            "GET",
            `/wefeed-mobile-bff/subject-api/play-info/v2?subjectId=${encodeURIComponent(dub.id)}&se=${se}&ep=${ep}`,
            null,
            providerContext,
            signal,
            3800
          ).catch(() => null),
          isMovie
            ? mbRequest(
                "GET",
                `/wefeed-mobile-bff/subject-api/resource?subjectId=${encodeURIComponent(dub.id)}&page=1&perPage=20`,
                null,
                providerContext,
                signal,
                3800
              ).catch(() => null)
            : mbRequest(
                "GET",
                `/wefeed-mobile-bff/subject-api/resource/v2?subjectId=${encodeURIComponent(dub.id)}&page=1&perPage=20&all=0&startPosition=1&endPosition=1&pagerMode=2&resolution=0&se=${se}&epFrom=${ep}&epTo=${ep}&isVip=true`,
                null,
                providerContext,
                signal,
                3800
              ).catch(() => null),
        ]);

        const rawEntries: {
          url: string;
          type: string;
          quality: string;
          size: string;
          headers: Record<string, string>;
          isPreview: boolean;
          capId: string;
        }[] = [];

        const pushEntry = (
          rawUrl: string,
          signCookie: string | null,
          signKey: string,
          declaredFmt: string,
          resVal: any,
          sizeVal: any,
          ref: string,
          orig: string,
          forceDash: boolean,
          capId: string
        ) => {
          const isDash =
            forceDash ||
            String(declaredFmt || "").toUpperCase() === "DASH" ||
            /Edge-Cache-Cookie|CloudFront-Policy/i.test(String(signCookie || "")) ||
            /^https?:\/\/sbcdn\d*\./i.test(rawUrl);
          let finalUrl = isDash ? extractPolicyResource(signCookie) || rawUrl : rawUrl;
          if (!finalUrl || isPlaceholderStream(finalUrl)) finalUrl = extractPolicyResource(signCookie) || "";
          if (!finalUrl || isPlaceholderStream(finalUrl)) return;
          if (isDash && !/\.mpd(?:$|[?#])/i.test(finalUrl)) finalUrl = `${finalUrl.replace(/\/+$/, "")}/index.mpd`;
          const type = isDash ? "mpd" : /\.m3u8(?:$|[?#])/i.test(finalUrl) ? "m3u8" : /\.mkv(?:$|[?#])/i.test(finalUrl) ? "mkv" : "mp4";
          const q = normalizeQualityDigits(resVal || (finalUrl.match(/\/(\d{3,4})p\//i)?.[1] ?? "720"));
          const headers = buildMediaHeaders(finalUrl, signCookie, signKey, ref, orig, session.identity.userAgent);
          rawEntries.push({
            url: finalUrl,
            type,
            quality: q,
            size: formatBytes(sizeVal),
            headers,
            isPreview: isPreviewStream(finalUrl),
            capId,
          });
        };

        const inlineCaps: any[] = [];
        let firstCapId = "";

        if (h5Data) {
          const cdnHost = !h5Data.mediaHost || /aoneroom\.com/i.test(h5Data.mediaHost) ? "https://123moviesfree.club" : h5Data.mediaHost;
          if (Array.isArray(h5Data.captions)) inlineCaps.push(...h5Data.captions);
          for (const st of h5Data.streams || []) {
            if (!st || st.vipLocked) continue;
            if (!firstCapId && st.id) firstCapId = String(st.id);
            pushEntry(
              String(st.url || st.playUrl || ""),
              st.signCookie || null,
              st.signHeaderKey || "Cookie",
              st.format || "",
              st.resolutions || st.resolution,
              st.size,
              `${cdnHost}/`,
              "",
              false,
              String(st.id || "")
            );
          }
          if (rawEntries.length === 0) {
            for (const st of h5Data.dash || []) {
              if (!st || st.vipLocked) continue;
              if (!firstCapId && st.id) firstCapId = String(st.id);
              pushEntry(
                String(st.url || st.playUrl || ""),
                st.signCookie || null,
                st.signHeaderKey || "Cookie",
                "DASH",
                st.resolutions || st.resolution,
                st.size,
                `${cdnHost}/`,
                cdnHost,
                true,
                String(st.id || "")
              );
            }
          }
        }

        for (const st of playInfo?.data?.streams || []) {
          if (!st || st.vipLocked) continue;
          if (!firstCapId && st.id) firstCapId = String(st.id);
          pushEntry(
            String(st.url || st.playUrl || ""),
            st.signCookie || null,
            st.signHeaderKey || "Cookie",
            st.format || "",
            st.resolutions || st.resolution,
            st.size,
            "",
            "",
            false,
            String(st.id || "")
          );
        }

        for (const item of resList?.data?.list || []) {
          if (!item) continue;
          if (!isMovie && item.se !== undefined && (Number(item.se) !== se || Number(item.ep) !== ep)) continue;
          const linkUrl = String(item.resourceLink || item.downloadUrl || item.url || "");
          if (!linkUrl) continue;
          if (!firstCapId && item.resourceId) firstCapId = String(item.resourceId);
          if (Array.isArray(item.extCaptions)) inlineCaps.push(...item.extCaptions);
          pushEntry(linkUrl, null, "Cookie", item.format || "", item.resolution, item.size, "", "", false, String(item.resourceId || ""));
        }

        const fullEntries = rawEntries.filter((e) => !e.isPreview);
        let chosen = fullEntries.length > 0 ? fullEntries : rawEntries;
        const nonDash = chosen.filter((e) => e.type !== "mpd");
        if (nonDash.length > 0) chosen = nonDash;
        if (chosen.length === 0) return;

        let subs = formatSubs(inlineCaps, dub.label);
        if (subs.length === 0 && firstCapId) {
          try {
            const capRes = await mbRequest(
              "GET",
              `/wefeed-mobile-bff/subject-api/get-ext-captions?subjectId=${encodeURIComponent(dub.id)}&resourceId=${encodeURIComponent(firstCapId)}&episode=${ep}`,
              null,
              providerContext,
              signal,
              3000
            );
            const list = capRes?.data?.extCaptions || capRes?.data?.captions || capRes?.data || [];
            if (Array.isArray(list)) subs = formatSubs(list, dub.label);
          } catch {}
        }

        for (const e of chosen) {
          const pathKey = `${e.url.split("/")[2] || ""}:${e.url.replace(/^https?:\/\/[^/]+/, "").split("?")[0]}`;
          if (seenKeys[pathKey]) continue;
          seenKeys[pathKey] = true;
          const tags = [dub.label, `${e.quality}p`, e.type.toUpperCase()];
          if (e.size) tags.push(e.size);
          allStreams.push({
            server: `MovieBox ${dub.label}${e.size ? ` (${e.size})` : ""}${e.isPreview ? " [Preview]" : ""}`,
            link: e.url,
            type: e.type,
            quality: e.quality,
            tag: dub.label,
            tags,
            headers: Object.keys(e.headers).length > 0 ? e.headers : undefined,
            subtitles: subs.length > 0 ? subs : undefined,
            _preview: e.isPreview,
            _prio: dub.priority,
          });
        }
      })
    );

    const nonPreview = allStreams.filter((s) => !s._preview);
    const finalList = nonPreview.length > 0 ? nonPreview : allStreams;

    finalList.sort((a, b) => {
      if (isDownload) {
        const aDl = a.type === "mp4" || a.type === "mkv" ? 1 : 0;
        const bDl = b.type === "mp4" || b.type === "mkv" ? 1 : 0;
        if (aDl !== bDl) return bDl - aDl;
      }
      const qDiff = qualitySortValue(b.quality) - qualitySortValue(a.quality);
      if (qDiff !== 0) return qDiff;
      return (b._prio || 0) - (a._prio || 0);
    });

    return finalList.map(({ _preview, _prio, ...rest }) => rest);
  } catch (err) {
    console.error("[MovieBox] getStream error:", err);
    return [];
  }
};

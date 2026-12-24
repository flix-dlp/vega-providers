import { ProviderContext, Stream, TextTracks } from "../types";
import {
  OTT_PLATFORMS,
  USER_AGENT,
  buildOttHeaders,
  decodeLink,
  getSession,
  net77GetJson,
  normalizeOrigin,
} from "./shared";
import { mimeFromSubUrl, resolveRelativeUrl } from "../extractors/http";

function parseMasterPlaylist(m3u8Text: string, baseUrl: string): {
  badge: string;
  quality: string;
  subtitles: TextTracks;
} {
  const audios: string[] = [];
  const seenAudio: Record<string, boolean> = {};
  const subtitles: TextTracks = [];
  let has1080 = false;
  let has720 = false;

  for (const rawLine of String(m3u8Text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("#EXT-X-MEDIA:TYPE=AUDIO")) {
      const nameM = line.match(/NAME="([^"]+)"/);
      const langM = line.match(/LANGUAGE="([^"]+)"/);
      const code = (
        (langM && langM[1].length >= 2 && langM[1].length <= 3 ? langM[1] : "") ||
        (nameM ? nameM[1].replace(/^(?:\[\d+\]|\d+\.)\s*/, "").split(" ")[0].slice(0, 3) : "")
      )
        .trim()
        .toUpperCase();
      if (code && code !== "UND" && code !== "UNK" && !seenAudio[code]) {
        seenAudio[code] = true;
        audios.push(code);
      }
    } else if (line.startsWith("#EXT-X-MEDIA:TYPE=SUBTITLES")) {
      const sNameM = line.match(/NAME="([^"]+)"/);
      const sLangM = line.match(/LANGUAGE="([^"]+)"/);
      const uriM = line.match(/URI="([^"]+)"/);
      if (uriM && uriM[1]) {
        const directVtt = resolveRelativeUrl(uriM[1].replace(/\.m3u8(?=\?|$)/i, ".vtt"), baseUrl);
        subtitles.push({
          title: (sNameM ? sNameM[1].replace(/^(?:\[\d+\]|\d+\.)\s*/, "").trim() : "") || sLangM?.[1] || "English",
          language: sLangM?.[1] || "en",
          type: mimeFromSubUrl(directVtt),
          uri: directVtt,
        });
      }
    } else if (line.startsWith("#EXT-X-STREAM-INF:")) {
      if (/RESOLUTION=1920x1080/i.test(line)) has1080 = true;
      if (/RESOLUTION=1280x720/i.test(line)) has720 = true;
    }
  }

  const badge =
    audios.length > 1
      ? `MULTI [${audios.slice(0, 5).join("·")}]`
      : audios[0]
        ? `[${audios[0]}]`
        : "[ENG]";
  const quality = has1080 ? "1080" : has720 ? "720" : "1080";
  return { badge, quality, subtitles };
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
    const { axios } = providerContext;
    const { ott, id: playId } = decodeLink(link);
    const ottName = OTT_PLATFORMS.find((o) => o.id === ott)?.name || "Net77";

    let { data: pJson, session, apiBase } = await net77GetJson(
      `/newtv/player.php?id=${encodeURIComponent(playId)}`,
      ott,
      providerContext,
      signal
    );

    if (!pJson || !pJson.video_link) {
      session = await getSession(providerContext, true);
      const retry = await axios.get(`${apiBase}/newtv/player.php?id=${encodeURIComponent(playId)}`, {
        headers: buildOttHeaders(ott, session),
        timeout: 8000,
        signal,
      });
      pJson = retry.data;
    }

    if (!pJson || !pJson.video_link) return [];

    const verifyBase =
      pJson.referer && /^https?:\/\//i.test(pJson.referer)
        ? normalizeOrigin(pJson.referer, session.verifyBase)
        : session.verifyBase;
    const streamReferer = `${verifyBase.replace(/\/+$/, "")}/`;
    const streamHeaders: Record<string, string> = {
      "User-Agent": USER_AGENT,
      Referer: streamReferer,
      Cookie: session.cookie,
    };

    let info = { badge: "[MULTI]", quality: "1080", subtitles: [] as TextTracks };
    try {
      const plRes = await axios.get(String(pJson.video_link), {
        headers: streamHeaders,
        timeout: 8000,
        signal,
        transformResponse: [(d: any) => d],
      });
      const plText = typeof plRes.data === "string" ? plRes.data : "";
      if (plText.includes("#EXTM3U")) {
        info = parseMasterPlaylist(plText, String(pJson.video_link));
      } else {
        // Retry once with refreshed session cookie
        const fresh = await getSession(providerContext, true);
        const pRetry = await axios.get(`${apiBase}/newtv/player.php?id=${encodeURIComponent(playId)}`, {
          headers: buildOttHeaders(ott, fresh),
          timeout: 8000,
          signal,
        });
        if (pRetry.data?.video_link) {
          pJson = pRetry.data;
          streamHeaders.Cookie = fresh.cookie;
          if (pJson.referer && /^https?:\/\//i.test(pJson.referer)) {
            streamHeaders.Referer = `${normalizeOrigin(pJson.referer, fresh.verifyBase)}/`;
          }
          const plRetry = await axios.get(String(pJson.video_link), {
            headers: streamHeaders,
            timeout: 8000,
            signal,
            transformResponse: [(d: any) => d],
          });
          if (typeof plRetry.data === "string" && plRetry.data.includes("#EXTM3U")) {
            info = parseMasterPlaylist(plRetry.data, String(pJson.video_link));
          }
        }
      }
    } catch {}

    return [
      {
        server: `Net77 ${ottName} ${info.badge}`,
        link: String(pJson.video_link),
        type: "m3u8",
        quality: info.quality,
        headers: streamHeaders,
        subtitles: info.subtitles.length > 0 ? info.subtitles : undefined,
      },
    ];
  } catch (err) {
    console.error("[Net77] getStream error:", err);
    return [];
  }
};

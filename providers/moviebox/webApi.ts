import { ProviderContext } from "../types";
import {
  base64DecodeBytes,
  base64EncodeBytes,
  hmacMd5Bytes,
  md5Hex,
  utf8ToBytes,
} from "../extractors/crypto";

export const H5_API_BASE = "https://h5-api.aoneroom.com";
export const H5_ORIGIN = "https://movieboxhd.net";
export const TV_API_BASE = "https://tv.aoneroom.com";
export const DEFAULT_MOVIEBOX_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TV_GATEWAY_SECRET_B64 = "76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O";
const STOCK_CERT_SHA256 =
  "03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410";
const MOBILE_APP_ID = "4U01pxRu278GqCZKY9";
const MOBILE_VERSION_NAME = "4.0.03.0930.03";
const MOBILE_VERSION_CODE = 50020132;

const TRAP_URL_MARKERS = [
  "macdn.aoneroom.com",
  "b164fbfb43",
  "80da52722e",
  "1c7de0bd33",
  "9a0461bc39",
  "notice.mp4",
  "please_update",
  "update_app",
];

export type H5Subject = {
  subjectId?: string;
  subjectType?: number;
  title?: string;
  description?: string;
  releaseDate?: string;
  genre?: string;
  cover?: { url?: string };
  countryName?: string;
  imdbRatingValue?: string;
  subtitles?: string;
  hasResource?: boolean;
  detailPath?: string;
  stars?: Array<{ name?: string }>;
  dubs?: Array<{
    subjectId?: string;
    lanName?: string;
    lanCode?: string;
    original?: boolean;
    detailPath?: string;
  }>;
  trailer?: { videoAddress?: { url?: string } };
};

export type H5Detail = {
  subject: H5Subject;
  resource: {
    seasons?: Array<{
      se?: number;
      maxEp?: number;
      allEp?: string;
      resolutions?: Array<{ resolution?: number; epNum?: number }>;
    }>;
  };
};

export type TvFallbackStream = {
  format: string;
  id: string;
  url: string;
  resolutions: string;
  duration: number;
  codecName: string;
  size?: string;
  vipLocked: false;
  isSameUrlMultiRes: boolean;
};

let h5BearerCache: { token: string; expiresAt: number } | null = null;
let h5BearerInflight: Promise<string | null> | null = null;
let tvBearerCache: { token: string; expiresAt: number } | null = null;
let tvBearerInflight: Promise<string | null> | null = null;

function parseJsonSafe(raw: any): any {
  if (raw == null) return null;
  if (typeof raw === "object") return raw;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

function getHeader(headers: any, target: string): string {
  if (!headers) return "";
  const lower = target.toLowerCase();
  if (typeof headers.get === "function") {
    return String(headers.get(target) || headers.get(lower) || "");
  }
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      const v = headers[key];
      return Array.isArray(v) ? String(v[0] || "") : String(v || "");
    }
  }
  return "";
}

function buildH5ClientToken(nowMs = Date.now()): string {
  const seconds = String(Math.floor(nowMs / 1000));
  const reversed = seconds.split("").reverse().join("");
  return `${seconds},${md5Hex(utf8ToBytes(reversed))}`;
}

function randomHex(len: number): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars.charAt(Math.floor(Math.random() * 16));
  }
  return out;
}

function randomUuid(): string {
  return `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-a${randomHex(3)}-${randomHex(12)}`;
}

function hasDrm(drm: any): boolean {
  if (drm == null || drm === false) return false;
  if (typeof drm === "string") return drm.trim().length > 0;
  return true;
}

export function isMovieBoxTrapUrl(url?: string): boolean {
  const lower = String(url || "").trim().toLowerCase();
  if (!lower) return true;
  if (lower.indexOf("/preview/") !== -1) return true;
  for (let i = 0; i < TRAP_URL_MARKERS.length; i++) {
    if (lower.indexOf(TRAP_URL_MARKERS[i]) !== -1) return true;
  }
  return false;
}

export function isUsableMovieBoxStream(source: any, isSeries: boolean): boolean {
  if (!source || source.vipLocked || hasDrm(source.drm)) return false;
  const url = String(source.url || "").trim();
  if (!/^https:\/\//i.test(url) || isMovieBoxTrapUrl(url)) return false;
  const dur = Number(source.duration || 0);
  if (dur > 0 && (isSeries ? dur <= 120 : dur <= 960)) return false;
  return true;
}

export function baseMediaUrl(url: string): string {
  const q = String(url || "").indexOf("?");
  return q >= 0 ? url.slice(0, q) : String(url || "");
}

function isUnauthorizedResponse(status: number, bodyText: string, json: any): boolean {
  if (status === 401) return true;
  const code = Number(json?.code);
  if (code === 401 || code === 441) return true;
  return /JWT token has expired/i.test(bodyText || String(json?.message || ""));
}

async function httpRequest(
  method: "GET" | "POST",
  url: string,
  headers: Record<string, string>,
  body: string | undefined,
  providerContext?: ProviderContext,
  signal?: AbortSignal,
  timeoutMs = 12000,
): Promise<{ status: number; headers: any; text: string; json: any }> {
  if (providerContext?.axios) {
    const res =
      method === "POST"
        ? await providerContext.axios.post(url, body || "", {
            headers,
            signal,
            timeout: timeoutMs,
            validateStatus: () => true,
          })
        : await providerContext.axios.get(url, {
            headers,
            signal,
            timeout: timeoutMs,
            validateStatus: () => true,
          });
    const text =
      typeof res.data === "string"
        ? res.data
        : res.data != null
          ? JSON.stringify(res.data)
          : "";
    return {
      status: res.status,
      headers: res.headers,
      text,
      json: parseJsonSafe(res.data),
    };
  }

  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timer: any;
  let timedOut = false;
  const onParentAbort = () => {
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {}
    }
  };
  if (signal) {
    if (signal.aborted) onParentAbort();
    else if (typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", onParentAbort);
    }
  }
  const opts: any = { method, headers };
  if (method === "POST" && body !== undefined) opts.body = body;
  if (ctrl) opts.signal = ctrl.signal;

  try {
    const tp = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        if (ctrl) {
          try {
            ctrl.abort();
          } catch {}
        }
        reject(new Error(`Timeout ${timeoutMs}ms`));
      }, timeoutMs);
    });
    const res = await Promise.race([fetch(url, opts), tp]);
    const text = await res.text();
    return {
      status: res.status,
      headers: res.headers,
      text,
      json: parseJsonSafe(text),
    };
  } catch (err) {
    if (timedOut) throw err;
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", onParentAbort);
    }
  }
}

async function fetchH5Bearer(
  userAgent: string,
  providerContext?: ProviderContext,
  signal?: AbortSignal,
  forceNew = false,
): Promise<string | null> {
  if (!forceNew && h5BearerCache && h5BearerCache.expiresAt > Date.now()) {
    return h5BearerCache.token;
  }
  if (!forceNew && h5BearerInflight) return h5BearerInflight;

  const task = (async () => {
    try {
      const res = await httpRequest(
        "GET",
        `${H5_API_BASE}/wefeed-h5api-bff/home`,
        {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Client-Info": JSON.stringify({ timezone: "Asia/Kolkata" }),
          "X-Request-Lang": "en",
          "x-site-domain": "",
          Referer: `${H5_ORIGIN}/`,
          Origin: H5_ORIGIN,
          "User-Agent": userAgent || DEFAULT_MOVIEBOX_UA,
          "X-Client-Token": buildH5ClientToken(),
        },
        undefined,
        providerContext,
        signal,
        10000,
      );
      if (res.status < 200 || res.status >= 300) return null;
      const xUser = getHeader(res.headers, "x-user");
      const token = parseJsonSafe(xUser)?.token;
      if (!token || typeof token !== "string") return null;
      h5BearerCache = { token, expiresAt: Date.now() + 25 * 60 * 1000 };
      return token;
    } catch {
      return null;
    } finally {
      h5BearerInflight = null;
    }
  })();

  if (!forceNew) h5BearerInflight = task;
  return task;
}

async function h5ApiJson(
  method: "GET" | "POST",
  pathWithQuery: string,
  options: {
    body?: string;
    detailPath?: string;
    userAgent?: string;
    providerContext?: ProviderContext;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<any | null> {
  const ua = options.userAgent || DEFAULT_MOVIEBOX_UA;
  let bearer = await fetchH5Bearer(ua, options.providerContext, options.signal, false);
  if (!bearer) return null;

  const referer = options.detailPath
    ? `${H5_ORIGIN}/detail/${encodeURIComponent(options.detailPath)}`
    : `${H5_ORIGIN}/`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await httpRequest(
      method,
      `${H5_API_BASE}${pathWithQuery}`,
      {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Client-Info": JSON.stringify({ timezone: "Asia/Kolkata" }),
        "X-Request-Lang": "en",
        "x-site-domain": "",
        Referer: referer,
        Origin: H5_ORIGIN,
        "User-Agent": ua,
        Authorization: `Bearer ${bearer}`,
      },
      options.body,
      options.providerContext,
      options.signal,
      options.timeoutMs || 12000,
    );
    if (attempt === 0 && isUnauthorizedResponse(res.status, res.text, res.json)) {
      h5BearerCache = null;
      bearer = await fetchH5Bearer(ua, options.providerContext, options.signal, true);
      if (!bearer) return null;
      continue;
    }
    if (res.status < 200 || res.status >= 300) return null;
    return res.json;
  }
  return null;
}

export async function searchSubjectsH5(
  keyword: string,
  options: {
    perPage?: number;
    subjectType?: number;
    userAgent?: string;
    providerContext?: ProviderContext;
    signal?: AbortSignal;
  } = {},
): Promise<H5Subject[]> {
  const clean = String(keyword || "").trim();
  if (!clean) return [];
  try {
    const json = await h5ApiJson("POST", "/wefeed-h5api-bff/subject/search", {
      body: JSON.stringify({
        keyword: clean,
        page: 1,
        perPage: options.perPage || 24,
        subjectType: options.subjectType || 0,
      }),
      userAgent: options.userAgent,
      providerContext: options.providerContext,
      signal: options.signal,
      timeoutMs: 10000,
    });
    if (json?.code !== 0) return [];
    const items = json?.data?.items || json?.data?.list || [];
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function getDetailH5(
  detailPath?: string,
  subjectId?: string,
  options: {
    userAgent?: string;
    providerContext?: ProviderContext;
    signal?: AbortSignal;
  } = {},
): Promise<H5Detail | null> {
  try {
    let qs = "";
    if (detailPath) qs = `detailPath=${encodeURIComponent(detailPath)}`;
    else if (subjectId) qs = `subjectId=${encodeURIComponent(subjectId)}`;
    else return null;

    const json = await h5ApiJson("GET", `/wefeed-h5api-bff/detail?${qs}`, {
      detailPath: detailPath || undefined,
      userAgent: options.userAgent,
      providerContext: options.providerContext,
      signal: options.signal,
      timeoutMs: 10000,
    });
    if (json?.code !== 0 || !json?.data?.subject) return null;
    return {
      subject: json.data.subject,
      resource: json.data.resource || {},
    };
  } catch {
    return null;
  }
}

function buildTvTrSignature(
  method: string,
  pathname: string,
  params: Array<[string, string]>,
  bodyStr: string,
  timestampMs: number,
): string {
  const sorted = params.slice().sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const qs = sorted.map(([k, v]) => `${k}=${v}`).join("&");
  const resource = qs ? `${pathname}?${qs}` : pathname;
  const bodyBytes = bodyStr ? utf8ToBytes(bodyStr) : [];
  const bodyLen = bodyBytes.length ? String(bodyBytes.length) : "";
  const bodyMd5 = bodyBytes.length
    ? md5Hex(bodyBytes.slice(0, 102400))
    : "";
  const canonical = [
    method.toUpperCase(),
    "application/json",
    "application/json;charset=UTF-8",
    bodyLen,
    String(timestampMs),
    bodyMd5,
    resource,
  ].join("\n");
  const keyBytes = base64DecodeBytes(TV_GATEWAY_SECRET_B64);
  const sig = hmacMd5Bytes(keyBytes, utf8ToBytes(canonical));
  return `${timestampMs}|2|${base64EncodeBytes(sig)}`;
}

async function tvSignedRequest(
  method: "GET" | "POST",
  pathname: string,
  params: Array<[string, string]>,
  bodyStr: string,
  token: string | null,
  providerContext?: ProviderContext,
  signal?: AbortSignal,
): Promise<{ status: number; json: any; text: string }> {
  const nowMs = Date.now();
  const tsStr = String(nowMs);
  const host = "tv.aoneroom.com";
  const allParams = params.slice();
  if (!allParams.some(([k]) => k === "host")) allParams.push(["host", host]);
  const query = allParams
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const url = `${TV_API_BASE}${pathname}?${query}`;
  const sec = Math.floor(nowMs / 1000);
  const ms = String(nowMs % 1000);
  const paddedMs = ms.length === 1 ? "00" + ms : ms.length === 2 ? "0" + ms : ms;
  const stamp = `${sec}${paddedMs}000${Math.floor(Math.random() * 999)}`;
  const buildTag = `${stamp}.${md5Hex(utf8ToBytes(`${STOCK_CERT_SHA256}oneroom${stamp}`))}`;
  const revTs = tsStr.split("").reverse().join("");
  const clientInfo = {
    package_name: "com.community.oneroom",
    version_name: MOBILE_VERSION_NAME,
    version_code: MOBILE_VERSION_CODE,
    os: "android",
    os_version: "13",
    install_ch: "ps",
    device_id: randomHex(32),
    install_store: "ps",
    gaid: randomUuid(),
    brand: "Redmi",
    model: "23078RKD5C",
    system_language: "en",
    net: "NETWORK_WIFI",
    region: "IN",
    timezone: "Asia/Kolkata",
    sp_code: "40401",
    "X-Play-Mode": "2",
    "X-Client-Build": buildTag,
  };
  const headers: Record<string, string> = {
    "User-Agent": `com.community.oneroom/${MOBILE_VERSION_CODE} (Linux; U; Android 13; en_US; 23078RKD5C; Build/TQ2A.230405.003; Cronet/135.0.7012.3)`,
    Accept: "application/json",
    "Content-Type": "application/json;charset=UTF-8",
    "X-M-Version": MOBILE_VERSION_NAME,
    "X-Sign-Version": "2.0",
    appid: MOBILE_APP_ID,
    region: "IN",
    lang: "en",
    os: "android",
    "X-Timestamp": tsStr,
    Referer: `${TV_API_BASE}/`,
    "X-Client-Token": `${tsStr},${md5Hex(utf8ToBytes(revTs))}`,
    "X-Client-Build": buildTag,
    "x-tr-signature": buildTvTrSignature(method, pathname, allParams, bodyStr, nowMs),
    "X-Play-Mode": "2",
    "X-Client-Info": JSON.stringify(clientInfo),
    "X-Client-Status": token ? "0" : "1",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  return httpRequest(
    method,
    url,
    headers,
    method === "POST" ? bodyStr : undefined,
    providerContext,
    signal,
    12000,
  );
}

async function fetchTvBearer(
  providerContext?: ProviderContext,
  signal?: AbortSignal,
  forceNew = false,
): Promise<string | null> {
  if (!forceNew && tvBearerCache && tvBearerCache.expiresAt > Date.now()) {
    return tvBearerCache.token;
  }
  if (!forceNew && tvBearerInflight) return tvBearerInflight;

  const task = (async () => {
    try {
      const res = await tvSignedRequest(
        "POST",
        "/wefeed-tv-bff/user/visitor-login",
        [],
        "{}",
        null,
        providerContext,
        signal,
      );
      const token = res.json?.data?.token;
      if (res.status < 200 || res.status >= 300 || !token || typeof token !== "string") {
        return null;
      }
      tvBearerCache = { token, expiresAt: Date.now() + 25 * 60 * 1000 };
      return token;
    } catch {
      return null;
    } finally {
      tvBearerInflight = null;
    }
  })();

  if (!forceNew) tvBearerInflight = task;
  return task;
}

export async function fetchTvBffFallback(
  subjectId: string,
  season: number,
  episode: number,
  isSeries: boolean,
  providerContext?: ProviderContext,
  signal?: AbortSignal,
): Promise<TvFallbackStream[]> {
  if (!subjectId) return [];
  try {
    let token = await fetchTvBearer(providerContext, signal, false);
    if (!token) return [];

    const params: Array<[string, string]> = [
      ["subjectId", String(subjectId)],
      ["se", isSeries && season > 0 ? String(season) : "0"],
      ["ep", isSeries && episode > 0 ? String(episode) : "0"],
      ["vipLevel", "1"],
      ["isVip", "true"],
    ];

    let res = await tvSignedRequest(
      "GET",
      "/wefeed-tv-bff/subject/play-info/v2",
      params,
      "",
      token,
      providerContext,
      signal,
    );
    if (isUnauthorizedResponse(res.status, res.text, res.json)) {
      tvBearerCache = null;
      token = await fetchTvBearer(providerContext, signal, true);
      if (!token) return [];
      res = await tvSignedRequest(
        "GET",
        "/wefeed-tv-bff/subject/play-info/v2",
        params,
        "",
        token,
        providerContext,
        signal,
      );
    }
    if (res.status < 200 || res.status >= 300 || res.json?.code !== 0) return [];

    const d = res.json?.data || {};
    const raw = [
      ...(Array.isArray(d.streams) ? d.streams : []),
      ...(Array.isArray(d.resources) ? d.resources : []),
    ];
    const usable = raw.filter((s) => isUsableMovieBoxStream(s, isSeries));
    if (!usable.length) return [];

    // Count how many distinct claimed resolutions map to the same base file URL
    // because tv.aoneroom.com often returns a single 480p file under 480/720/1080/2160 labels.
    const urlResSet = new Map<string, Set<string>>();
    for (const item of usable) {
      const base = baseMediaUrl(String(item.url || ""));
      const resLabel = String(item.resolutions || item.resolution || item.quality || "")
        .replace(/p$/i, "")
        .trim();
      if (!urlResSet.has(base)) urlResSet.set(base, new Set());
      if (resLabel) urlResSet.get(base)!.add(resLabel);
    }

    const seen = new Set<string>();
    const out: TvFallbackStream[] = [];
    for (const item of usable) {
      const url = String(item.url || "").trim();
      const base = baseMediaUrl(url);
      if (!base || seen.has(base)) continue;
      seen.add(base);
      const claimedSet = urlResSet.get(base);
      const isSameUrlMultiRes = Boolean(claimedSet && claimedSet.size > 1);
      const rawRes = isSameUrlMultiRes
        ? ""
        : String(item.resolutions || item.resolution || item.quality || "")
            .replace(/p$/i, "")
            .trim();
      const fmt = /\.mpd(\?|$)/i.test(url)
        ? "DASH"
        : /\.m3u8(\?|$)/i.test(url)
          ? "HLS"
          : String(item.format || "MP4").toUpperCase();
      out.push({
        format: fmt,
        id: String(item.resourceId || item.id || ""),
        url,
        resolutions: rawRes,
        duration: Number(item.duration || 0),
        codecName: String(item.codecName || item.codec || ""),
        size: item.size ? String(item.size) : undefined,
        vipLocked: false,
        isSameUrlMultiRes,
      });
    }
    return out;
  } catch {
    return [];
  }
}

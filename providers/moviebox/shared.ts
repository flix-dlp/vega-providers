import { ProviderContext } from "../types";
import {
  base64DecodeBytes,
  base64EncodeBytes,
  bytesToUtf8,
  hmacMd5Bytes,
  md5Hex,
  utf8ToBytes,
} from "../extractors/crypto";
import { getHeaderValue, parseJsonSafe } from "../extractors/http";
import { cachedSingleflight } from "../extractors/cache";

export const HOST_POOL = [
  "https://api.inmoviebox.com",
  "https://api4.aoneroom.com",
  "https://api3.aoneroom.com",
  "https://api6.aoneroom.com",
  "https://api5.aoneroom.com",
];

export const H5_HOST_POOL = ["https://h5-api.aoneroom.com", "https://123moviesfree.club"];
export const DASH_STREAM_REFERER = "https://sportslive.wine";

const SECRET_KEY_DEFAULT_B64 = "NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw==";
const STOCK_CERT_SHA256 = "03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410";
const BUILD_TAG_SALT = "oneroom";
const PACKAGE_NAME = "com.community.oneroom";
const VERSION_NAME = "4.0.01.0813.03";
const VERSION_CODE = 50020117;
const SESSION_CACHE_KEY = "moviebox_session_v1";
const CATALOG_TTL = 10 * 60 * 1000;
const DETAIL_TTL = 10 * 60 * 1000;

const SECRET_KEY_BYTES = (() => {
  const first = bytesToUtf8(base64DecodeBytes(SECRET_KEY_DEFAULT_B64));
  return base64DecodeBytes(first);
})();

interface MBIdentity {
  deviceId: string;
  gaid: string;
  spoofedIp: string;
  userAgent: string;
}

interface MBSession {
  token: string;
  identity: MBIdentity;
  hostIndex: number;
}

let memorySession: MBSession | null = null;
let inflightSession: Promise<MBSession> | null = null;

function randomHex(len: number): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) out += chars.charAt(Math.floor(Math.random() * 16));
  return out;
}

function createIdentity(): MBIdentity {
  const gaid = `${randomHex(8)}-${randomHex(4)}-${randomHex(4)}-${randomHex(4)}-${randomHex(12)}`;
  const ip = `49.36.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;
  return {
    deviceId: randomHex(32),
    gaid,
    spoofedIp: ip,
    userAgent: `${PACKAGE_NAME}/${VERSION_CODE} (Linux; U; Android 13; en_US; 23078RKD5C; Build/TQ2A.230405.003; Cronet/135.0.7012.3)`,
  };
}

function decodeJwtExpiry(token: string): number {
  try {
    const parts = String(token || "").split(".");
    if (parts.length < 2) return 0;
    const payload = JSON.parse(bytesToUtf8(base64DecodeBytes(parts[1])));
    return Number(payload?.exp) || 0;
  } catch {
    return 0;
  }
}

function isTokenValid(token: string): boolean {
  if (!token) return false;
  const exp = decodeJwtExpiry(token);
  return !exp || exp > Math.floor(Date.now() / 1000) + 3600;
}

function canonicalizeUrl(urlStr: string): string {
  const clean = String(urlStr || "").split("#")[0];
  let noProto = clean.replace(/^https?:\/\/[^/]+/i, "");
  if (!noProto || noProto.startsWith("?")) noProto = "/" + noProto;
  const qIdx = noProto.indexOf("?");
  const path = qIdx === -1 ? noProto : noProto.slice(0, qIdx);
  const query = qIdx === -1 ? "" : noProto.slice(qIdx + 1);
  if (!query) return path;
  const pairs = query
    .split("&")
    .filter(Boolean)
    .map((seg) => {
      const eq = seg.indexOf("=");
      if (eq === -1) return [safeDecode(seg), ""];
      return [safeDecode(seg.slice(0, eq)), safeDecode(seg.slice(eq + 1))];
    });
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return `${path}?${pairs.map((kv) => `${kv[0]}=${kv[1]}`).join("&")}`;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, "%20"));
  } catch {
    return s;
  }
}

export function buildSignedHeaders(
  method: string,
  url: string,
  body: string | null,
  identity: MBIdentity,
  token: string
): Record<string, string> {
  const ts = Date.now();
  const accept = "application/json";
  const contentType = body !== null ? "application/json; charset=utf-8" : "application/json";
  const rev = String(ts).split("").reverse().join("");
  const clientToken = `${ts},${md5Hex(utf8ToBytes(rev))}`;

  const sec = Math.floor(ts / 1000);
  const ms = String(ts % 1000).padStart(3, "0");
  const stamp = `${sec}${ms}000${Math.floor(Math.random() * 1000)}`;
  const buildTag = `${stamp}.${md5Hex(utf8ToBytes(STOCK_CERT_SHA256 + BUILD_TAG_SALT + stamp))}`;

  let bodyLength = "";
  let bodyHash = "";
  if (body !== null && body !== "") {
    const allBytes = utf8ToBytes(body);
    bodyLength = String(allBytes.length);
    bodyHash = md5Hex(allBytes.length > 102400 ? allBytes.slice(0, 102400) : allBytes);
  }
  const canonical = [method.toUpperCase(), accept, contentType, bodyLength, String(ts), bodyHash, canonicalizeUrl(url)].join(
    "\n"
  );
  const sig = `${ts}|2|${base64EncodeBytes(hmacMd5Bytes(SECRET_KEY_BYTES, utf8ToBytes(canonical)))}`;

  const clientInfo = JSON.stringify({
    package_name: PACKAGE_NAME,
    version_name: VERSION_NAME,
    version_code: VERSION_CODE,
    os: "android",
    os_version: "13",
    install_ch: "ps",
    device_id: identity.deviceId,
    install_store: "ps",
    gaid: identity.gaid,
    brand: "Redmi",
    model: "23078RKD5C",
    system_language: "en",
    net: "NETWORK_WIFI",
    region: "US",
    timezone: "Asia/Kolkata",
    sp_code: "40401",
    "X-Play-Mode": "2",
    "X-Client-Build": buildTag,
  });

  const headers: Record<string, string> = {
    "User-Agent": identity.userAgent,
    Accept: accept,
    "Content-Type": contentType,
    "x-client-token": clientToken,
    "x-tr-signature": sig,
    "x-client-build": buildTag,
    "x-client-info": clientInfo,
    "x-client-status": "0",
    "x-forwarded-for": identity.spoofedIp,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function absorbXUser(headers: any, session: MBSession): void {
  const xUser = getHeaderValue(headers, "x-user");
  if (!xUser) return;
  const parsed = parseJsonSafe(xUser);
  if (parsed && parsed.token) session.token = String(parsed.token);
}

export async function ensureSession(
  providerContext: ProviderContext,
  forceRefresh = false
): Promise<MBSession> {
  const { axios, kvStore } = providerContext;
  if (!forceRefresh && memorySession && isTokenValid(memorySession.token)) {
    return memorySession;
  }
  if (!forceRefresh && inflightSession) return inflightSession;

  const task = (async () => {
    if (!forceRefresh && kvStore) {
      try {
        const cached = await kvStore.get<MBSession>(SESSION_CACHE_KEY);
        if (cached && cached.token && cached.identity && isTokenValid(cached.token)) {
          memorySession = cached;
          return cached;
        }
      } catch {}
    }

    const session: MBSession = {
      token: "",
      identity: memorySession?.identity || createIdentity(),
      hostIndex: memorySession?.hostIndex || 0,
    };

    for (let i = 0; i < 2; i++) {
      const idx = (session.hostIndex + i) % HOST_POOL.length;
      const url = `${HOST_POOL[idx]}/wefeed-mobile-bff/user-api/visitor-login`;
      try {
        const res = await axios.post(url, "{}", {
          headers: buildSignedHeaders("POST", url, "{}", session.identity, ""),
          timeout: 5000,
          validateStatus: () => true,
        });
        absorbXUser(res.headers, session);
        const data = parseJsonSafe(res.data);
        if (data?.data?.token) {
          session.token = String(data.data.token);
          session.hostIndex = idx;
          break;
        }
        if (session.token) {
          session.hostIndex = idx;
          break;
        }
      } catch {}
    }

    memorySession = session;
    if (kvStore && session.token) {
      try {
        await kvStore.set(SESSION_CACHE_KEY, session);
      } catch {}
    }
    return session;
  })();

  inflightSession = task;
  try {
    return await task;
  } finally {
    if (inflightSession === task) inflightSession = null;
  }
}

export async function mbRequest(
  method: "GET" | "POST",
  path: string,
  bodyObj: any,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  timeoutMs = 5500
): Promise<any> {
  const { axios } = providerContext;
  const bodyStr = bodyObj != null ? JSON.stringify(bodyObj) : null;

  async function attempt(session: MBSession): Promise<{ data: any; authErr: boolean }> {
    for (let i = 0; i < 2; i++) {
      const idx = (session.hostIndex + i) % HOST_POOL.length;
      const url = `${HOST_POOL[idx]}${path}`;
      try {
        const headers = buildSignedHeaders(method, url, bodyStr, session.identity, session.token);
        const res =
          method === "POST"
            ? await axios.post(url, bodyStr, { headers, timeout: timeoutMs, signal, validateStatus: () => true })
            : await axios.get(url, { headers, timeout: timeoutMs, signal, validateStatus: () => true });
        absorbXUser(res.headers, session);
        if (res.status === 401) return { data: null, authErr: true };
        if (res.status < 200 || res.status >= 300) continue;
        const json = parseJsonSafe(res.data);
        if (json && typeof json.code === "number" && json.code !== 0) {
          if (/token|auth|login/i.test(String(json.message || ""))) {
            return { data: null, authErr: true };
          }
          continue;
        }
        session.hostIndex = idx;
        return { data: json, authErr: false };
      } catch {}
    }
    return { data: null, authErr: false };
  }

  let session = await ensureSession(providerContext, false);
  let res = await attempt(session);
  if (res.authErr) {
    session = await ensureSession(providerContext, true);
    res = await attempt(session);
  }
  return res.data;
}

export async function getMbTabOperating(
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any[]> {
  return cachedSingleflight(
    "mb_tab_op_v1",
    CATALOG_TTL,
    async () => {
      const res = await mbRequest("GET", "/wefeed-mobile-bff/tab-operating?page=1&tabId=0&version=", null, providerContext, signal, 5500);
      return Array.isArray(res?.data?.items) ? res.data.items : [];
    },
    { kvStore: providerContext.kvStore, persist: true, shouldCache: (r) => Array.isArray(r) && r.length > 0 }
  );
}

export async function getMbRankingList(
  catType: string,
  page: number,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any[]> {
  return cachedSingleflight(
    `mb_rank_${catType}_${page}`,
    CATALOG_TTL,
    async () => {
      const res = await mbRequest(
        "GET",
        `/wefeed-mobile-bff/tab/ranking-list?tabId=0&categoryType=${encodeURIComponent(catType)}&page=${page}&perPage=20`,
        null,
        providerContext,
        signal,
        5500
      );
      return Array.isArray(res?.data?.subjects) ? res.data.subjects : [];
    },
    { kvStore: providerContext.kvStore, persist: page === 1, shouldCache: (r) => Array.isArray(r) && r.length > 0 }
  );
}

export async function getMbSubjectDetail(
  subjectId: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  return cachedSingleflight(
    `mb_det_${subjectId}`,
    DETAIL_TTL,
    async () => {
      const res = await mbRequest(
        "GET",
        `/wefeed-mobile-bff/subject-api/get?subjectId=${encodeURIComponent(subjectId)}`,
        null,
        providerContext,
        signal,
        5000
      );
      return res?.data || null;
    },
    { shouldCache: (d) => Boolean(d && d.subjectId) }
  );
}

export function isPlaceholderStream(url: string): boolean {
  const lower = String(url || "").toLowerCase();
  if (!lower) return true;
  if (lower.includes("macdn.aoneroom.com") && lower.includes("/other/")) return true;
  if (
    lower.includes("b164fbfb4347792950bdfbfb563d39d9") ||
    lower.includes("1c7de0bd3393702d9191801f15f88f8d") ||
    lower.includes("9a0461bc39da389663bf3dbb17091d3f")
  ) {
    return true;
  }
  return /\/notice\.mp4(?:$|[?#])/i.test(lower);
}

export function isPreviewStream(url: string): boolean {
  return /\/preview\//i.test(String(url || ""));
}

export function isDummySubtitle(cap: any): boolean {
  if (!cap || !cap.url) return true;
  const u = String(cap.url).toLowerCase();
  if (u.includes("aa348f2541d13ffe")) return true;
  const size = parseInt(String(cap.size || "0"), 10) || 0;
  if (size > 0 && size <= 50) return true;
  const lan = String(cap.lanName || "").trim().toLowerCase();
  return lan === "in" && (size === 0 || size <= 100);
}

export function extractDetailPath(subjectData: any): string {
  if (!subjectData) return "";
  if (subjectData.detailPath) return String(subjectData.detailPath).trim();
  const detailUrl = String(subjectData.detailUrl || "").split("?")[0].replace(/\/+$/, "");
  if (!detailUrl) return "";
  const idx = detailUrl.lastIndexOf("/");
  return idx === -1 ? detailUrl : detailUrl.slice(idx + 1);
}

export function extractPolicyResource(signCookie: string | null): string | null {
  if (!signCookie) return null;
  const edgeMatch = signCookie.match(/Edge-Cache-Cookie=urlprefix=([^:;\s]+)/);
  if (edgeMatch) {
    try {
      const decoded = bytesToUtf8(base64DecodeBytes(edgeMatch[1])).replace(/\/+$/, "");
      if (/^https?:\/\//i.test(decoded)) return `${decoded}/index.mpd`;
    } catch {}
  }
  const cfMatch = signCookie.match(/CloudFront-Policy=([^;]+)/);
  if (cfMatch) {
    try {
      const raw = cfMatch[1].replace(/~/g, "/").replace(/_/g, "=").replace(/-/g, "+");
      const root = JSON.parse(bytesToUtf8(base64DecodeBytes(raw)));
      const res = root?.Statement?.[0]?.Resource;
      if (typeof res === "string") {
        const trimmed = res.replace(/[*/]+$/, "");
        return /\.mpd$/i.test(trimmed) ? trimmed : `${trimmed}/index.mpd`;
      }
    } catch {}
  }
  return null;
}

export function buildMediaHeaders(
  url: string,
  signCookie: string | null,
  signHeaderKey: string,
  mediaReferer: string,
  mediaOrigin: string,
  ua: string
): Record<string, string> {
  const isAdaptive = /\.(mpd|m3u8)(?:$|[?#])/i.test(url);
  const isDirectMp4 = /\.mp4(?:$|[?#])/i.test(url);
  if (isDirectMp4 && !signCookie && !mediaReferer) return {};
  const headers: Record<string, string> = {
    "User-Agent":
      isAdaptive || mediaReferer
        ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36"
        : ua,
    Accept: "*/*",
  };
  if (mediaReferer) {
    headers.Referer = mediaReferer;
    if (mediaOrigin) headers.Origin = mediaOrigin;
  } else if (isAdaptive) {
    headers.Referer = DASH_STREAM_REFERER;
  }
  if (signCookie) headers[signHeaderKey || "Cookie"] = signCookie;
  return headers;
}

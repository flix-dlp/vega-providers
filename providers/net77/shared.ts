import { ProviderContext } from "../types";
import { base64DecodeUtf8 } from "../extractors/crypto";
import { extractCookieFromHeaders, getHeaderValue, parseJsonSafe } from "../extractors/http";

export const VERIFY_FALLBACK_BASES = ["https://net89.cc", "https://net52.cc"];
export const DEFAULT_API_BASE = "https://tv.imgcdn.kim";
export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0";

export const OTT_PLATFORMS = [
  { id: "nf", name: "Netflix" },
  { id: "pv", name: "Prime Video" },
  { id: "hs", name: "Hotstar" },
];

const API_DISCOVERY_HOSTS = [
  "https://mobiledetect.app",
  "https://mobidetect.art",
  "https://mobiledetects.com",
  "https://mobidetect.cc",
  "https://mobidetect.live",
  "https://mobidetect.vip",
  "https://mobidetect.xyz",
];

const SESSION_CACHE_KEY = "net77_session_v1";
const API_BASE_CACHE_KEY = "net77_apibase_v1";
const SESSION_TTL = 20 * 60 * 60 * 1000;

export interface Net77Session {
  cookie: string;
  verifyBase: string;
  ts: number;
}

export function normalizeOrigin(urlStr: string, fallback: string): string {
  const m = String(urlStr || "").match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : fallback;
}

export function resolvePosterUrl(template: string | undefined, id: string, ott: string): string {
  if (template && template.includes("------------------")) {
    return template.replace("------------------", id);
  }
  if (ott === "hs") return `https://imgcdn.kim/hs/v/166/${id}.jpg`;
  return `https://imgcdn.kim/poster/v/${id}.jpg`;
}

export function generateUuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function getApiBase(providerContext: ProviderContext, forceRefresh = false): Promise<string> {
  const { axios, kvStore } = providerContext;
  if (!forceRefresh && kvStore) {
    try {
      const cached = await kvStore.get<{ base: string; ts: number }>(API_BASE_CACHE_KEY);
      if (cached && cached.base && Date.now() - cached.ts < SESSION_TTL) {
        return cached.base;
      }
    } catch {}
  }
  if (!forceRefresh) return DEFAULT_API_BASE;

  const probes = API_DISCOVERY_HOSTS.map(async (host) => {
    try {
      const res = await axios.get(`${host}/checknewtv.php`, {
        headers: {
          "X-Requested-With": "NetmirrorNewTV v1.0",
          "User-Agent": USER_AGENT,
          Accept: "application/json",
        },
        timeout: 4500,
      });
      const json = parseJsonSafe(res.data);
      if (json && json.token_hash) {
        return base64DecodeUtf8(String(json.token_hash)).replace(/\/+$/, "");
      }
    } catch {}
    return "";
  });

  const results = await Promise.all(probes);
  const found = results.find(Boolean) || DEFAULT_API_BASE;
  if (kvStore && found) {
    try {
      await kvStore.set(API_BASE_CACHE_KEY, { base: found, ts: Date.now() });
    } catch {}
  }
  return found;
}

async function postVerifyHandshake(
  startOrigin: string,
  formBody: string,
  providerContext: ProviderContext
): Promise<Net77Session | null> {
  const { axios } = providerContext;
  let currentUrl = `${startOrigin.replace(/\/+$/, "")}/verify.php`;
  for (let hop = 0; hop < 3; hop++) {
    const curOrigin = normalizeOrigin(currentUrl, startOrigin);
    try {
      const res = await axios.post(currentUrl, formBody, {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: curOrigin,
          Referer: `${curOrigin}/verify2`,
          "User-Agent": USER_AGENT,
        },
        maxRedirects: 0,
        validateStatus: () => true,
        timeout: 7000,
      });
      const cookie = extractCookieFromHeaders(res.headers, "t_hash_t");
      if (cookie) {
        return { cookie, verifyBase: curOrigin, ts: Date.now() };
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = getHeaderValue(res.headers, "location");
        if (loc) {
          const nextUrl = /^https?:\/\//i.test(loc)
            ? loc
            : loc.startsWith("/")
              ? `${curOrigin}${loc}`
              : `${curOrigin}/${loc}`;
          if (nextUrl !== currentUrl) {
            currentUrl = nextUrl;
            continue;
          }
        }
      }
    } catch {}
    break;
  }
  return null;
}

export async function getSession(
  providerContext: ProviderContext,
  forceRefresh = false
): Promise<Net77Session> {
  const { kvStore } = providerContext;
  if (!forceRefresh && kvStore) {
    try {
      const cached = await kvStore.get<Net77Session>(SESSION_CACHE_KEY);
      if (cached && cached.cookie && Date.now() - cached.ts < SESSION_TTL) {
        return cached;
      }
    } catch {}
  }
  const formBody = `g-recaptcha-response=${encodeURIComponent(generateUuid())}`;
  for (const origin of VERIFY_FALLBACK_BASES) {
    const sess = await postVerifyHandshake(origin, formBody, providerContext);
    if (sess) {
      if (kvStore) {
        try {
          await kvStore.set(SESSION_CACHE_KEY, sess);
        } catch {}
      }
      return sess;
    }
  }
  return { cookie: "", verifyBase: VERIFY_FALLBACK_BASES[0], ts: 0 };
}

export function buildOttHeaders(ott: string, session: Net77Session): Record<string, string> {
  let rawCookie = session.cookie.replace(/^t_hash_t=/, "");
  try {
    rawCookie = decodeURIComponent(rawCookie);
  } catch {}
  return {
    "Cache-Control": "no-cache, no-store, must-revalidate",
    Pragma: "no-cache",
    Expires: "0",
    "X-Requested-With": "NetmirrorNewTV v1.0",
    "User-Agent": USER_AGENT,
    Accept: "application/json, text/plain, */*",
    Ott: ott,
    Cookie: session.cookie,
    Usertoken: rawCookie,
    Lastep: "",
    Referer: `${session.verifyBase}/`,
  };
}

export async function net77GetJson(
  path: string,
  ott: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ data: any; session: Net77Session; apiBase: string }> {
  const { axios } = providerContext;
  let session = await getSession(providerContext, false);
  let apiBase = await getApiBase(providerContext, false);

  try {
    const res = await axios.get(`${apiBase}${path}`, {
      headers: buildOttHeaders(ott, session),
      timeout: 8000,
      signal,
    });
    const parsed = parseJsonSafe(res.data);
    if (parsed) return { data: parsed, session, apiBase };
  } catch {}

  apiBase = await getApiBase(providerContext, true);
  session = await getSession(providerContext, true);
  const res2 = await axios.get(`${apiBase}${path}`, {
    headers: buildOttHeaders(ott, session),
    timeout: 8000,
    signal,
  });
  return { data: parseJsonSafe(res2.data) || {}, session, apiBase };
}

export function encodeLink(ott: string, id: string): string {
  return `${ott}|${id}`;
}

export function decodeLink(raw: string): { ott: string; id: string } {
  const s = String(raw || "");
  const idx = s.indexOf("|");
  if (idx > 0) {
    return { ott: s.slice(0, idx), id: s.slice(idx + 1) };
  }
  return { ott: "nf", id: s };
}

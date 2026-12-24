import { ProviderContext } from "../types";
import { base64DecodeUtf8 } from "../extractors/crypto";
import { extractCookieFromHeaders, getHeaderValue, parseJsonSafe } from "../extractors/http";
import { cachedSingleflight } from "../extractors/cache";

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
const MAIN_TTL = 15 * 60 * 1000;
const POST_TTL = 24 * 60 * 60 * 1000;

export interface Net77Session {
  cookie: string;
  verifyBase: string;
  ts: number;
}

// Gentle global semaphore so parallel home rows don't trigger tv.imgcdn.kim throttling
let activeNet77 = 0;
const net77Queue: (() => void)[] = [];
const MAX_CONCURRENT_NET77 = 8;

async function withNet77Slot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeNet77 >= MAX_CONCURRENT_NET77) {
    await new Promise<void>((resolve) => net77Queue.push(resolve));
  }
  activeNet77++;
  try {
    return await fn();
  } finally {
    activeNet77--;
    const next = net77Queue.shift();
    if (next) next();
  }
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
  if (!forceRefresh) {
    return cachedSingleflight(
      API_BASE_CACHE_KEY,
      SESSION_TTL,
      async () => DEFAULT_API_BASE,
      { kvStore, persist: false }
    );
  }

  return cachedSingleflight(
    API_BASE_CACHE_KEY,
    SESSION_TTL,
    async () => {
      const probes = API_DISCOVERY_HOSTS.map(async (host) => {
        try {
          const res = await axios.get(`${host}/checknewtv.php`, {
            headers: {
              "X-Requested-With": "NetmirrorNewTV v1.0",
              "User-Agent": USER_AGENT,
              Accept: "application/json",
            },
            timeout: 3000,
          });
          const json = parseJsonSafe(res.data);
          if (json && json.token_hash) {
            return base64DecodeUtf8(String(json.token_hash)).replace(/\/+$/, "");
          }
        } catch {}
        return "";
      });
      const results = await Promise.all(probes);
      return results.find(Boolean) || DEFAULT_API_BASE;
    },
    { kvStore, persist: true, force: true, shouldCache: (b) => Boolean(b) }
  );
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
        timeout: 5500,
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
  return cachedSingleflight(
    SESSION_CACHE_KEY,
    SESSION_TTL,
    async () => {
      const formBody = `g-recaptcha-response=${encodeURIComponent(generateUuid())}`;
      for (const origin of VERIFY_FALLBACK_BASES) {
        const sess = await postVerifyHandshake(origin, formBody, providerContext);
        if (sess) return sess;
      }
      return { cookie: "", verifyBase: VERIFY_FALLBACK_BASES[0], ts: 0 };
    },
    {
      kvStore: providerContext.kvStore,
      persist: true,
      force: forceRefresh,
      shouldCache: (s) => Boolean(s && s.cookie),
    }
  );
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
  signal?: AbortSignal,
  timeoutMs = 5500,
  allowRefresh = true
): Promise<{ data: any; session: Net77Session; apiBase: string }> {
  const { axios } = providerContext;
  let session = await getSession(providerContext, false);
  let apiBase = await getApiBase(providerContext, false);

  try {
    const res = await withNet77Slot(() =>
      axios.get(`${apiBase}${path}`, {
        headers: buildOttHeaders(ott, session),
        timeout: timeoutMs,
        signal,
        validateStatus: () => true,
      })
    );
    const parsed = parseJsonSafe(res.data);
    if (res.status >= 200 && res.status < 300 && parsed) {
      return { data: parsed, session, apiBase };
    }
    if (!allowRefresh) {
      return { data: parsed || {}, session, apiBase };
    }
  } catch {
    if (!allowRefresh) {
      return { data: {}, session, apiBase };
    }
  }

  apiBase = await getApiBase(providerContext, true);
  session = await getSession(providerContext, true);
  const res2 = await withNet77Slot(() =>
    axios.get(`${apiBase}${path}`, {
      headers: buildOttHeaders(ott, session),
      timeout: timeoutMs,
      signal,
    })
  );
  return { data: parseJsonSafe(res2.data) || {}, session, apiBase };
}

export async function getNet77Main(
  ott: string,
  section: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  return cachedSingleflight(
    `net77_main_${ott}_${section}`,
    MAIN_TTL,
    async () => {
      const { data } = await net77GetJson(
        `/newtv/main.php?p=${encodeURIComponent(section)}`,
        ott,
        providerContext,
        signal,
        5500,
        true
      );
      return data;
    },
    { kvStore: providerContext.kvStore, persist: true, shouldCache: (d) => Boolean(d && Array.isArray(d.post) && d.post.length > 0) }
  );
}

export async function getNet77PostCached(
  ott: string,
  id: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  allowRefresh = true
): Promise<any> {
  return cachedSingleflight(
    `net77_post_${ott}_${id}`,
    POST_TTL,
    async () => {
      const { data } = await net77GetJson(
        `/newtv/post.php?id=${encodeURIComponent(id)}`,
        ott,
        providerContext,
        signal,
        4500,
        allowRefresh
      );
      return data;
    },
    {
      kvStore: providerContext.kvStore,
      persist: true,
      shouldCache: (p) => Boolean(p && (p.title || p.title_name || p.t)),
    }
  );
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

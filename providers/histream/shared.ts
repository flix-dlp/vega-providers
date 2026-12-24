import { ProviderContext } from "../types";
import { extractCookieFromHeaders, parseJsonSafe } from "../extractors/http";
import { cachedSingleflight } from "../extractors/cache";

export const HISTREAM_HOSTS = ["https://histream.lol", "https://histream.app"];
export const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SESSION_CACHE_KEY = "histream_session_v1";
const SESSION_TTL = 10 * 60 * 60 * 1000;
const HOME_TTL = 10 * 60 * 1000;
const TITLE_TTL = 10 * 60 * 1000;

export interface HiStreamSession {
  baseUrl: string;
  cookie: string;
  ts: number;
}

export async function ensureHiStreamSession(
  providerContext: ProviderContext,
  forceRefresh = false
): Promise<HiStreamSession> {
  const { axios, kvStore } = providerContext;
  return cachedSingleflight(
    SESSION_CACHE_KEY,
    SESSION_TTL,
    async () => {
      for (const baseUrl of HISTREAM_HOSTS) {
        try {
          const res = await axios.get(`${baseUrl}/enter`, {
            headers: {
              "User-Agent": DEFAULT_UA,
              Referer: `${baseUrl}/`,
              Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            },
            maxRedirects: 0,
            validateStatus: () => true,
            timeout: 5500,
          });
          const cookie = extractCookieFromHeaders(res.headers, "hs_pass");
          if (cookie) {
            return { baseUrl, cookie, ts: Date.now() };
          }
        } catch {}
      }
      return { baseUrl: HISTREAM_HOSTS[0], cookie: "", ts: 0 };
    },
    { kvStore, persist: true, force: forceRefresh, shouldCache: (s) => Boolean(s && s.cookie) }
  );
}

export async function hiStreamGetJson(
  path: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  timeoutMs = 5500
): Promise<any> {
  const { axios } = providerContext;
  let sess = await ensureHiStreamSession(providerContext, false);
  const makeReq = async (s: HiStreamSession) => {
    const headers: Record<string, string> = {
      "User-Agent": DEFAULT_UA,
      Accept: "application/json, text/plain, */*",
      Referer: `${s.baseUrl}/`,
    };
    if (s.cookie) headers.Cookie = s.cookie;
    const res = await axios.get(`${s.baseUrl}${path}`, {
      headers,
      timeout: timeoutMs,
      signal,
      validateStatus: () => true,
    });
    const parsed = parseJsonSafe(res.data);
    return { status: res.status, parsed };
  };

  let res = await makeReq(sess);
  if (
    !res.parsed ||
    res.status === 401 ||
    res.status === 403 ||
    res.status === 302 ||
    res.status === 404
  ) {
    sess = await ensureHiStreamSession(providerContext, true);
    res = await makeReq(sess);
  }
  return res.parsed;
}

export async function getHiStreamHome(
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  return cachedSingleflight(
    "histream_home_v1",
    HOME_TTL,
    () => hiStreamGetJson("/sapi/home", providerContext, signal, 6000),
    {
      kvStore: providerContext.kvStore,
      persist: true,
      shouldCache: (h) => Boolean(h && (h.trending || h.movies || h.rows)),
    }
  );
}

export async function getHiStreamTitle(
  id: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  return cachedSingleflight(
    `histream_t_${id}`,
    TITLE_TTL,
    () => hiStreamGetJson(`/sapi/t?c=${encodeURIComponent(id)}`, providerContext, signal, 5500),
    { shouldCache: (t) => Boolean(t && Array.isArray(t.groups)) }
  );
}

export function formatBytes(bytes: number | null | undefined): string {
  const n = Number(bytes);
  if (!n || !isFinite(n) || n <= 0) return "";
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
  return `${Math.round(n / 1048576)} MB`;
}

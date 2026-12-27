import { ProviderContext } from "../types";
import { aes128CbcDecryptBase64, base64DecodeBytes, utf8ToBytes } from "../extractors/crypto";
import { parseJsonSafe } from "../extractors/http";
import { cachedSingleflight } from "../extractors/cache";

export const CASTLE_BASES: string[] = [
  "https://api.hwnou.com",
  "https://api.flucn.com",
  "https://api.fszcxy.com",
  "https://api.hlowb.com",
  "https://api.castlemov.in",
];
export const CASTLE_BASE = CASTLE_BASES[0];
let activeCastleBase = CASTLE_BASES[0];

export const PKG = "com.external.castle";
export const CHANNEL = "IndiaA";
export const CLIENT = "1";
export const LANG = "en-US";
const SEC_KEY_CACHE = "castle_sec_key_v1";
const SEC_KEY_TTL = 6 * 60 * 60 * 1000;
const HOME_CACHE = "castle_home_v1";
const HOME_TTL = 10 * 60 * 1000;
const DETAIL_TTL = 10 * 60 * 1000;

export const API_HEADERS: Record<string, string> = {
  "User-Agent": "okhttp/4.9.0",
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
};

// Matches AnyFilm DownloadHeaders.kt (CASTLE_UA = "okhttp/4.9.0") to prevent CDN 403 downloads
export const PLAYBACK_HEADERS: Record<string, string> = {
  "User-Agent": "okhttp/4.9.0",
  Accept: "*/*",
  "Accept-Language": "en-US,en;q=0.9",
};

function getOrderedBases(): string[] {
  return [activeCastleBase, ...CASTLE_BASES.filter((b) => b !== activeCastleBase)];
}

function replaceCastleBase(url: string, base: string): string {
  for (const known of CASTLE_BASES) {
    if (url.startsWith(known)) return base + url.slice(known.length);
  }
  return url.startsWith("http") ? url : base + (url.startsWith("/") ? url : `/${url}`);
}

export function extractCipher(data: any): string {
  if (data && typeof data === "object" && typeof data.data === "string") {
    return data.data.trim();
  }
  if (typeof data === "string") {
    const trimmed = data.trim();
    const parsed = parseJsonSafe(trimmed);
    if (parsed && typeof parsed.data === "string") return parsed.data.trim();
    return trimmed;
  }
  throw new Error("Empty Castle cipher response");
}

export function extractDataBlock(obj: any): any {
  if (obj && obj.data && typeof obj.data === "object") return obj.data;
  return obj || {};
}

export function decryptCastle(cipher: string, secKey: string): any {
  const keyBytes = base64DecodeBytes(secKey);
  const saltBytes = utf8ToBytes("T!BgJB");
  let keyIv = keyBytes.concat(saltBytes);
  while (keyIv.length < 16) keyIv.push(0);
  if (keyIv.length > 16) keyIv = keyIv.slice(0, 16);
  const plain = aes128CbcDecryptBase64(cipher, keyIv, keyIv);
  if (!plain) throw new Error("Empty decrypted Castle payload");
  return JSON.parse(plain.replace(/:\s*(\d{15,})\b/g, ':"$1"'));
}

export async function getSecurityKey(
  providerContext: ProviderContext,
  forceRefresh = false
): Promise<string> {
  const { axios, kvStore } = providerContext;
  return cachedSingleflight(
    SEC_KEY_CACHE,
    SEC_KEY_TTL,
    async () => {
      let lastErr: unknown = null;
      for (const base of getOrderedBases()) {
        try {
          const url = `${base}/v0.1/system/getSecurityKey/1?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}`;
          const res = await axios.get(url, { headers: API_HEADERS, timeout: 7000 });
          const json = parseJsonSafe(res.data);
          if (!json || json.code !== 200 || !json.data) {
            throw new Error("Castle security key error");
          }
          activeCastleBase = base;
          return String(json.data);
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error("Castle security key error across all hosts");
    },
    { kvStore, persist: true, force: forceRefresh, shouldCache: (k) => Boolean(k) }
  );
}

export async function castleGetDecrypted(
  url: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const { axios } = providerContext;
  let secKey = await getSecurityKey(providerContext, false);
  let lastErr: unknown = null;
  for (const base of getOrderedBases()) {
    const targetUrl = replaceCastleBase(url, base);
    try {
      const res = await axios.get(targetUrl, {
        headers: API_HEADERS,
        timeout: 8000,
        signal,
        transformResponse: [(d: any) => d],
      });
      try {
        const dec = decryptCastle(extractCipher(res.data), secKey);
        activeCastleBase = base;
        return dec;
      } catch {
        secKey = await getSecurityKey(providerContext, true);
        const retry = await axios.get(replaceCastleBase(url, activeCastleBase), {
          headers: API_HEADERS,
          timeout: 8000,
          signal,
          transformResponse: [(d: any) => d],
        });
        return decryptCastle(extractCipher(retry.data), secKey);
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Castle GET failed across all hosts");
}

export async function castlePostDecrypted(
  url: string,
  body: Record<string, any>,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const { axios } = providerContext;
  let secKey = await getSecurityKey(providerContext, false);
  const headers = { ...API_HEADERS, "Content-Type": "application/json" };
  let lastErr: unknown = null;
  for (const base of getOrderedBases()) {
    const targetUrl = replaceCastleBase(url, base);
    try {
      const res = await axios.post(targetUrl, body, {
        headers,
        timeout: 8000,
        signal,
        transformResponse: [(d: any) => d],
      });
      try {
        const dec = decryptCastle(extractCipher(res.data), secKey);
        activeCastleBase = base;
        return dec;
      } catch {
        secKey = await getSecurityKey(providerContext, true);
        const retry = await axios.post(replaceCastleBase(url, activeCastleBase), body, {
          headers,
          timeout: 8000,
          signal,
          transformResponse: [(d: any) => d],
        });
        return decryptCastle(extractCipher(retry.data), secKey);
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Castle POST failed across all hosts");
}

export async function getCastleHomeRows(
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any[]> {
  return cachedSingleflight(
    HOME_CACHE,
    HOME_TTL,
    async () => {
      const url = `${CASTLE_BASE}/film-api/v0.1/category/home?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}&packageName=${PKG}&mode=1&locationId=1001&page=1&size=25`;
      const dec = await castleGetDecrypted(url, providerContext, signal);
      const rows = extractDataBlock(dec).rows;
      return Array.isArray(rows) ? rows : [];
    },
    { kvStore: providerContext.kvStore, persist: true, shouldCache: (r) => Array.isArray(r) && r.length > 0 }
  );
}

export async function getCastleDetail(
  movieId: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  return cachedSingleflight(
    `castle_det_${movieId}`,
    DETAIL_TTL,
    async () => {
      const url =
        `${CASTLE_BASE}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}` +
        `&lang=${LANG}&movieId=${encodeURIComponent(movieId)}&packageName=${PKG}`;
      const dec = await castleGetDecrypted(url, providerContext, signal);
      return extractDataBlock(dec);
    },
    { shouldCache: (d) => Boolean(d && (d.id || d.title)) }
  );
}

export function isAdultCastleItem(row: any): boolean {
  if (!row) return false;
  const adultWords = ["erotic", "adult", "18+", "nsfw", "softcore", "porn", "xxx"];
  const hay = [
    row.name,
    row.title,
    row.movieTypeName,
    ...(Array.isArray(row.tags) ? row.tags : []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return adultWords.some((w) => hay.includes(w));
}

export function pickCastleImage(row: any): string {
  return String(row?.coverVerticalImage || row?.coverImage || row?.coverHorizontalImage || "");
}

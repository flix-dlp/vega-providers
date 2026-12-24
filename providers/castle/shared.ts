import { ProviderContext } from "../types";
import { aes128CbcDecryptBase64, base64DecodeBytes, utf8ToBytes } from "../extractors/crypto";
import { parseJsonSafe } from "../extractors/http";

export const CASTLE_BASE = "https://api.hlowb.com";
export const PKG = "com.external.castle";
export const CHANNEL = "IndiaA";
export const CLIENT = "1";
export const LANG = "en-US";
const SEC_KEY_CACHE = "castle_sec_key_v1";
const SEC_KEY_TTL = 6 * 60 * 60 * 1000;

export const API_HEADERS: Record<string, string> = {
  "User-Agent": "okhttp/4.9.3",
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: CASTLE_BASE,
};

export const PLAYBACK_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
  Accept: "video/webm,video/ogg,video/*;q=0.9,application/ogg;q=0.7,audio/*;q=0.6,*/*;q=0.5",
  "Accept-Language": "en-US,en;q=0.9",
  "Sec-Fetch-Dest": "video",
  "Sec-Fetch-Mode": "no-cors",
  "Sec-Fetch-Site": "cross-site",
  DNT: "1",
};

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
  if (!forceRefresh && kvStore) {
    try {
      const cached = await kvStore.get<{ key: string; ts: number }>(SEC_KEY_CACHE);
      if (cached && cached.key && Date.now() - cached.ts < SEC_KEY_TTL) {
        return cached.key;
      }
    } catch {}
  }
  const url = `${CASTLE_BASE}/v0.1/system/getSecurityKey/1?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}`;
  const res = await axios.get(url, { headers: API_HEADERS, timeout: 10000 });
  const json = parseJsonSafe(res.data);
  if (!json || json.code !== 200 || !json.data) {
    throw new Error("Castle security key error");
  }
  const key = String(json.data);
  if (kvStore) {
    try {
      await kvStore.set(SEC_KEY_CACHE, { key, ts: Date.now() });
    } catch {}
  }
  return key;
}

export async function castleGetDecrypted(
  url: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const { axios } = providerContext;
  let secKey = await getSecurityKey(providerContext, false);
  const res = await axios.get(url, {
    headers: API_HEADERS,
    timeout: 12000,
    signal,
    transformResponse: [(d: any) => d],
  });
  try {
    return decryptCastle(extractCipher(res.data), secKey);
  } catch {
    secKey = await getSecurityKey(providerContext, true);
    const retry = await axios.get(url, {
      headers: API_HEADERS,
      timeout: 12000,
      signal,
      transformResponse: [(d: any) => d],
    });
    return decryptCastle(extractCipher(retry.data), secKey);
  }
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
  const res = await axios.post(url, body, {
    headers,
    timeout: 12000,
    signal,
    transformResponse: [(d: any) => d],
  });
  try {
    return decryptCastle(extractCipher(res.data), secKey);
  } catch {
    secKey = await getSecurityKey(providerContext, true);
    const retry = await axios.post(url, body, {
      headers,
      timeout: 12000,
      signal,
      transformResponse: [(d: any) => d],
    });
    return decryptCastle(extractCipher(retry.data), secKey);
  }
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

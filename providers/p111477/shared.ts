import { base64UrlEncodeAscii } from "../extractors/crypto";

export const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
export const IDX_BASE = "https://a.111477.xyz";
export const ADDON_STREAM = "https://st.111477.xyz/config/";
export const SUB_ADDON_BASE = "https://infinite-subtitles.teghvirsingh-work.workers.dev";
export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36";

export function randomTag(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let seed = Date.now();
  let tag = "";
  for (let i = 0; i < 3; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    tag += chars.charAt((Math.floor(Math.random() * 36) + (seed % 36)) % 36);
  }
  return tag;
}

export function makeAddonCfg(sort: string | null, limit: number): string {
  const raw = sort
    ? `${IDX_BASE}/:${randomTag()}::sort=${sort}::limit=${limit}`
    : `${IDX_BASE}/::limit=${limit}`;
  return base64UrlEncodeAscii(raw);
}

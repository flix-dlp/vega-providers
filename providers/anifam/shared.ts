import { ProviderContext } from "../types";
import { parseJsonSafe } from "../extractors/http";

export const ANIFAM_BASE_URL = "https://anifam.net";

export const API_HEADERS: Record<string, string> = {
  Accept: "application/json",
  "Content-Type": "application/json",
  "x-app-version": "20",
  "x-app-platform": "android",
  "User-Agent": "okhttp/4.12.0",
};

export function resolveAniFamImg(url: string | undefined | null): string {
  const s = String(url || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("//")) return "https:" + s;
  return `${ANIFAM_BASE_URL}/${s.replace(/^\/+/, "")}`;
}

export async function aniFamGet(
  path: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const url = `${ANIFAM_BASE_URL}/${path.replace(/^\/+/, "")}`;
  const res = await providerContext.axios.get(url, {
    headers: API_HEADERS,
    timeout: 10000,
    signal,
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`AniFam HTTP ${res.status}`);
  }
  return parseJsonSafe(res.data);
}

export async function aniFamPost(
  path: string,
  body: Record<string, any>,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const url = `${ANIFAM_BASE_URL}/${path.replace(/^\/+/, "")}`;
  const res = await providerContext.axios.post(url, body, {
    headers: API_HEADERS,
    timeout: 10000,
    signal,
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`AniFam HTTP ${res.status}`);
  }
  return parseJsonSafe(res.data);
}

export function buildMediaHeaders(url: string, rawHeaders: any): Record<string, string> {
  const headers: Record<string, string> = {};
  if (rawHeaders && typeof rawHeaders === "object") {
    for (const k of Object.keys(rawHeaders)) {
      if (rawHeaders[k]) headers[k] = String(rawHeaders[k]);
    }
  }
  const u = String(url || "").toLowerCase();
  const isMega =
    u.includes("shiora") ||
    u.includes("embermeadow") ||
    u.includes("megaplay") ||
    u.includes("laggedduringcutscene") ||
    u.includes("nexabloom");
  if (isMega) {
    if (!headers.Referer) headers.Referer = "https://megaplay.buzz/";
    if (!headers.Origin) headers.Origin = "https://megaplay.buzz";
    if (!headers["User-Agent"]) {
      headers["User-Agent"] =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
    }
  } else if (u.includes("anipixcdn")) {
    if (!headers["User-Agent"]) headers["User-Agent"] = "okhttp/4.12.0";
  } else {
    if (!headers.Referer) headers.Referer = "https://zokoanime.video/";
    if (!headers.Origin) headers.Origin = "https://zokoanime.video";
    if (!headers["User-Agent"]) headers["User-Agent"] = "okhttp/4.12.0";
  }
  return headers;
}

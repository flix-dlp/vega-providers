// Small axios/runtime helpers shared across Vega providers (no Node built-ins, no fetch).

export function getHeaderValue(headers: any, name: string): string {
  if (!headers) return "";
  const lower = name.toLowerCase();
  if (typeof headers.get === "function") {
    const v = headers.get(name) ?? headers.get(lower);
    if (Array.isArray(v)) return v.join("; ");
    if (v != null) return String(v);
  }
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower) {
      const v = headers[k];
      if (Array.isArray(v)) return v.join("; ");
      if (v != null) return String(v);
    }
  }
  return "";
}

export function extractCookieFromHeaders(headers: any, cookieName: string): string {
  if (!headers) return "";
  const values: string[] = [];
  if (typeof headers.getSetCookie === "function") {
    const arr = headers.getSetCookie();
    if (Array.isArray(arr)) values.push(...arr.map(String));
  }
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === "set-cookie") {
      const raw = headers[k];
      if (Array.isArray(raw)) values.push(...raw.map(String));
      else if (raw != null) values.push(String(raw));
    }
  }
  const re = new RegExp(`(?:^|[;,\\s])${cookieName}=([^;,\\s]+)`);
  for (const line of values) {
    const m = line.match(re);
    if (m && m[1]) return `${cookieName}=${m[1]}`;
  }
  return "";
}

export function parseJsonSafe(data: any): any {
  if (data == null) return null;
  if (typeof data === "object") return data;
  if (typeof data === "string") {
    const trimmed = data.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  return null;
}

export function normalizeQualityDigits(raw: string | number | undefined): string {
  const s = String(raw || "").toUpperCase();
  if (s.includes("2160") || /\b4K\b/.test(s)) return "2160";
  if (s.includes("1440")) return "1440";
  if (s.includes("1080")) return "1080";
  if (s.includes("720")) return "720";
  if (s.includes("480")) return "480";
  if (s.includes("360")) return "360";
  const m = s.match(/(\d{3,4})/);
  return m ? m[1] : "720";
}

export function qualitySortValue(q?: string): number {
  const n = parseInt(String(q || "").replace(/\D+/g, ""), 10);
  if (!isNaN(n) && n > 0) return n;
  if (/4k/i.test(String(q || ""))) return 2160;
  return 0;
}

export function resolveRelativeUrl(ref: string, baseUrl: string): string {
  if (!ref) return "";
  if (/^https?:\/\//i.test(ref)) return ref;
  if (ref.startsWith("//")) return "https:" + ref;
  const originMatch = String(baseUrl || "").match(/^(https?:\/\/[^/?#]+)/i);
  const origin = originMatch ? originMatch[1] : "";
  if (ref.startsWith("/")) return origin ? origin + ref : ref;
  const cleanBase = String(baseUrl || "").split("?")[0].split("#")[0];
  return cleanBase.replace(/\/[^/]*$/, "/") + ref;
}

export function mimeFromSubUrl(url: string): "application/x-subrip" | "application/ttml+xml" | "text/vtt" {
  const u = String(url || "").toLowerCase();
  if (/\.srt(?:$|\?)/.test(u)) return "application/x-subrip";
  if (/\.ttml(?:$|\?)/.test(u)) return "application/ttml+xml";
  return "text/vtt";
}

export async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const count = Math.max(1, Math.min(limit, items.length));
  const workers: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    workers.push(
      (async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          out[idx] = await fn(items[idx], idx);
        }
      })()
    );
  }
  await Promise.all(workers);
  return out;
}

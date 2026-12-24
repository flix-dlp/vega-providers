import { Post, ProviderContext } from "../types";
import { CINEMETA_BASE, UA } from "./shared";
import { parseJsonSafe } from "../extractors/http";

function metasToPosts(metas: any[]): Post[] {
  const out: Post[] = [];
  const seen: Record<string, boolean> = {};
  for (const m of metas || []) {
    if (!m || !m.id || !m.name) continue;
    const type = m.type === "series" ? "series" : "movie";
    const key = `${type}|${m.id}`;
    if (seen[key]) continue;
    seen[key] = true;
    out.push({
      title: String(m.name) + (m.year ? ` (${String(m.year).slice(0, 4)})` : ""),
      link: key,
      image: String(m.poster || `https://images.metahub.space/poster/medium/${m.id}/img`),
    });
  }
  return out;
}

export const getSearchPosts = async function ({
  searchQuery,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  try {
    const q = String(searchQuery || "").trim();
    if (!q) return [];
    const encoded = encodeURIComponent(q);
    const [moviesRes, seriesRes] = await Promise.all([
      providerContext.axios
        .get(`${CINEMETA_BASE}/catalog/movie/top/search=${encoded}.json`, {
          headers: { "User-Agent": UA },
          timeout: 8000,
          signal,
        })
        .catch(() => null),
      providerContext.axios
        .get(`${CINEMETA_BASE}/catalog/series/top/search=${encoded}.json`, {
          headers: { "User-Agent": UA },
          timeout: 8000,
          signal,
        })
        .catch(() => null),
    ]);
    const movies = parseJsonSafe(moviesRes?.data)?.metas || [];
    const series = parseJsonSafe(seriesRes?.data)?.metas || [];
    return metasToPosts([...movies, ...series]);
  } catch (err) {
    console.error("[111477] getSearchPosts error:", err);
    return [];
  }
};

export const getPosts = async function ({
  filter,
  page,
  signal,
  providerContext,
}: {
  filter: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  try {
    const f = String(filter || "movie/top").replace(/^\/+|\/+$/g, "");
    const p = Math.max(1, Number(page) || 1);
    const skip = (p - 1) * 50;
    const url =
      skip > 0
        ? `${CINEMETA_BASE}/catalog/${f}&skip=${skip}.json`
        : `${CINEMETA_BASE}/catalog/${f}.json`;
    const fixedUrl = !f.includes("=") && skip > 0 ? `${CINEMETA_BASE}/catalog/${f}/skip=${skip}.json` : url;
    const res = await providerContext.axios.get(fixedUrl, {
      headers: { "User-Agent": UA },
      timeout: 9000,
      signal,
    });
    const metas = parseJsonSafe(res.data)?.metas || [];
    return metasToPosts(metas);
  } catch (err) {
    console.error("[111477] getPosts error:", err);
    return [];
  }
};

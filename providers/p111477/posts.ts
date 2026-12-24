import { Post, ProviderContext } from "../types";
import { CINEMETA_BASE, UA } from "./shared";
import { parseJsonSafe } from "../extractors/http";
import { cachedSingleflight } from "../extractors/cache";

const CATALOG_TTL = 10 * 60 * 1000;

function metasToPosts(metas: any[]): Post[] {
  const out: Post[] = [];
  const seen: Record<string, boolean> = {};
  for (const m of metas || []) {
    if (!m || !m.id || !m.name) continue;
    const type = m.type === "series" ? "series" : "movie";
    const key = `${type}|${m.id}`;
    if (seen[key]) continue;
    seen[key] = true;
    const post: Post = {
      title: String(m.name) + (m.year ? ` (${String(m.year).slice(0, 4)})` : ""),
      link: key,
      image: String(m.poster || `https://images.metahub.space/poster/medium/${m.id}/img`),
    };
    if (m.imdbRating) post.cornerTag = `★ ${String(m.imdbRating)}`;
    out.push(post);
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
    const [moviesRes, seriesRes] = await Promise.allSettled([
      providerContext.axios.get(`${CINEMETA_BASE}/catalog/movie/top/search=${encoded}.json`, {
        headers: { "User-Agent": UA },
        timeout: 5500,
        signal,
      }),
      providerContext.axios.get(`${CINEMETA_BASE}/catalog/series/top/search=${encoded}.json`, {
        headers: { "User-Agent": UA },
        timeout: 5500,
        signal,
      }),
    ]);
    const movies = moviesRes.status === "fulfilled" ? parseJsonSafe(moviesRes.value?.data)?.metas || [] : [];
    const series = seriesRes.status === "fulfilled" ? parseJsonSafe(seriesRes.value?.data)?.metas || [] : [];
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
        ? !f.includes("=")
          ? `${CINEMETA_BASE}/catalog/${f}/skip=${skip}.json`
          : `${CINEMETA_BASE}/catalog/${f}&skip=${skip}.json`
        : `${CINEMETA_BASE}/catalog/${f}.json`;

    const metas = await cachedSingleflight(
      `cm_cat_${f}_${p}`,
      CATALOG_TTL,
      async () => {
        const res = await providerContext.axios.get(url, {
          headers: { "User-Agent": UA },
          timeout: 6000,
          signal,
        });
        return parseJsonSafe(res.data)?.metas || [];
      },
      { kvStore: providerContext.kvStore, persist: p === 1, shouldCache: (m) => Array.isArray(m) && m.length > 0 }
    );
    return metasToPosts(metas);
  } catch (err) {
    console.error("[111477] getPosts error:", err);
    return [];
  }
};

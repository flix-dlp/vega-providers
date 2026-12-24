import { Post, ProviderContext } from "../types";
import { aniFamGet, getAniFamHome, resolveAniFamImg } from "./shared";

function itemsToPosts(items: any[]): Post[] {
  const out: Post[] = [];
  const seen: Record<string, boolean> = {};
  for (const it of items || []) {
    if (!it || !it.id || !it.title) continue;
    const id = String(it.id);
    if (seen[id]) continue;
    seen[id] = true;
    const post: Post = {
      title: String(it.title),
      link: id,
      image: resolveAniFamImg(it.poster || it.image || it.banner),
    };
    const eps = it.sub || it.eps || it.dub;
    if (eps) post.tag = `${eps} EP`;
    if (it.score != null && Number(it.score) > 0) post.cornerTag = `★ ${Number(it.score).toFixed(1)}`;
    else if (it.type) post.cornerTag = String(it.type);
    out.push(post);
  }
  return out;
}

export const getSearchPosts = async function ({
  searchQuery,
  page,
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
    const res = await aniFamGet(
      `api/v1/app/search?q=${encodeURIComponent(q)}&page=${Math.max(1, Number(page) || 1)}`,
      providerContext,
      signal,
      5500
    );
    return itemsToPosts(res?.data || []);
  } catch (err) {
    console.error("[AniFam] getSearchPosts error:", err);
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
    const f = String(filter || "home:trending");
    const p = Math.max(1, Number(page) || 1);

    if (f.startsWith("home:")) {
      if (p > 1) return [];
      const section = f.slice("home:".length).trim();
      const home = await getAniFamHome(providerContext, signal);
      const raw = home?.[section];
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
      return itemsToPosts(list);
    }

    if (f.startsWith("browse:")) {
      const qs = f.slice("browse:".length).trim();
      const res = await aniFamGet(`api/v1/app/browse?${qs}&page=${p}`, providerContext, signal, 5500);
      return itemsToPosts(res?.data || []);
    }

    const res = await aniFamGet(`api/v1/app/browse?page=${p}`, providerContext, signal, 5500);
    return itemsToPosts(res?.data || []);
  } catch (err) {
    console.error("[AniFam] getPosts error:", err);
    return [];
  }
};

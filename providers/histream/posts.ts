import { Post, ProviderContext } from "../types";
import { getHiStreamHome, hiStreamGetJson } from "./shared";

function itemsToPosts(items: any[]): Post[] {
  const out: Post[] = [];
  const seen: Record<string, boolean> = {};
  for (const it of items || []) {
    if (!it || !it.id || !it.title) continue;
    const id = String(it.id);
    if (seen[id]) continue;
    seen[id] = true;
    const post: Post = {
      title: String(it.title) + (it.year ? ` (${it.year})` : ""),
      link: id,
      image: String(it.poster || ""),
    };
    const full = String(it.full || "");
    if (/2160p|4k/i.test(full)) post.tag = "4K";
    else if (/1080p/i.test(full)) post.tag = "1080p";
    if (/hindi/i.test(full) && /english/i.test(full)) post.cornerTag = "DUAL";
    else if (/hindi/i.test(full)) post.cornerTag = "HINDI";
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
    const res = await hiStreamGetJson(
      `/sapi/search?q=${encodeURIComponent(q)}&page=${Math.max(1, Number(page) || 1)}`,
      providerContext,
      signal,
      5500
    );
    return itemsToPosts(res?.items || []);
  } catch (err) {
    console.error("[HiStream] getSearchPosts error:", err);
    return [];
  }
};

export const getPosts = async function ({
  filter,
  page,
  providerValue,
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

    if (f.startsWith("search:")) {
      return getSearchPosts({
        searchQuery: f.slice("search:".length),
        page: p,
        providerValue,
        signal,
        providerContext,
      });
    }

    if (f.startsWith("home:")) {
      if (p > 1) return [];
      const key = f.slice("home:".length).trim();
      const home = await getHiStreamHome(providerContext, signal);
      return itemsToPosts(home?.[key] || []);
    }

    if (f.startsWith("list:")) {
      const qs = f.slice("list:".length).trim();
      const res = await hiStreamGetJson(`/sapi/list?${qs}&page=${p}`, providerContext, signal, 5500);
      return itemsToPosts(res?.items || []);
    }

    const res = await hiStreamGetJson(`/sapi/list?page=${p}`, providerContext, signal, 5500);
    return itemsToPosts(res?.items || []);
  } catch (err) {
    console.error("[HiStream] getPosts error:", err);
    return [];
  }
};

import { Post, ProviderContext } from "../types";
import { OTT_PLATFORMS, encodeLink, net77GetJson, resolvePosterUrl } from "./shared";
import { mapWithLimit } from "../extractors/http";

const PAGE_SIZE = 12;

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
  const q = String(searchQuery || "").trim();
  if (!q) return [];

  const groups = await Promise.all(
    OTT_PLATFORMS.map(async (ott) => {
      try {
        const { data } = await net77GetJson(
          `/newtv/search.php?s=${encodeURIComponent(q)}`,
          ott.id,
          providerContext,
          signal
        );
        const list = Array.isArray(data?.searchResult) ? data.searchResult : [];
        const imgTpl = String(data?.imgcdn || "");
        return list
          .filter((item: any) => item && item.id && item.t)
          .map((item: any) => ({
            title: `${item.t} [${ott.name}]`,
            link: encodeLink(ott.id, String(item.id)),
            image: resolvePosterUrl(imgTpl, String(item.id), ott.id),
          }));
      } catch {
        return [] as Post[];
      }
    })
  );

  const out: Post[] = [];
  const seen: Record<string, boolean> = {};
  for (const g of groups) {
    for (const p of g) {
      if (seen[p.link]) continue;
      seen[p.link] = true;
      out.push(p);
    }
  }
  return out;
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
    const f = String(filter || "nf:home");
    if (f.startsWith("search:")) {
      return getSearchPosts({
        searchQuery: f.slice("search:".length),
        page,
        providerValue,
        signal,
        providerContext,
      });
    }

    const [ottRaw, sectionRaw] = f.split(":");
    const ott = ottRaw || "nf";
    const section = sectionRaw || "home";
    const { data } = await net77GetJson(`/newtv/main.php?p=${encodeURIComponent(section)}`, ott, providerContext, signal);
    const imgTpl = String(data?.imgcdn_v || data?.imgcdn || "");
    const rows: any[] = Array.isArray(data?.post) ? data.post : [];
    const ids: string[] = [];
    const seen: Record<string, boolean> = {};

    for (const row of rows) {
      const rawIds = String(row?.ids || "");
      if (!rawIds) continue;
      for (const part of rawIds.split(",")) {
        const id = part.trim();
        if (id && !seen[id]) {
          seen[id] = true;
          ids.push(id);
        }
      }
    }

    const p = Math.max(1, Number(page) || 1);
    const slice = ids.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
    if (slice.length === 0) return [];

    const posts = await mapWithLimit(slice, 6, async (id) => {
      try {
        const { data: post } = await net77GetJson(`/newtv/post.php?id=${encodeURIComponent(id)}`, ott, providerContext, signal);
        const title = String(post?.title || post?.title_name || post?.t || "").trim();
        if (!title) return null;
        return {
          title,
          link: encodeLink(ott, id),
          image: resolvePosterUrl(imgTpl, id, ott),
        } as Post;
      } catch {
        return null;
      }
    });

    return posts.filter((x): x is Post => Boolean(x));
  } catch (err) {
    console.error("[Net77] getPosts error:", err);
    return [];
  }
};

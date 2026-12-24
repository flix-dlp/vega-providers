import { Post, ProviderContext } from "../types";
import { getMbRankingList, getMbTabOperating, mbRequest } from "./shared";

function subjectsToPosts(list: any[]): Post[] {
  const out: Post[] = [];
  const seen: Record<string, boolean> = {};
  for (const s of list || []) {
    if (!s || !s.subjectId || !s.title) continue;
    const id = String(s.subjectId);
    if (seen[id]) continue;
    seen[id] = true;
    const post: Post = {
      title: String(s.title),
      link: id,
      image: String(s.cover?.url || s.stills?.url || ""),
    };
    if (s.imdbRatingValue && Number(s.imdbRatingValue) > 0) {
      post.cornerTag = `★ ${String(s.imdbRatingValue)}`;
    }
    if (s.corner) post.tag = String(s.corner);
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
    const p = Math.max(1, Number(page) || 1);
    const res = await mbRequest(
      "POST",
      "/wefeed-mobile-bff/subject-api/search",
      { keyword: q, page: p, perPage: 20, subjectType: 0 },
      providerContext,
      signal,
      5000
    );
    const items = res?.data?.items || res?.data?.list || [];
    if (Array.isArray(items) && items.length > 0) return subjectsToPosts(items);

    const resV2 = await mbRequest(
      "POST",
      "/wefeed-mobile-bff/subject-api/search/v2",
      { page: p, perPage: 20, keyword: q, restrictKid: 0 },
      providerContext,
      signal,
      5000
    );
    const groups = Array.isArray(resV2?.data?.results) ? resV2.data.results : [];
    const merged: any[] = [];
    for (const g of groups) {
      if (g && Array.isArray(g.subjects)) merged.push(...g.subjects);
    }
    return subjectsToPosts(merged);
  } catch (err) {
    console.error("[MovieBox] getSearchPosts error:", err);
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
    const f = String(filter || "");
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

    if (f.startsWith("rank:")) {
      const catType = f.slice("rank:".length).trim();
      const subjects = await getMbRankingList(catType, p, providerContext, signal);
      return subjectsToPosts(subjects);
    }

    if (f.startsWith("tab:")) {
      if (p > 1) return [];
      const wanted = f.slice("tab:".length).toLowerCase().trim();
      const items = await getMbTabOperating(providerContext, signal);
      const match = items.find(
        (it) =>
          it &&
          Array.isArray(it.subjects) &&
          it.subjects.length > 0 &&
          String(it.title || "").toLowerCase().includes(wanted)
      );
      if (match) return subjectsToPosts(match.subjects);
      const fallback = items.find((it) => it && it.type === "SUBJECTS_MOVIE" && Array.isArray(it.subjects) && it.subjects.length > 0);
      return subjectsToPosts(fallback?.subjects || []);
    }

    return [];
  } catch (err) {
    console.error("[MovieBox] getPosts error:", err);
    return [];
  }
};

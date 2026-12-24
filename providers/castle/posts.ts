import { Post, ProviderContext } from "../types";
import {
  CASTLE_BASE,
  CHANNEL,
  CLIENT,
  LANG,
  PKG,
  castleGetDecrypted,
  extractDataBlock,
  isAdultCastleItem,
  pickCastleImage,
} from "./shared";

const PAGE_SIZE = 24;

function rowToPosts(items: any[]): Post[] {
  const out: Post[] = [];
  const seen: Record<string, boolean> = {};
  for (const item of items) {
    if (!item || isAdultCastleItem(item)) continue;
    const id = String(item.redirectId || item.id || item.redirectIdStr || "").trim();
    const title = String(item.title || item.name || "").trim();
    if (!id || !title || seen[id]) continue;
    // Skip actor/person entries (no movieType on home type=6 cards)
    if (item.movieType === undefined && item.redirectType === 6) continue;
    seen[id] = true;
    out.push({
      title,
      link: id,
      image: pickCastleImage(item),
    });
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
    const params =
      `channel=${CHANNEL}&clientType=${CLIENT}&keyword=${encodeURIComponent(q)}` +
      `&lang=${LANG}&mode=1&packageName=${PKG}&page=${page || 1}&size=30`;
    const url = `${CASTLE_BASE}/film-api/v1.1.0/movie/searchByKeyword?${params}`;
    const dec = await castleGetDecrypted(url, providerContext, signal);
    const rows = extractDataBlock(dec).rows || [];
    return rowToPosts(rows);
  } catch (err) {
    console.error("[Castle] getSearchPosts error:", err);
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

    const wantedName = f.startsWith("row:") ? f.slice("row:".length).toLowerCase().trim() : f.toLowerCase().trim();
    const url = `${CASTLE_BASE}/film-api/v0.1/category/home?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}&packageName=${PKG}&mode=1&locationId=1001&page=1&size=25`;
    const dec = await castleGetDecrypted(url, providerContext, signal);
    const rows: any[] = extractDataBlock(dec).rows || [];

    const validRows = rows.filter(
      (r) => r && !isAdultCastleItem(r) && Array.isArray(r.contents) && r.contents.length > 0 && r.type !== 6 && r.type !== 8
    );

    let matched = validRows.find((r) => String(r.name || "").toLowerCase().trim() === wantedName);
    if (!matched && wantedName) {
      matched = validRows.find((r) => String(r.name || "").toLowerCase().includes(wantedName));
    }
    if (!matched) {
      // Fallback: merge first safe rows for page 1
      const combined = validRows.slice(0, 3).flatMap((r) => r.contents || []);
      const allPosts = rowToPosts(combined);
      const start = (p - 1) * PAGE_SIZE;
      return allPosts.slice(start, start + PAGE_SIZE);
    }

    const posts = rowToPosts(matched.contents);
    const start = (p - 1) * PAGE_SIZE;
    return posts.slice(start, start + PAGE_SIZE);
  } catch (err) {
    console.error("[Castle] getPosts error:", err);
    return [];
  }
};

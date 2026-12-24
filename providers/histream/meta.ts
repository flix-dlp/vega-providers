import { Info, Link, ProviderContext } from "../types";
import { hiStreamGetJson } from "./shared";

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const id = String(link || "").trim();
  const data = await hiStreamGetJson(`/sapi/t?c=${encodeURIComponent(id)}`, providerContext);
  const meta = data?.meta || {};
  const title = String(data?.title || meta.name || "Unknown");
  const synopsis = String(meta.description || data?.plot || data?.full || "");
  const poster = String(meta.poster || "");
  const image = String(meta.background || poster);
  const imdbId = String(data?.imdb || "");
  const isMovie = String(data?.kind || "").toLowerCase() === "movie";
  const tags = Array.isArray(meta.genres) ? meta.genres.map(String) : [];
  if (data?.year || meta.year) tags.push(String(data?.year || meta.year));
  const cast = Array.isArray(meta.cast) ? meta.cast.map(String) : [];
  const groups: any[] = Array.isArray(data?.groups) ? data.groups : [];

  const qualityRank = (g: any): number => {
    const s = String(`${g?.quality || ""} ${g?.head || ""}`).toUpperCase();
    if (s.includes("2160") || /\b4K\b/.test(s)) return 4;
    if (s.includes("1080")) return 3;
    if (s.includes("720")) return 2;
    if (s.includes("480")) return 1;
    return 0;
  };
  const sortedGroups = groups
    .filter((g) => g && g.k)
    .slice()
    .sort((a, b) => qualityRank(b) - qualityRank(a));

  const linkList: Link[] = [];
  if (isMovie) {
    const directLinks = sortedGroups
      .map((g) => ({
        title: String(g.head || g.quality || "Movie") + (g.size ? ` [${g.size}]` : ""),
        link: JSON.stringify({ groupKey: g.k, imdbId, head: g.head || "", size: g.size || "", isMovie: true }),
        type: "movie" as const,
      }));
    if (directLinks.length > 0) {
      linkList.push({ title: "Available Qualities", directLinks });
    }
  } else {
    for (const g of sortedGroups) {
      linkList.push({
        title: String(g.head || `Season ${g.season || linkList.length + 1}`),
        quality: g.quality ? String(g.quality) : undefined,
        episodesLink: JSON.stringify({ groupKey: g.k, imdbId, head: g.head || "", size: g.size || "" }),
      });
    }
  }

  return {
    title,
    synopsis,
    image,
    poster,
    logo: meta.logo ? String(meta.logo) : undefined,
    imdbId,
    type: isMovie ? "movie" : "series",
    tags,
    cast,
    rating: meta.rating ? String(meta.rating) : undefined,
    linkList,
  };
};

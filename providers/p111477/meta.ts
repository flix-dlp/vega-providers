import { Info, Link, ProviderContext } from "../types";
import { CINEMETA_BASE, UA } from "./shared";
import { parseJsonSafe } from "../extractors/http";
import { cachedSingleflight } from "../extractors/cache";

const META_TTL = 30 * 60 * 1000;

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const raw = String(link || "");
  const [typeRaw, imdbId] = raw.includes("|") ? raw.split("|") : ["movie", raw];
  const type = typeRaw === "series" ? "series" : "movie";

  const m = await cachedSingleflight(
    `cm_meta_${type}_${imdbId}`,
    META_TTL,
    async () => {
      const res = await providerContext.axios.get(`${CINEMETA_BASE}/meta/${type}/${encodeURIComponent(imdbId)}.json`, {
        headers: { "User-Agent": UA },
        timeout: 6000,
      });
      return parseJsonSafe(res.data)?.meta || {};
    },
    { shouldCache: (d) => Boolean(d && d.name) }
  );

  const title = String(m.name || imdbId);
  const poster = String(m.poster || `https://images.metahub.space/poster/medium/${imdbId}/img`);
  const image = String(m.background || poster);
  const genres: string[] = Array.isArray(m.genres) ? m.genres.map(String) : [];
  const isAnime = genres.some((g) => /anime|animation/i.test(g));
  const cast: string[] = Array.isArray(m.cast) ? m.cast.map(String).slice(0, 12) : [];

  const linkList: Link[] = [];
  if (type === "movie") {
    linkList.push({
      title: "Movie",
      quality: "1080p",
      directLinks: [
        {
          title,
          link: `movie|${imdbId}`,
          type: "movie",
        },
      ],
    });
  } else {
    const videos: any[] = Array.isArray(m.videos) ? m.videos : [];
    const bySeason: Record<number, any[]> = {};
    for (const v of videos) {
      if (!v) continue;
      const s = Number(v.season ?? 1);
      if (s <= 0) continue;
      if (!bySeason[s]) bySeason[s] = [];
      bySeason[s].push(v);
    }
    const seasonNums = Object.keys(bySeason)
      .map(Number)
      .sort((a, b) => a - b);
    for (const s of seasonNums) {
      const eps = bySeason[s].sort((a, b) => Number(a.episode || 0) - Number(b.episode || 0));
      linkList.push({
        title: `Season ${s}`,
        directLinks: eps.map((v) => ({
          title: `E${v.episode || ""} ${v.name || ""}`.trim(),
          link: `series|${imdbId}|${s}|${v.episode || 1}`,
          type: "series" as const,
          description: v.overview ? String(v.overview) : undefined,
          image: v.thumbnail ? String(v.thumbnail) : undefined,
        })),
      });
    }
  }

  return {
    title,
    synopsis: String(m.description || ""),
    image,
    poster,
    logo: m.logo ? String(m.logo) : undefined,
    imdbId,
    isAnime: isAnime || undefined,
    type,
    tags: genres,
    cast,
    rating: m.imdbRating ? String(m.imdbRating) : undefined,
    linkList,
  };
};

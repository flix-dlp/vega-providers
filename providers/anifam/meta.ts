import { Info, Link, ProviderContext } from "../types";
import { aniFamGet, resolveAniFamImg } from "./shared";

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const animeId = String(link || "").trim();
  const det = await aniFamGet(`api/v1/app/anime/${encodeURIComponent(animeId)}`, providerContext);
  const title = String(det?.title || det?.title_romaji || det?.title_jp || "Unknown Anime");
  const synopsis = String(det?.synopsis || det?.description || "");
  const poster = resolveAniFamImg(det?.poster);
  const image = resolveAniFamImg(det?.banner || det?.poster);
  const isMovie = String(det?.type || "").toLowerCase() === "movie";
  const tags = Array.isArray(det?.genres)
    ? det.genres.map((g: any) => String(g?.name || g || "").trim()).filter(Boolean)
    : [];
  if (det?.status) tags.push(String(det.status));
  if (det?.rating) tags.push(String(det.rating));

  const linkList: Link[] = [];
  if (isMovie) {
    const epRes = await aniFamGet(`api/v1/app/anime/${encodeURIComponent(animeId)}/episodes`, providerContext).catch(
      () => null
    );
    const ep0 = Array.isArray(epRes?.data) ? epRes.data[0] : null;
    if (ep0 && ep0.id) {
      linkList.push({
        title: "Movie",
        quality: "1080p",
        directLinks: [
          {
            title,
            link: JSON.stringify({
              episodeId: ep0.id,
              has_sub: ep0.has_sub !== false,
              has_dub: Boolean(ep0.has_dub),
              has_hsub: Boolean(ep0.has_hsub),
            }),
            type: "movie",
          },
        ],
      });
    }
  } else {
    linkList.push({
      title: `${title} - Episodes`,
      episodesLink: animeId,
    });
    const seasons: any[] = Array.isArray(det?.seasons) ? det.seasons : [];
    const seen: Record<string, boolean> = { [animeId]: true };
    for (const s of seasons) {
      if (!s || !s.id) continue;
      const sid = String(s.id);
      if (seen[sid]) continue;
      seen[sid] = true;
      linkList.push({
        title: String(s.title || s.name || `Season ${linkList.length + 1}`),
        episodesLink: sid,
      });
    }
  }

  return {
    title,
    synopsis,
    image,
    poster,
    imdbId: "",
    isAnime: true,
    type: isMovie ? "movie" : "series",
    tags,
    rating: det?.score != null ? String(det.score) : undefined,
    linkList,
  };
};

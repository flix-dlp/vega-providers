import { Info, Link, ProviderContext } from "../types";
import {
  CASTLE_BASE,
  CHANNEL,
  CLIENT,
  LANG,
  PKG,
  castleGetDecrypted,
  extractDataBlock,
  pickCastleImage,
} from "./shared";

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const movieId = String(link || "").trim();
  const url =
    `${CASTLE_BASE}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}` +
    `&lang=${LANG}&movieId=${encodeURIComponent(movieId)}&packageName=${PKG}`;
  const dec = await castleGetDecrypted(url, providerContext);
  const det = extractDataBlock(dec);

  const title = String(det.title || det.originalTitle || "Unknown");
  const synopsis = String(det.briefIntroduction || "");
  const poster = pickCastleImage(det);
  const image = String(det.coverHorizontalImage || poster);
  const tags = Array.isArray(det.tags) ? det.tags.map((t: any) => String(t).trim()).filter(Boolean) : [];
  const cast = Array.isArray(det.actors)
    ? det.actors.map((a: any) => String(a?.name || a || "").trim()).filter(Boolean).slice(0, 12)
    : [];
  const seasons = Array.isArray(det.seasons) ? det.seasons : [];
  const episodes = Array.isArray(det.episodes) ? det.episodes : [];
  const isAnime =
    det.movieType === 5 ||
    String(det.movieTypeName || "").toLowerCase() === "anime" ||
    tags.some((t: string) => /anime/i.test(t));

  const isSeries =
    det.movieType === 1 ||
    det.movieType === 3 ||
    seasons.length > 0 ||
    episodes.length > 1;

  const linkList: Link[] = [];

  if (!isSeries) {
    const ep = episodes[0];
    const epId = ep && ep.id ? String(ep.id) : "";
    const trackMeta = Array.isArray(ep?.tracks)
      ? ep.tracks
          .filter((t: any) => t && t.existIndividualVideo && t.languageId)
          .map((t: any) => ({ id: String(t.languageId), name: String(t.languageName || t.abbreviate || "Audio") }))
      : [];
    const payload = JSON.stringify({ movieId, episodeId: epId, tracks: trackMeta });
    linkList.push({
      title: "Movie",
      quality: String(det.indiaResolutionLabel || det.resolution || "1080p"),
      directLinks: [
        {
          title: title,
          link: payload,
          type: "movie",
        },
      ],
    });
  } else if (seasons.length > 0) {
    for (const s of seasons) {
      const sMovieId = String(s.movieId || movieId);
      const sNum = s.number ?? "";
      linkList.push({
        title: `Season ${sNum}`,
        episodesLink: sMovieId,
      });
    }
  } else if (episodes.length > 0) {
    linkList.push({
      title: "Season 1",
      directLinks: episodes.map((ep: any) => {
        const trackMeta = Array.isArray(ep?.tracks)
          ? ep.tracks
              .filter((t: any) => t && t.existIndividualVideo && t.languageId)
              .map((t: any) => ({ id: String(t.languageId), name: String(t.languageName || t.abbreviate || "Audio") }))
          : [];
        return {
          title: `Episode ${ep.number ?? ""}${ep.title && String(ep.title) !== String(ep.number) ? ` - ${ep.title}` : ""}`.trim(),
          link: JSON.stringify({ movieId, episodeId: String(ep.id), tracks: trackMeta }),
          type: "series" as const,
        };
      }),
    });
  }

  return {
    title,
    synopsis,
    image,
    poster,
    imdbId: "",
    isAnime: isAnime || undefined,
    type: isSeries ? "series" : "movie",
    tags,
    cast,
    rating: det.score != null ? String(det.score) : undefined,
    linkList,
  };
};

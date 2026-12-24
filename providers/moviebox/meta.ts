import { Info, Link, ProviderContext } from "../types";
import { mbRequest } from "./shared";

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const subjectId = String(link || "").trim();
  const detRes = await mbRequest(
    "GET",
    `/wefeed-mobile-bff/subject-api/get?subjectId=${encodeURIComponent(subjectId)}`,
    null,
    providerContext
  );
  const d = detRes?.data || {};
  const title = String(d.title || "Unknown");
  const synopsis = String(d.description || "");
  const poster = String(d.cover?.url || "");
  const image = String(d.stills?.url || d.preVideoCover?.url || poster);
  const isSeries = Number(d.subjectType) === 2 || Number(d.seNum || 0) > 0;
  const genreStr = String(d.genre || "");
  const tags = genreStr
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (d.releaseDate) tags.push(String(d.releaseDate).slice(0, 4));
  const isAnime = /anime|animation/i.test(genreStr);
  const cast = Array.isArray(d.staffList)
    ? d.staffList.map((s: any) => String(s?.name || "").trim()).filter(Boolean).slice(0, 12)
    : [];

  const linkList: Link[] = [];

  if (!isSeries) {
    linkList.push({
      title: "Movie",
      quality: "1080p",
      directLinks: [
        {
          title,
          link: JSON.stringify({ subjectId, se: 0, ep: 0 }),
          type: "movie",
        },
      ],
    });
  } else {
    let seasons: any[] = [];
    try {
      const sInfo = await mbRequest(
        "GET",
        `/wefeed-mobile-bff/subject-api/season-info?subjectId=${encodeURIComponent(subjectId)}`,
        null,
        providerContext
      );
      seasons = Array.isArray(sInfo?.data?.seasons) ? sInfo.data.seasons : [];
    } catch {}

    if (seasons.length > 0) {
      for (const s of seasons) {
        const seNum = Number(s.se || 1);
        const maxEp = Number(s.maxEp || 0);
        if (maxEp > 0 && maxEp <= 60) {
          const directLinks = [];
          for (let ep = 1; ep <= maxEp; ep++) {
            directLinks.push({
              title: `Episode ${ep}`,
              link: JSON.stringify({ subjectId, se: seNum, ep }),
              type: "series" as const,
            });
          }
          linkList.push({ title: `Season ${seNum}`, directLinks });
        } else {
          linkList.push({
            title: `Season ${seNum}${maxEp > 0 ? ` (${maxEp} eps)` : ""}`,
            episodesLink: JSON.stringify({ subjectId, se: seNum, maxEp }),
          });
        }
      }
    } else {
      const count = Math.max(1, Number(d.seNum || 1));
      for (let se = 1; se <= count; se++) {
        linkList.push({
          title: `Season ${se}`,
          episodesLink: JSON.stringify({ subjectId, se, maxEp: 0 }),
        });
      }
    }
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
    rating: d.imdbRatingValue ? String(d.imdbRatingValue) : undefined,
    linkList,
  };
};

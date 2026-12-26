import { Info, Link, ProviderContext } from "../types";
import { throwProviderError } from "../providerErrors";
import {
  absoluteUrl,
  detailPath,
  encodeLink,
  getProviderBaseUrl,
  MovieBoxDetail,
  MovieBoxDub,
  MovieBoxResource,
  MovieBoxSubject,
  parseNuxtDetail,
  posterUrl,
} from "./utils";
import { getDetailH5 } from "./webApi";

function buildPlaybackLink(
  subject: MovieBoxSubject,
  dub: MovieBoxDub,
  seasons: MovieBoxResource["seasons"],
): string {
  const isSeries = subject.subjectType === 2;
  const movieSeason =
    seasons?.find((season) => season.se === 0) || seasons?.[0];
  const firstSeriesSeason =
    seasons?.find((season) => (season.se || 0) > 0) || seasons?.[0];
  const movieResolution = movieSeason?.resolutions
    ?.filter((item) => (item.epNum || 0) >= 1)
    .sort((a, b) => (b.resolution || 0) - (a.resolution || 0))[0]?.resolution;
  const targetSubjectId = dub.subjectId || subject.subjectId || "";
  const targetDetailPath = dub.detailPath || subject.detailPath || "";

  const alternateDub =
    subject.dubs?.find(
      (d) =>
        d.subjectId &&
        d.subjectId !== targetSubjectId &&
        (d.original ||
          d.lanName?.toLowerCase().includes("original") ||
          d.lanCode === "en"),
    ) ||
    subject.dubs?.find((d) => d.subjectId && d.subjectId !== targetSubjectId);

  const fallbackSubjectId =
    subject.subjectId && subject.subjectId !== targetSubjectId
      ? subject.subjectId
      : alternateDub?.subjectId;
  const fallbackDetailPath =
    subject.detailPath && subject.detailPath !== targetDetailPath
      ? subject.detailPath
      : alternateDub?.detailPath;

  return encodeLink({
    subjectId: targetSubjectId,
    detailPath: targetDetailPath,
    fallbackSubjectId,
    fallbackDetailPath,
    language: dub.lanName || dub.lanCode || "Original",
    season: isSeries ? (firstSeriesSeason?.se || 1) : (movieSeason?.se || 0),
    episode: 1,
    resolution: isSeries ? undefined : movieResolution,
    seasons,
  });
}

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  try {
    const baseUrl = await getProviderBaseUrl();
    const slug = detailPath(link).split(/[?#]/)[0].replace(/\/+$/, "");
    const pageUrl = absoluteUrl(baseUrl, `/moviesDetail/${slug}`);
    const ua =
      providerContext?.commonHeaders?.["User-Agent"] ||
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    let detail: MovieBoxDetail | null = await getDetailH5(slug, undefined, {
      userAgent: ua,
      providerContext,
    });

    if (!detail) {
      const response = await providerContext.axios.get(pageUrl, {
        headers: {
          Cookie: "token=",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          Referer: `${baseUrl}/`,
          "User-Agent": ua,
        },
        timeout: 15000,
        validateStatus: () => true,
      });
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`HTTP ${response.status} | URL ${pageUrl}`);
      }

      const html = typeof response.data === "string" ? response.data : String(response.data || "");
      detail = parseNuxtDetail(html, providerContext.cheerio);
    }
    if (!detail) throw new Error("MovieBox Web detail data was not found");

    const { subject, resource } = detail;
    const isSeries = subject.subjectType === 2;
    const dubs = subject.dubs?.length
      ? subject.dubs
      : [
          {
            subjectId: subject.subjectId,
            detailPath: subject.detailPath,
            lanName: "Original",
          },
        ];
    const linkList: Link[] = (subject.hasResource === false ? [] : dubs)
      .filter((dub) => dub.subjectId && (dub.detailPath || subject.detailPath))
      .map((dub) => {
        const playbackLink = buildPlaybackLink(subject, dub, resource.seasons);
        if (isSeries) {
          return {
            title: dub.lanName || dub.lanCode || "Original",
            episodesLink: playbackLink,
          };
        }
        return {
          title: dub.lanName || dub.lanCode || "Original",
          directLinks: [
            {
              title: dub.lanName || dub.lanCode || "Original",
              link: playbackLink,
              type: "movie",
            },
          ],
        };
      });

    const tags = [
      subject.countryName,
      subject.releaseDate?.slice(0, 4),
      ...(subject.genre || "").split(",").map((tag) => tag.trim()),
    ].filter((tag): tag is string => Boolean(tag));

    return {
      title: subject.title || "",
      image: posterUrl(subject.cover?.url, 900),
      synopsis: subject.description || "",
      imdbId: "",
      type: isSeries ? "series" : "movie",
      quickDownload: (await providerContext.kvStore?.get<boolean>("quickDownload")) !== false,
      tags,
      cast: subject.stars?.map((star) => star.name || "").filter(Boolean),
      rating: subject.imdbRatingValue || "",
      linkList,
      webUrl: pageUrl,
    };
  } catch (error) {
    throwProviderError("MovieBox Web", "metadata", error);
  }
};

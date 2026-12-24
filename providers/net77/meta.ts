import { Info, Link, ProviderContext } from "../types";
import { decodeLink, encodeLink, net77GetJson, resolvePosterUrl } from "./shared";

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const { ott, id } = decodeLink(link);
  const { data: post } = await net77GetJson(`/newtv/post.php?id=${encodeURIComponent(id)}`, ott, providerContext);

  const title = String(post?.title || post?.title_name || post?.t || "Unknown");
  const synopsis = String(post?.desc || post?.d || "");
  const poster = resolvePosterUrl(post?.main_poster, id, ott);
  const image = String(poster).replace("/poster/v/", "/poster/h/");
  const seasons: any[] = Array.isArray(post?.season) ? post.season : [];
  const episodes: any[] = Array.isArray(post?.episodes) ? post.episodes : [];
  const isSeries = post?.type === "t" || seasons.length > 0 || episodes.length > 1;
  const tags: string[] = [];
  if (post?.year) tags.push(String(post.year));
  if (post?.ua) tags.push(String(post.ua));
  if (post?.runtime) tags.push(String(post.runtime));
  if (post?.hdsd) tags.push(String(post.hdsd));

  const linkList: Link[] = [];
  if (!isSeries) {
    linkList.push({
      title: "Movie",
      quality: String(post?.hdsd || "1080p"),
      directLinks: [
        {
          title,
          link: encodeLink(ott, String(post?.main_id || id)),
          type: "movie",
        },
      ],
    });
  } else if (seasons.length > 0) {
    for (const s of seasons) {
      if (!s || !s.id) continue;
      linkList.push({
        title: String(s.s || `Season ${linkList.length + 1}`),
        episodesLink: encodeLink(ott, String(s.id)),
      });
    }
  } else if (episodes.length > 0) {
    linkList.push({
      title: "Season 1",
      directLinks: episodes
        .filter((e) => e && e.id)
        .map((e) => ({
          title: `E${e.ep || ""} ${e.t || ""}`.trim(),
          link: encodeLink(ott, String(e.id)),
          type: "series" as const,
          description: e.ep_desc ? String(e.ep_desc) : undefined,
        })),
    });
  }

  return {
    title,
    synopsis,
    image,
    poster,
    imdbId: "",
    type: isSeries ? "series" : "movie",
    tags,
    linkList,
  };
};

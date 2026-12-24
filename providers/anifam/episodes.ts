import { EpisodeLink, ProviderContext } from "../types";
import { aniFamGet, resolveAniFamImg } from "./shared";

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  try {
    const animeId = String(url || "").trim();
    const res = await aniFamGet(`api/v1/app/anime/${encodeURIComponent(animeId)}/episodes`, providerContext);
    const list: any[] = Array.isArray(res?.data) ? res.data : [];
    return list
      .filter((ep) => ep && ep.id)
      .map((ep) => ({
        title: String(ep.title || `Episode ${ep.number ?? ""}`).trim(),
        image: ep.thumbnail ? resolveAniFamImg(ep.thumbnail) : undefined,
        link: JSON.stringify({
          episodeId: ep.id,
          has_sub: ep.has_sub !== false,
          has_dub: Boolean(ep.has_dub),
          has_hsub: Boolean(ep.has_hsub),
        }),
      }));
  } catch (err) {
    console.error("[AniFam] getEpisodes error:", err);
    return [];
  }
};

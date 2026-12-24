import { EpisodeLink, ProviderContext } from "../types";
import { decodeLink, encodeLink, net77GetJson } from "./shared";

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  try {
    const { ott, id: seasonId } = decodeLink(url);
    const episodes: EpisodeLink[] = [];
    const seen: Record<string, boolean> = {};

    for (let page = 1; page <= 25; page++) {
      const { data } = await net77GetJson(
        `/newtv/episodes.php?id=${encodeURIComponent(seasonId)}&page=${page}`,
        ott,
        providerContext
      );
      const list: any[] = Array.isArray(data?.episodes) ? data.episodes : [];
      if (list.length === 0) break;

      for (const e of list) {
        if (!e || !e.id) continue;
        const epId = String(e.id);
        if (seen[epId]) continue;
        seen[epId] = true;
        episodes.push({
          title: `E${e.ep || ""} ${e.t || ""}`.trim(),
          link: encodeLink(ott, epId),
          description: e.ep_desc ? String(e.ep_desc) : undefined,
        });
      }

      if (!data?.nextPageShow || String(data.nextPageShow) === "0") break;
    }

    return episodes;
  } catch (err) {
    console.error("[Net77] getEpisodes error:", err);
    return [];
  }
};

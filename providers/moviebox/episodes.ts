import { EpisodeLink, ProviderContext } from "../types";
import { mbRequest } from "./shared";
import { parseJsonSafe } from "../extractors/http";

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  try {
    const parsed = parseJsonSafe(url) || {};
    const subjectId = String(parsed.subjectId || url);
    const se = Number(parsed.se || 1);
    let maxEp = Number(parsed.maxEp || 0);

    if (maxEp <= 0) {
      const sInfo = await mbRequest(
        "GET",
        `/wefeed-mobile-bff/subject-api/season-info?subjectId=${encodeURIComponent(subjectId)}`,
        null,
        providerContext
      );
      const seasons: any[] = Array.isArray(sInfo?.data?.seasons) ? sInfo.data.seasons : [];
      const match = seasons.find((s) => Number(s.se) === se);
      maxEp = Number(match?.maxEp || 0);
    }

    if (maxEp <= 0) {
      const res = await mbRequest(
        "GET",
        `/wefeed-mobile-bff/subject-api/resource?subjectId=${encodeURIComponent(subjectId)}&page=1&perPage=100`,
        null,
        providerContext
      );
      const list: any[] = Array.isArray(res?.data?.list) ? res.data.list : [];
      const epSet: Record<number, boolean> = {};
      for (const item of list) {
        if (Number(item?.se || 0) === se && Number(item?.ep || 0) > 0) {
          epSet[Number(item.ep)] = true;
        }
      }
      const nums = Object.keys(epSet).map(Number).sort((a, b) => a - b);
      if (nums.length > 0) {
        return nums.map((ep) => ({
          title: `Episode ${ep}`,
          link: JSON.stringify({ subjectId, se, ep }),
        }));
      }
      maxEp = 1;
    }

    // Cap single dropdown at 200 items for huge continuous anime like One Piece (show latest 200 or first 200)
    const out: EpisodeLink[] = [];
    const cap = Math.min(maxEp, 200);
    for (let ep = 1; ep <= cap; ep++) {
      out.push({
        title: `Episode ${ep}`,
        link: JSON.stringify({ subjectId, se, ep }),
      });
    }
    return out;
  } catch (err) {
    console.error("[MovieBox] getEpisodes error:", err);
    return [];
  }
};

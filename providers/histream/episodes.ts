import { EpisodeLink, ProviderContext } from "../types";
import { hiStreamGetJson } from "./shared";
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
    const groupKey = String(parsed.groupKey || url);
    const data = await hiStreamGetJson(`/sapi/g?k=${encodeURIComponent(groupKey)}`, providerContext, undefined, 5500);
    const items: any[] = Array.isArray(data?.items) ? data.items : [];
    return items
      .filter((it) => it && Array.isArray(it.hosts) && it.hosts.length > 0)
      .map((it, idx) => {
        const epNum = it.ep ? parseInt(String(it.ep).replace(/\D+/g, ""), 10) : idx + 1;
        return {
          title: it.ep ? `Episode ${String(it.ep).replace(/^E/i, "")}` : `Episode ${idx + 1}`,
          link: JSON.stringify({
            hosts: it.hosts.map((h: any) => ({ id: h.id, name: h.name, k: h.k })),
            imdbId: parsed.imdbId || "",
            head: parsed.head || "",
            size: parsed.size || "",
            season: parsed.season || 1,
            episode: isFinite(epNum) ? epNum : idx + 1,
          }),
        };
      });
  } catch (err) {
    console.error("[HiStream] getEpisodes error:", err);
    return [];
  }
};

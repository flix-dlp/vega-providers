import { EpisodeLink, ProviderContext } from "../types";
import {
  CASTLE_BASE,
  CHANNEL,
  CLIENT,
  LANG,
  PKG,
  castleGetDecrypted,
  extractDataBlock,
} from "./shared";

export const getEpisodes = async function ({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  try {
    const movieId = String(url || "").trim();
    const apiUrl =
      `${CASTLE_BASE}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}` +
      `&lang=${LANG}&movieId=${encodeURIComponent(movieId)}&packageName=${PKG}`;
    const dec = await castleGetDecrypted(apiUrl, providerContext);
    const det = extractDataBlock(dec);
    const episodes = Array.isArray(det.episodes) ? det.episodes : [];

    return episodes
      .filter((ep: any) => ep && ep.id)
      .map((ep: any) => {
        const trackMeta = Array.isArray(ep.tracks)
          ? ep.tracks
              .filter((t: any) => t && t.existIndividualVideo && t.languageId)
              .map((t: any) => ({
                id: String(t.languageId),
                name: String(t.languageName || t.abbreviate || "Audio"),
              }))
          : [];
        const epNum = ep.number ?? "";
        const extraTitle = ep.title && String(ep.title) !== String(epNum) ? ` - ${ep.title}` : "";
        return {
          title: `Episode ${epNum}${extraTitle}`.trim(),
          link: JSON.stringify({ movieId, episodeId: String(ep.id), tracks: trackMeta }),
        };
      });
  } catch (err) {
    console.error("[Castle] getEpisodes error:", err);
    return [];
  }
};

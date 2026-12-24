import { Catalog } from "../types";

export const catalog: Catalog[] = [
  { title: "Netflix - Home", filter: "nf:home" },
  { title: "Netflix - Movies", filter: "nf:movie" },
  { title: "Netflix - Series", filter: "nf:series" },
  { title: "Prime Video - Home", filter: "pv:home" },
  { title: "Prime Video - Movies", filter: "pv:movie" },
  { title: "Prime Video - Series", filter: "pv:series" },
  { title: "Hotstar - Home", filter: "hs:home" },
  { title: "Hotstar - Movies", filter: "hs:movie" },
  { title: "Hotstar - Series", filter: "hs:series" },
];

export const genres: Catalog[] = [
  { title: "Action", filter: "search:action" },
  { title: "Horror", filter: "search:horror" },
  { title: "Comedy", filter: "search:comedy" },
  { title: "Crime", filter: "search:crime" },
  { title: "Hindi", filter: "search:hindi" },
  { title: "Korean", filter: "search:korean" },
  { title: "Anime", filter: "search:anime" },
];

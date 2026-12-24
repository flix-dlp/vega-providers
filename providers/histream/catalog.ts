import { Catalog } from "../types";

export const catalog: Catalog[] = [
  { title: "Trending Now", filter: "home:trending" },
  { title: "Latest Movies", filter: "home:movies" },
  { title: "New Episodes", filter: "home:newEps" },
  { title: "Latest in Hollywood", filter: "list:src=v&cat=latest" },
  { title: "Latest in Bollywood", filter: "list:src=r&cat=latest" },
  { title: "Netflix", filter: "list:src=v&cat=netflix" },
  { title: "Prime Video", filter: "list:src=v&cat=prime" },
  { title: "JioHotstar", filter: "list:src=v&cat=hotstar" },
  { title: "Anime", filter: "list:src=v&cat=anime" },
  { title: "K-Drama", filter: "list:src=v&cat=korean" },
  { title: "MX Player", filter: "list:src=r&cat=mx" },
];

export const genres: Catalog[] = [
  { title: "Hindi", filter: "search:hindi" },
  { title: "Dual Audio", filter: "search:dual audio" },
  { title: "Bigg Boss", filter: "search:bigg boss" },
  { title: "4K", filter: "search:4k" },
  { title: "South", filter: "search:south" },
  { title: "Anime", filter: "search:anime" },
];

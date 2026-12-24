import { Catalog } from "../types";

export const catalog: Catalog[] = [
  { title: "Popular Movies", filter: "movie/top" },
  { title: "Popular Series", filter: "series/top" },
  { title: "Top Rated Movies", filter: "movie/imdbRating" },
  { title: "Top Rated Series", filter: "series/imdbRating" },
  { title: "Featured Movies", filter: "movie/year" },
  { title: "Featured Series", filter: "series/year" },
];

export const genres: Catalog[] = [
  { title: "Action", filter: "movie/top/genre=Action" },
  { title: "Comedy", filter: "movie/top/genre=Comedy" },
  { title: "Drama", filter: "movie/top/genre=Drama" },
  { title: "Horror", filter: "movie/top/genre=Horror" },
  { title: "Sci-Fi", filter: "movie/top/genre=Sci-Fi" },
  { title: "Thriller", filter: "movie/top/genre=Thriller" },
  { title: "Crime", filter: "series/top/genre=Crime" },
  { title: "Animation", filter: "series/top/genre=Animation" },
];

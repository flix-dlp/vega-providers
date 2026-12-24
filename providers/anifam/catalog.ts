import { Catalog } from "../types";

export const catalog: Catalog[] = [
  { title: "Trending Anime", filter: "home:trending" },
  { title: "Top Airing", filter: "home:top_airing" },
  { title: "Most Popular", filter: "home:most_popular" },
  { title: "Latest Episodes", filter: "home:latest" },
  { title: "New Releases", filter: "home:new_releases" },
  { title: "Top Movies", filter: "home:top_movies" },
  { title: "Completed Series", filter: "home:completed" },
  { title: "Top 10", filter: "home:top10" },
  { title: "All Anime Movies", filter: "browse:type=movie" },
  { title: "All Anime Series", filter: "browse:type=tv" },
];

export const genres: Catalog[] = [
  { title: "Action", filter: "browse:genre=action" },
  { title: "Adventure", filter: "browse:genre=adventure" },
  { title: "Comedy", filter: "browse:genre=comedy" },
  { title: "Drama", filter: "browse:genre=drama" },
  { title: "Fantasy", filter: "browse:genre=fantasy" },
  { title: "Horror", filter: "browse:genre=horror" },
  { title: "Mystery", filter: "browse:genre=mystery" },
  { title: "Romance", filter: "browse:genre=romance" },
  { title: "Sci-Fi", filter: "browse:genre=sci-fi" },
  { title: "Slice of Life", filter: "browse:genre=slice-of-life" },
  { title: "Sports", filter: "browse:genre=sports" },
  { title: "Supernatural", filter: "browse:genre=supernatural" },
  { title: "Thriller", filter: "browse:genre=thriller" },
];

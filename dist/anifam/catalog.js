// @vega-provider anifam
// @vega-version 2.1.0
var catalog = [
  {
    "title": "Trending Anime",
    "filter": "discover:tv:with_genres=16&with_original_language=ja&sort_by=popularity.desc",
    "hero": true
  },
  {
    "title": "Top Rated Anime",
    "filter": "discover:tv:with_genres=16&with_original_language=ja&vote_count.gte=150&sort_by=vote_average.desc"
  },
  {
    "title": "Anime Movies",
    "filter": "discover:movie:with_genres=16&with_original_language=ja&sort_by=popularity.desc"
  },
  {
    "title": "Latest Airing Anime",
    "filter": "discover:tv:with_genres=16&with_original_language=ja&vote_count.gte=10&sort_by=first_air_date.desc"
  },
  {
    "title": "Action Anime",
    "filter": "discover:tv:with_genres=16,10759&with_original_language=ja&sort_by=popularity.desc"
  }
];

var genres = [
  {
    "title": "Action & Adventure",
    "filter": "discover:tv:with_genres=16,10759&with_original_language=ja&sort_by=popularity.desc"
  },
  {
    "title": "Comedy",
    "filter": "discover:tv:with_genres=16,35&with_original_language=ja&sort_by=popularity.desc"
  },
  {
    "title": "Drama",
    "filter": "discover:tv:with_genres=16,18&with_original_language=ja&sort_by=popularity.desc"
  },
  {
    "title": "Sci-Fi & Fantasy",
    "filter": "discover:tv:with_genres=16,10765&with_original_language=ja&sort_by=popularity.desc"
  },
  {
    "title": "Mystery",
    "filter": "discover:tv:with_genres=16,9648&with_original_language=ja&sort_by=popularity.desc"
  },
  {
    "title": "Anime Movies",
    "filter": "discover:movie:with_genres=16&with_original_language=ja&sort_by=popularity.desc"
  }
];

module.exports = { catalog: catalog, genres: genres };

// @vega-provider rivestream
// @vega-version 2.1.0
var catalog = [
  {
    "title": "Trending Movies",
    "filter": "trending:movie:week",
    "hero": true
  },
  {
    "title": "Trending TV Series",
    "filter": "trending:tv:week"
  },
  {
    "title": "Popular Movies",
    "filter": "movie:popular"
  },
  {
    "title": "Top Rated Movies",
    "filter": "movie:top_rated"
  },
  {
    "title": "Bollywood & Hindi",
    "filter": "discover:movie:with_original_language=hi&sort_by=popularity.desc"
  },
  {
    "title": "Popular TV Series",
    "filter": "tv:popular"
  },
  {
    "title": "Anime Series",
    "filter": "discover:tv:with_genres=16&with_original_language=ja&sort_by=popularity.desc"
  }
];

var genres = [
  {
    "title": "Action",
    "filter": "discover:movie:with_genres=28&sort_by=popularity.desc"
  },
  {
    "title": "Comedy",
    "filter": "discover:movie:with_genres=35&sort_by=popularity.desc"
  },
  {
    "title": "Drama",
    "filter": "discover:movie:with_genres=18&sort_by=popularity.desc"
  },
  {
    "title": "Sci-Fi",
    "filter": "discover:movie:with_genres=878&sort_by=popularity.desc"
  },
  {
    "title": "Thriller",
    "filter": "discover:movie:with_genres=53&sort_by=popularity.desc"
  },
  {
    "title": "Horror",
    "filter": "discover:movie:with_genres=27&sort_by=popularity.desc"
  },
  {
    "title": "Animation",
    "filter": "discover:movie:with_genres=16&sort_by=popularity.desc"
  },
  {
    "title": "Crime",
    "filter": "discover:movie:with_genres=80&sort_by=popularity.desc"
  }
];

module.exports = { catalog: catalog, genres: genres };

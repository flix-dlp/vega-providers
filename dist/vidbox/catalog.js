// @vega-provider vidbox
// @vega-version 2.1.0
var catalog = [
  {
    "title": "Trending Now",
    "filter": "trending:all:week",
    "hero": true
  },
  {
    "title": "Bollywood & Hindi Movies",
    "filter": "discover:movie:with_original_language=hi&sort_by=popularity.desc"
  },
  {
    "title": "Hindi Web Series",
    "filter": "discover:tv:with_original_language=hi&sort_by=popularity.desc"
  },
  {
    "title": "South Indian Movies",
    "filter": "discover:movie:with_original_language=ta|te|ml|kn&sort_by=popularity.desc"
  },
  {
    "title": "Hollywood Movies",
    "filter": "discover:movie:with_original_language=en&sort_by=popularity.desc"
  },
  {
    "title": "Popular TV Series",
    "filter": "tv:popular"
  }
];

var genres = [
  {
    "title": "Hindi",
    "filter": "discover:movie:with_original_language=hi&sort_by=popularity.desc"
  },
  {
    "title": "Tamil",
    "filter": "discover:movie:with_original_language=ta&sort_by=popularity.desc"
  },
  {
    "title": "Telugu",
    "filter": "discover:movie:with_original_language=te&sort_by=popularity.desc"
  },
  {
    "title": "Malayalam",
    "filter": "discover:movie:with_original_language=ml&sort_by=popularity.desc"
  },
  {
    "title": "Action",
    "filter": "discover:movie:with_genres=28&sort_by=popularity.desc"
  },
  {
    "title": "Drama",
    "filter": "discover:movie:with_genres=18&sort_by=popularity.desc"
  },
  {
    "title": "Comedy",
    "filter": "discover:movie:with_genres=35&sort_by=popularity.desc"
  },
  {
    "title": "Thriller",
    "filter": "discover:movie:with_genres=53&sort_by=popularity.desc"
  }
];

module.exports = { catalog: catalog, genres: genres };

// @vega-provider histream
// @vega-version 2.1.1
var catalog = [
  {
    "title": "Trending Hindi & Indian",
    "filter": "discover:tv:with_original_language=hi&sort_by=popularity.desc",
    "hero": true
  },
  {
    "title": "Indian Reality & Shows",
    "filter": "discover:tv:with_genres=10764&with_original_language=hi&sort_by=popularity.desc"
  },
  {
    "title": "Hindi Movies",
    "filter": "discover:movie:with_original_language=hi&sort_by=popularity.desc"
  },
  {
    "title": "South Indian Movies",
    "filter": "discover:movie:with_original_language=ta|te|ml|kn&sort_by=popularity.desc"
  },
  {
    "title": "Hollywood Movies",
    "filter": "movie:popular"
  },
  {
    "title": "Anime Series",
    "filter": "discover:tv:with_genres=16&with_original_language=ja&sort_by=popularity.desc"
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

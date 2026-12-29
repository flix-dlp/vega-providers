// @vega-provider rivestream
// @vega-version 2.1.0
var TMDB_PROXY_URL = 'https://db.wecollege.net/3';
var TMDB_DIRECT_URL = 'https://api.themoviedb.org/3';
var DEFAULT_TMDB_API_KEY = '439c478a771f35c05022f9feabcca01c';
var TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/';
var CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
var DEFAULT_PROVIDER_TYPE = "movie";
var SEARCH_MODE = "all";

function getTmdbApiKey(providerContext) {
  try {
    if (providerContext && providerContext.kvStore && typeof providerContext.kvStore.get === 'function') {
      return providerContext.kvStore.get('tmdbApiKey').then(function (val) {
        if (typeof val === 'string' && val.trim().length > 8) {
          return val.trim();
        }
        return DEFAULT_TMDB_API_KEY;
      }).catch(function () {
        return DEFAULT_TMDB_API_KEY;
      });
    }
  } catch (e) {}
  return Promise.resolve(DEFAULT_TMDB_API_KEY);
}

function getPreferredLanguage(providerContext) {
  try {
    if (providerContext && providerContext.kvStore && typeof providerContext.kvStore.get === 'function') {
      return providerContext.kvStore.get('language').then(function (val) {
        if (typeof val === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(val.trim())) {
          return val.trim();
        }
        return 'en-US';
      }).catch(function () {
        return 'en-US';
      });
    }
  } catch (e) {}
  return Promise.resolve('en-US');
}

function fetchJson(url, timeoutMs) {
  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = null;
  if (controller && timeoutMs) {
    timer = setTimeout(function () {
      try { controller.abort(); } catch (e) {}
    }, timeoutMs);
  }
  var opts = {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
  };
  if (controller) opts.signal = controller.signal;
  return fetch(url, opts)
    .then(function (res) {
      if (!res || !res.ok) {
        throw new Error('HTTP ' + (res ? res.status : 0));
      }
      return res.json();
    })
    .finally(function () {
      if (timer) clearTimeout(timer);
    });
}

function tmdbGet(pathWithQuery, providerContext) {
  return getTmdbApiKey(providerContext).then(function (apiKey) {
    var sep = pathWithQuery.indexOf('?') === -1 ? '?' : '&';
    var proxyUrl = TMDB_PROXY_URL + pathWithQuery;
    var directUrl = TMDB_DIRECT_URL + pathWithQuery + sep + 'api_key=' + encodeURIComponent(apiKey);
    var usesCustomKey = apiKey !== DEFAULT_TMDB_API_KEY;
    var first = usesCustomKey ? directUrl : proxyUrl;
    var second = usesCustomKey ? proxyUrl + sep + 'api_key=' + encodeURIComponent(apiKey) : directUrl;

    return fetchJson(first, 12000).catch(function () {
      return fetchJson(second, 12000);
    });
  });
}

function parseYear(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return undefined;
  var m = /^(\d{4})/.exec(dateStr);
  return m ? parseInt(m[1], 10) : undefined;
}

function detectIsAnime(item) {
  if (!item) return false;
  var genreIds = Array.isArray(item.genre_ids)
    ? item.genre_ids
    : Array.isArray(item.genres)
      ? item.genres.map(function (g) { return g && g.id; })
      : [];
  var hasAnim = genreIds.indexOf(16) !== -1;
  var origLang = String(item.original_language || '').toLowerCase();
  var countries = Array.isArray(item.origin_country) ? item.origin_country : [];
  return hasAnim && (origLang === 'ja' || countries.indexOf('JP') !== -1);
}

function imgUrl(path, size) {
  if (!path || typeof path !== 'string') return '';
  if (/^https?:\/\//i.test(path)) return path;
  return TMDB_IMAGE_BASE + (size || 'w500') + path;
}

function encodeLinkPayload(obj) {
  return JSON.stringify(obj);
}

function parseLinkPayload(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  var s = String(raw).trim();
  if (!s) return null;
  if (s.charAt(0) === '{') {
    try {
      return JSON.parse(s);
    } catch (e) {}
  }
  if (/^tt\d+$/i.test(s)) {
    return { imdbId: s, mediaType: DEFAULT_PROVIDER_TYPE };
  }
  var m = /^(movie|tv|series|anime):(\d+)(?::(\d+):(\d+))?$/i.exec(s);
  if (m) {
    var mt = m[1].toLowerCase() === 'movie' ? 'movie' : 'tv';
    return {
      tmdbId: m[2],
      mediaType: mt,
      season: m[3] ? parseInt(m[3], 10) : undefined,
      episode: m[4] ? parseInt(m[4], 10) : undefined,
    };
  }
  if (/^\d+$/.test(s)) {
    return { tmdbId: s, mediaType: DEFAULT_PROVIDER_TYPE };
  }
  return null;
}

function mapTmdbItemToPost(item, fallbackMediaType) {
  if (!item || !item.id) return null;
  var rawType = item.media_type || fallbackMediaType || (item.first_air_date ? 'tv' : 'movie');
  if (rawType === 'person') return null;
  var mediaType = rawType === 'tv' || rawType === 'series' ? 'tv' : 'movie';
  var vegaType = mediaType === 'tv' ? 'series' : 'movie';
  var title = item.title || item.name || item.original_title || item.original_name || '';
  if (!title) return null;
  var releaseDate = item.release_date || item.first_air_date || '';
  var year = parseYear(releaseDate);
  var isAnime = detectIsAnime(item);
  var poster = imgUrl(item.poster_path, 'w500');
  var backdrop = imgUrl(item.backdrop_path, 'w1280');
  var payload = {
    tmdbId: String(item.id),
    mediaType: mediaType,
    title: title,
    originalTitle: item.original_title || item.original_name || title,
    year: year,
    releaseDate: releaseDate,
    originalLanguage: item.original_language || '',
    isAnime: isAnime,
  };
  return {
    id: mediaType + ':' + String(item.id),
    title: title,
    link: encodeLinkPayload(payload),
    image: poster || backdrop || '',
    background: backdrop || poster || '',
    description: item.overview || '',
    type: vegaType,
    year: year,
    rating: typeof item.vote_average === 'number' ? Math.round(item.vote_average * 10) / 10 : undefined,
    isAnime: isAnime,
    ids: {
      tmdb: Number(item.id),
    },
  };
}

function buildFilterPath(filter, page, lang) {
  var p = Math.max(1, parseInt(page, 10) || 1);
  var f = String(filter || 'trending:movie:week').trim();
  var langQ = '&language=' + encodeURIComponent(lang || 'en-US') + '&page=' + p;

  if (f.indexOf('trending:') === 0) {
    var tp = f.split(':');
    var target = tp[1] || 'all';
    var windowType = tp[2] || 'week';
    return {
      path: '/trending/' + encodeURIComponent(target) + '/' + encodeURIComponent(windowType) + '?' + langQ.slice(1),
      mediaType: target === 'tv' ? 'tv' : target === 'movie' ? 'movie' : '',
    };
  }
  if (f.indexOf('movie:') === 0) {
    return {
      path: '/movie/' + encodeURIComponent(f.slice(6)) + '?' + langQ.slice(1),
      mediaType: 'movie',
    };
  }
  if (f.indexOf('tv:') === 0) {
    return {
      path: '/tv/' + encodeURIComponent(f.slice(3)) + '?' + langQ.slice(1),
      mediaType: 'tv',
    };
  }
  if (f.indexOf('discover:') === 0) {
    var rest = f.slice(9);
    var colon = rest.indexOf(':');
    var kind = colon === -1 ? 'movie' : rest.slice(0, colon);
    var qs = colon === -1 ? '' : rest.slice(colon + 1);
    var mt = kind === 'tv' ? 'tv' : 'movie';
    return {
      path: '/discover/' + mt + '?' + (qs ? qs + '&' : '') + 'include_adult=false' + langQ,
      mediaType: mt,
    };
  }
  if (f.charAt(0) === '/') {
    var sep = f.indexOf('?') === -1 ? '?' : '&';
    return {
      path: f + sep + langQ.slice(1),
      mediaType: f.indexOf('/tv') !== -1 ? 'tv' : 'movie',
    };
  }
  return {
    path: '/trending/all/week?' + langQ.slice(1),
    mediaType: '',
  };
}

function cinemetaFallbackCatalog(filter, page) {
  var isTv = String(filter || '').indexOf('tv') !== -1;
  var kind = isTv ? 'series' : 'movie';
  var skip = Math.max(0, ((parseInt(page, 10) || 1) - 1) * 20);
  var url = CINEMETA_BASE + '/catalog/' + kind + '/top/skip=' + skip + '.json';
  return fetchJson(url, 10000).then(function (data) {
    var metas = (data && Array.isArray(data.metas)) ? data.metas : [];
    return metas.map(function (m) {
      var imdbId = m.imdb_id || m.id || '';
      var yr = parseYear(m.releaseInfo || m.year);
      return {
        id: imdbId,
        title: m.name || '',
        link: encodeLinkPayload({
          imdbId: imdbId,
          mediaType: isTv ? 'tv' : 'movie',
          title: m.name || '',
          year: yr,
        }),
        image: m.poster || '',
        background: m.background || m.poster || '',
        description: m.description || '',
        type: isTv ? 'series' : 'movie',
        year: yr,
        rating: m.imdbRating ? parseFloat(m.imdbRating) : undefined,
        ids: imdbId && /^tt\d+$/i.test(imdbId) ? { imdb: imdbId } : undefined,
      };
    }).filter(function (x) { return Boolean(x.title && x.link); });
  }).catch(function () {
    return [];
  });
}

function getPosts(args) {
  args = args || {};
  var filter = args.filter;
  var page = args.page || 1;
  var providerContext = args.providerContext;
  return getPreferredLanguage(providerContext).then(function (lang) {
    var req = buildFilterPath(filter, page, lang);
    return tmdbGet(req.path, providerContext).then(function (data) {
      var results = (data && Array.isArray(data.results)) ? data.results : [];
      var posts = [];
      for (var i = 0; i < results.length; i++) {
        var mapped = mapTmdbItemToPost(results[i], req.mediaType);
        if (mapped) posts.push(mapped);
      }
      return posts;
    });
  }).catch(function () {
    return cinemetaFallbackCatalog(filter, page);
  });
}

function getSearchPosts(args) {
  args = args || {};
  var query = String(args.searchQuery || '').trim();
  var page = Math.max(1, parseInt(args.page, 10) || 1);
  var providerContext = args.providerContext;
  if (!query) return Promise.resolve([]);

  return getPreferredLanguage(providerContext).then(function (lang) {
    var q = encodeURIComponent(query);
    var path = '/search/multi?query=' + q + '&include_adult=false&language=' + encodeURIComponent(lang) + '&page=' + page;
    return tmdbGet(path, providerContext).then(function (data) {
      var results = (data && Array.isArray(data.results)) ? data.results : [];
      var posts = [];
      for (var i = 0; i < results.length; i++) {
        var item = results[i];
        if (!item || (item.media_type !== 'movie' && item.media_type !== 'tv')) continue;
        var mapped = mapTmdbItemToPost(item, item.media_type);
        if (!mapped) continue;
        posts.push(mapped);
      }
      if (SEARCH_MODE === 'anime') {
        var animeOnly = posts.filter(function (p) { return p.isAnime; });
        if (animeOnly.length > 0) return animeOnly;
      }
      return posts;
    });
  }).catch(function () {
    var q = encodeURIComponent(query);
    return Promise.all([
      fetchJson(CINEMETA_BASE + '/catalog/movie/top/search=' + q + '.json', 8000).catch(function () { return null; }),
      fetchJson(CINEMETA_BASE + '/catalog/series/top/search=' + q + '.json', 8000).catch(function () { return null; }),
    ]).then(function (pair) {
      var out = [];
      for (var idx = 0; idx < 2; idx++) {
        var mt = idx === 0 ? 'movie' : 'tv';
        var metas = (pair[idx] && Array.isArray(pair[idx].metas)) ? pair[idx].metas : [];
        for (var j = 0; j < metas.length; j++) {
          var m = metas[j];
          var imdbId = m.imdb_id || m.id || '';
          if (!imdbId || !m.name) continue;
          out.push({
            id: imdbId,
            title: m.name,
            link: encodeLinkPayload({ imdbId: imdbId, mediaType: mt, title: m.name, year: parseYear(m.releaseInfo || m.year) }),
            image: m.poster || '',
            background: m.background || m.poster || '',
            description: m.description || '',
            type: mt === 'tv' ? 'series' : 'movie',
            year: parseYear(m.releaseInfo || m.year),
            ids: /^tt\d+$/i.test(imdbId) ? { imdb: imdbId } : undefined,
          });
        }
      }
      return out;
    });
  });
}

function resolveTmdbIdFromImdb(imdbId, mediaType, providerContext) {
  return tmdbGet('/find/' + encodeURIComponent(imdbId) + '?external_source=imdb_id', providerContext)
    .then(function (data) {
      if (!data) return null;
      var movieHit = Array.isArray(data.movie_results) && data.movie_results[0];
      var tvHit = Array.isArray(data.tv_results) && data.tv_results[0];
      if (mediaType === 'tv' && tvHit) return { tmdbId: String(tvHit.id), mediaType: 'tv' };
      if (mediaType === 'movie' && movieHit) return { tmdbId: String(movieHit.id), mediaType: 'movie' };
      if (movieHit) return { tmdbId: String(movieHit.id), mediaType: 'movie' };
      if (tvHit) return { tmdbId: String(tvHit.id), mediaType: 'tv' };
      return null;
    })
    .catch(function () {
      return null;
    });
}

function getDetails(args) {
  args = args || {};
  var parsed = parseLinkPayload(args.link || args.id);
  var providerContext = args.providerContext;
  if (!parsed) return Promise.resolve(undefined);

  var resolveId = parsed.tmdbId
    ? Promise.resolve({ tmdbId: String(parsed.tmdbId), mediaType: parsed.mediaType === 'tv' ? 'tv' : 'movie' })
    : (parsed.imdbId ? resolveTmdbIdFromImdb(parsed.imdbId, parsed.mediaType, providerContext) : Promise.resolve(null));

  return resolveId.then(function (ref) {
    if (!ref) return undefined;
    return tmdbGet('/' + ref.mediaType + '/' + encodeURIComponent(ref.tmdbId) + '?append_to_response=external_ids,images', providerContext)
      .then(function (d) {
        if (!d) return undefined;
        var logos = (d.images && Array.isArray(d.images.logos)) ? d.images.logos : [];
        var enLogo = logos.find(function (l) { return l.iso_639_1 === 'en'; }) || logos[0];
        var imdbId = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || parsed.imdbId;
        return {
          title: d.title || d.name || parsed.title,
          background: imgUrl(d.backdrop_path, 'w1280'),
          poster: imgUrl(d.poster_path, 'w500'),
          logo: enLogo ? imgUrl(enLogo.file_path, 'w500') : undefined,
          description: d.overview || '',
          genres: Array.isArray(d.genres) ? d.genres.map(function (g) { return g.name; }).filter(Boolean) : undefined,
          rating: typeof d.vote_average === 'number' ? Math.round(d.vote_average * 10) / 10 : undefined,
          year: parseYear(d.release_date || d.first_air_date),
          ids: {
            tmdb: Number(d.id),
            imdb: imdbId || undefined,
          },
        };
      });
  }).catch(function () {
    return undefined;
  });
}

function getMetaFromCinemeta(imdbId, mediaType) {
  var cType = mediaType === 'tv' ? 'series' : 'movie';
  return fetchJson(CINEMETA_BASE + '/meta/' + cType + '/' + encodeURIComponent(imdbId) + '.json', 10000)
    .then(function (data) {
      var m = data && data.meta;
      if (!m) throw new Error('Cinemeta meta missing');
      var yr = parseYear(m.releaseInfo || m.year);
      var basePayload = {
        imdbId: imdbId,
        mediaType: mediaType === 'tv' ? 'tv' : 'movie',
        title: m.name || '',
        year: yr,
      };
      var linkList = [];
      if (mediaType === 'tv' && Array.isArray(m.videos) && m.videos.length > 0) {
        var seasonMap = {};
        for (var i = 0; i < m.videos.length; i++) {
          var v = m.videos[i];
          var sn = Number(v.season);
          if (!sn || sn < 1) continue;
          if (!seasonMap[sn]) seasonMap[sn] = [];
          seasonMap[sn].push({
            seasonNumber: sn,
            episodeNumber: Number(v.episode) || 1,
            title: 'Ep ' + (v.episode || 1) + (v.name ? ' - ' + v.name : ''),
            description: v.overview || '',
            image: v.thumbnail || undefined,
            link: encodeLinkPayload({
              imdbId: imdbId,
              mediaType: 'tv',
              title: m.name || '',
              year: yr,
              season: sn,
              episode: Number(v.episode) || 1,
            }),
            type: 'series',
          });
        }
        var sNums = Object.keys(seasonMap).map(Number).sort(function (a, b) { return a - b; });
        for (var j = 0; j < sNums.length; j++) {
          var eps = seasonMap[sNums[j]].sort(function (a, b) { return (a.episodeNumber || 0) - (b.episodeNumber || 0); });
          linkList.push({
            seasonNumber: sNums[j],
            title: 'Season ' + sNums[j],
            directLinks: eps,
          });
        }
      } else {
        linkList.push({
          title: 'Full Movie',
          quality: 'HD',
          directLinks: [{
            title: 'Play Movie',
            link: encodeLinkPayload(basePayload),
            type: 'movie',
          }],
        });
      }
      return {
        title: m.name || '',
        image: m.background || m.poster || '',
        poster: m.poster || '',
        logo: m.logo || undefined,
        synopsis: m.description || '',
        imdbId: imdbId,
        type: mediaType === 'tv' ? 'series' : 'movie',
        populateMeta: false,
        tags: Array.isArray(m.genres) ? m.genres : undefined,
        cast: Array.isArray(m.cast) ? m.cast.slice(0, 12) : undefined,
        rating: m.imdbRating ? String(m.imdbRating) : undefined,
        linkList: linkList,
      };
    });
}

function getMeta(args) {
  args = args || {};
  var parsed = parseLinkPayload(args.link);
  var providerContext = args.providerContext;
  if (!parsed) {
    throw new Error('Invalid metadata link');
  }

  var resolveId = parsed.tmdbId
    ? Promise.resolve({ tmdbId: String(parsed.tmdbId), mediaType: parsed.mediaType === 'tv' ? 'tv' : 'movie' })
    : (parsed.imdbId ? resolveTmdbIdFromImdb(parsed.imdbId, parsed.mediaType, providerContext) : Promise.resolve(null));

  return getPreferredLanguage(providerContext).then(function (lang) {
    return resolveId.then(function (ref) {
      if (!ref) {
        if (parsed.imdbId) {
          return getMetaFromCinemeta(parsed.imdbId, parsed.mediaType || DEFAULT_PROVIDER_TYPE);
        }
        throw new Error('Could not resolve TMDB/IMDb ID');
      }
      var path = '/' + ref.mediaType + '/' + encodeURIComponent(ref.tmdbId)
        + '?append_to_response=external_ids,credits,videos,images&language=' + encodeURIComponent(lang);

      return tmdbGet(path, providerContext).then(function (d) {
        if (!d || !d.id) {
          throw new Error('Empty TMDB metadata');
        }
        var mediaType = ref.mediaType;
        var title = d.title || d.name || parsed.title || '';
        var originalTitle = d.original_title || d.original_name || title;
        var releaseDate = d.release_date || d.first_air_date || '';
        var year = parseYear(releaseDate);
        var imdbId = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || parsed.imdbId || '';
        var isAnime = detectIsAnime(d);
        var genres = Array.isArray(d.genres) ? d.genres.map(function (g) { return g.name; }).filter(Boolean) : [];
        var cast = (d.credits && Array.isArray(d.credits.cast))
          ? d.credits.cast.slice(0, 12).map(function (c) { return c.name; }).filter(Boolean)
          : [];
        var videos = (d.videos && Array.isArray(d.videos.results)) ? d.videos.results : [];
        var trailer = videos.find(function (v) { return v.site === 'YouTube' && v.type === 'Trailer'; })
          || videos.find(function (v) { return v.site === 'YouTube'; });
        var logos = (d.images && Array.isArray(d.images.logos)) ? d.images.logos : [];
        var enLogo = logos.find(function (l) { return l.iso_639_1 === 'en'; }) || logos[0];

        var basePayload = {
          tmdbId: String(d.id),
          imdbId: imdbId || undefined,
          mediaType: mediaType,
          title: title,
          originalTitle: originalTitle,
          year: year,
          releaseDate: releaseDate,
          originalLanguage: d.original_language || '',
          isAnime: isAnime,
          totalSeasons: mediaType === 'tv' ? (d.number_of_seasons || undefined) : undefined,
        };

        var linkList = [];
        if (mediaType === 'tv') {
          var seasons = Array.isArray(d.seasons) ? d.seasons : [];
          var validSeasons = seasons.filter(function (s) {
            return s && s.season_number >= 1 && (s.episode_count || 0) > 0;
          });
          if (validSeasons.length === 0 && seasons.length > 0) {
            validSeasons = seasons.filter(function (s) { return s && (s.episode_count || 0) > 0; });
          }
          for (var i = 0; i < validSeasons.length; i++) {
            var s = validSeasons[i];
            var epPayload = Object.assign({}, basePayload, {
              season: s.season_number,
              episodeCount: s.episode_count || 0,
            });
            linkList.push({
              seasonNumber: s.season_number,
              title: s.name || ('Season ' + s.season_number),
              episodesLink: encodeLinkPayload(epPayload),
            });
          }
        } else {
          linkList.push({
            title: 'Full Movie',
            quality: 'HD',
            directLinks: [{
              title: 'Play Movie',
              link: encodeLinkPayload(basePayload),
              type: 'movie',
            }],
          });
        }

        return {
          title: title,
          image: imgUrl(d.backdrop_path, 'w1280') || imgUrl(d.poster_path, 'w500'),
          poster: imgUrl(d.poster_path, 'w500'),
          logo: enLogo ? imgUrl(enLogo.file_path, 'w500') : undefined,
          synopsis: d.overview || '',
          isAnime: isAnime,
          imdbId: imdbId || undefined,
          tmdbId: Number(d.id),
          type: mediaType === 'tv' ? 'series' : 'movie',
          populateMeta: false,
          tags: genres.length ? genres : undefined,
          cast: cast.length ? cast : undefined,
          rating: typeof d.vote_average === 'number' && d.vote_average > 0 ? d.vote_average.toFixed(1) : undefined,
          trailerUrl: trailer && trailer.key ? 'https://www.youtube.com/watch?v=' + trailer.key : undefined,
          linkList: linkList,
        };
      }).catch(function (err) {
        if (parsed.imdbId) {
          return getMetaFromCinemeta(parsed.imdbId, ref.mediaType);
        }
        throw err;
      });
    });
  });
}

function getEpisodes(args) {
  args = args || {};
  var parsed = parseLinkPayload(args.url);
  var providerContext = args.providerContext;
  if (!parsed || !parsed.tmdbId) return Promise.resolve([]);

  var seasonNum = parseInt(parsed.season, 10) || 1;
  var basePayload = {
    tmdbId: String(parsed.tmdbId),
    imdbId: parsed.imdbId || undefined,
    mediaType: 'tv',
    title: parsed.title || '',
    originalTitle: parsed.originalTitle || parsed.title || '',
    year: parsed.year,
    releaseDate: parsed.releaseDate || '',
    originalLanguage: parsed.originalLanguage || '',
    isAnime: Boolean(parsed.isAnime),
    totalSeasons: parsed.totalSeasons,
  };

  return getPreferredLanguage(providerContext).then(function (lang) {
    var path = '/tv/' + encodeURIComponent(parsed.tmdbId) + '/season/' + seasonNum + '?language=' + encodeURIComponent(lang);
    return tmdbGet(path, providerContext);
  }).then(function (data) {
    var episodes = (data && Array.isArray(data.episodes)) ? data.episodes : [];
    if (episodes.length === 0) throw new Error('No episodes');
    return episodes.map(function (ep) {
      var epNum = Number(ep.episode_number) || 1;
      var epTitle = ep.name ? ('Ep ' + epNum + ' - ' + ep.name) : ('Episode ' + epNum);
      return {
        seasonNumber: seasonNum,
        episodeNumber: epNum,
        id: parsed.tmdbId + '-s' + seasonNum + 'e' + epNum,
        title: epTitle,
        description: ep.overview || '',
        image: ep.still_path ? imgUrl(ep.still_path, 'w500') : undefined,
        link: encodeLinkPayload(Object.assign({}, basePayload, {
          season: seasonNum,
          episode: epNum,
        })),
      };
    });
  }).catch(function () {
    var count = parseInt(parsed.episodeCount, 10) || 0;
    var fallback = [];
    for (var i = 1; i <= count; i++) {
      fallback.push({
        seasonNumber: seasonNum,
        episodeNumber: i,
        id: parsed.tmdbId + '-s' + seasonNum + 'e' + i,
        title: 'Episode ' + i,
        link: encodeLinkPayload(Object.assign({}, basePayload, {
          season: seasonNum,
          episode: i,
        })),
      });
    }
    return fallback;
  });
}

module.exports = { getPosts: getPosts, getSearchPosts: getSearchPosts, getDetails: getDetails };

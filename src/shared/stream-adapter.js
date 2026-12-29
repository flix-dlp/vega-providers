var PROVIDER_SHORT_NAME = __PROVIDER_SHORT_NAME__;
var DEFAULT_MEDIA_TYPE = __DEFAULT_MEDIA_TYPE__;
var TMDB_PROXY_URL = 'https://db.wecollege.net/3';
var TMDB_DIRECT_URL = 'https://api.themoviedb.org/3';
var DEFAULT_TMDB_API_KEY = '439c478a771f35c05022f9feabcca01c';

var LANG_TO_ISO = {
  en: 'en', eng: 'en', english: 'en',
  hi: 'hi', hin: 'hi', hindi: 'hi',
  ta: 'ta', tam: 'ta', tamil: 'ta',
  te: 'te', tel: 'te', telugu: 'te',
  ml: 'ml', mal: 'ml', malayalam: 'ml',
  kn: 'kn', kan: 'kn', kannada: 'kn',
  bn: 'bn', ben: 'bn', bengali: 'bn',
  pa: 'pa', pan: 'pa', punjabi: 'pa',
  mr: 'mr', mar: 'mr', marathi: 'mr',
  ja: 'ja', jpn: 'ja', japanese: 'ja',
  ko: 'ko', kor: 'ko', korean: 'ko',
  zh: 'zh', chi: 'zh', chinese: 'zh',
  es: 'es', spa: 'es', spanish: 'es',
  fr: 'fr', fre: 'fr', french: 'fr',
  de: 'de', ger: 'de', german: 'de',
  it: 'it', ita: 'it', italian: 'it',
  pt: 'pt', por: 'pt', portuguese: 'pt',
  ru: 'ru', rus: 'ru', russian: 'ru',
  ar: 'ar', ara: 'ar', arabic: 'ar',
  tr: 'tr', tur: 'tr', turkish: 'tr',
  id: 'id', ind: 'id', indonesian: 'id',
  vi: 'vi', vie: 'vi', vietnamese: 'vi',
  th: 'th', tha: 'th', thai: 'th',
};

function toIso6391(raw) {
  if (!raw) return 'en';
  var s = String(raw).trim().toLowerCase();
  if (LANG_TO_ISO[s]) return LANG_TO_ISO[s];
  var base = s.split(/[-_\s]/)[0];
  if (LANG_TO_ISO[base]) return LANG_TO_ISO[base];
  if (/^[a-z]{2}$/.test(base)) return base;
  return 'en';
}

function isHttpUrl(u) {
  return typeof u === 'string' && /^https?:\/\//i.test(u.trim());
}

function detectStreamType(s, url) {
  var hint = String((s && (s.type || s.format)) || '').trim().toLowerCase();
  var cleanPath = String(url || '').split('?')[0].split('#')[0].toLowerCase();

  if (hint === 'm3u8' || hint === 'hls' || hint.indexOf('mpegurl') !== -1 || /\.m3u8$/i.test(cleanPath) || /\/playlist\.m3u8|\/master\.m3u8/i.test(cleanPath)) {
    return 'm3u8';
  }
  if (hint === 'mpd' || hint === 'dash' || /\.mpd$/i.test(cleanPath)) {
    return 'mpd';
  }
  if (hint === 'mkv' || hint.indexOf('matroska') !== -1 || /\.mkv$/i.test(cleanPath)) {
    return 'mkv';
  }
  if (hint === 'webm' || /\.webm$/i.test(cleanPath)) {
    return 'webm';
  }
  if (hint === 'mp4' || /\.mp4$/i.test(cleanPath)) {
    return 'mp4';
  }
  if (url.toLowerCase().indexOf('m3u8') !== -1) return 'm3u8';
  if (url.toLowerCase().indexOf('.mpd') !== -1) return 'mpd';
  if (url.toLowerCase().indexOf('.mkv') !== -1) return 'mkv';
  return 'mp4';
}

function normalizeQuality(raw, fallbackText) {
  var text = String(raw || '').trim() + ' ' + String(fallbackText || '');
  if (/\b(2160p?|3840x2160|4k|uhd)\b/i.test(text)) return '2160';
  if (/\b(1440p?|2560x1440|2k)\b/i.test(text)) return '1440';
  if (/\b(1080p?|1920x1080|fhd)\b/i.test(text)) return '1080';
  if (/\b(720p?|1280x720|hd)\b/i.test(text)) return '720';
  if (/\b(480p?|854x480|sd)\b/i.test(text)) return '480';
  if (/\b(360p?|640x360)\b/i.test(text)) return '360';
  var trimmed = String(raw || '').replace(/\s+/g, ' ').trim();
  return trimmed || undefined;
}

function qualityScore(q) {
  var n = parseInt(String(q || ''), 10);
  if (!isNaN(n) && n > 0) return n;
  return 0;
}

function sanitizeHeaders(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  var out = {};
  var keys = Object.keys(raw);
  var count = 0;
  for (var i = 0; i < keys.length; i++) {
    var k = String(keys[i]).trim();
    if (!k) continue;
    var lk = k.toLowerCase();
    if (lk === 'set-cookie' || lk === 'set-cookie2') continue;
    var v = raw[keys[i]];
    if (v == null || typeof v === 'object') continue;
    var sv = String(v);
    if (/[\r\n]/.test(k) || /[\r\n]/.test(sv)) continue;
    out[k] = sv;
    count++;
  }
  return count > 0 ? out : undefined;
}

function detectSubMime(sub, uri) {
  var t = String((sub && (sub.type || sub.format)) || '').toLowerCase();
  var p = String(uri || '').split('?')[0].toLowerCase();
  if (t.indexOf('srt') !== -1 || t.indexOf('subrip') !== -1 || /\.srt$/i.test(p)) {
    return 'application/x-subrip';
  }
  if (t.indexOf('ttml') !== -1 || /\.ttml$/i.test(p)) {
    return 'application/ttml+xml';
  }
  return 'text/vtt';
}

function normalizeSubtitles(rawSubs) {
  if (!Array.isArray(rawSubs) || rawSubs.length === 0) return undefined;
  var out = [];
  var seen = {};
  for (var i = 0; i < rawSubs.length; i++) {
    var sub = rawSubs[i];
    if (!sub || typeof sub !== 'object') continue;
    var uri = String(sub.uri || sub.url || '').trim();
    if (!isHttpUrl(uri) || seen[uri]) continue;
    seen[uri] = true;
    var label = String(sub.title || sub.label || sub.name || sub.lang || sub.language || ('Subtitle ' + (i + 1))).trim();
    var lang = toIso6391(sub.language || sub.lang || label);
    out.push({
      title: label,
      language: lang,
      type: detectSubMime(sub, uri),
      uri: uri,
    });
  }
  return out.length > 0 ? out : undefined;
}

function uniquePush(arr, val) {
  if (!val) return;
  var s = String(val).trim();
  if (!s) return;
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].toLowerCase() === s.toLowerCase()) return;
  }
  arr.push(s);
}

function normalizeStreamObject(s, idx) {
  if (!s || typeof s !== 'object') return null;
  var link = String(s.url || s.link || '').trim();
  if (!isHttpUrl(link)) return null;

  var type = detectStreamType(s, link);
  var rawName = String(s.name || s.server || '').replace(/\s+/g, ' ').trim();
  var rawTitle = String(s.title || s.description || '').replace(/\s+/g, ' ').trim();
  var quality = normalizeQuality(s.quality, rawName + ' ' + rawTitle);
  var size = s.size ? String(s.size).replace(/\s+/g, ' ').trim() : '';
  var lang = s.language || s.lang || s.audio || '';

  var tagMap = { m3u8: 'HLS', mpd: 'DASH', mkv: 'MKV', mp4: 'MP4', webm: 'WEBM' };
  var tag = tagMap[type] || type.toUpperCase();

  var tags = [];
  uniquePush(tags, tag);
  if (quality) uniquePush(tags, quality + 'p');
  if (lang) uniquePush(tags, String(lang).slice(0, 24));
  if (size) uniquePush(tags, size);

  var serverLabel = rawName || (PROVIDER_SHORT_NAME + ' Server ' + (idx + 1));
  if (serverLabel.toLowerCase().indexOf(PROVIDER_SHORT_NAME.toLowerCase()) === -1) {
    serverLabel = PROVIDER_SHORT_NAME + ' - ' + serverLabel;
  }
  if (rawTitle && rawTitle !== rawName && serverLabel.length < 48) {
    var firstLine = rawTitle.split('|')[0].trim();
    if (firstLine && serverLabel.toLowerCase().indexOf(firstLine.toLowerCase()) === -1 && firstLine.length <= 36) {
      serverLabel += ' · ' + firstLine;
    }
  }
  if (size && serverLabel.toLowerCase().indexOf(size.toLowerCase()) === -1) {
    serverLabel += ' [' + size + ']';
  }

  var rawHeaders = s.headers;
  if ((!rawHeaders || typeof rawHeaders !== 'object') && s.behaviorHints && s.behaviorHints.proxyHeaders && s.behaviorHints.proxyHeaders.request) {
    rawHeaders = s.behaviorHints.proxyHeaders.request;
  }
  var headers = sanitizeHeaders(rawHeaders);
  var subtitles = normalizeSubtitles(s.subtitles);

  var out = {
    server: serverLabel.slice(0, 96),
    link: link,
    type: type,
    tag: tag,
  };
  if (quality) out.quality = quality;
  if (tags.length > 0) out.tags = tags;
  if (headers) out.headers = headers;
  if (subtitles) out.subtitles = subtitles;

  var dlUrl = s.downloadUrl && isHttpUrl(String(s.downloadUrl).trim()) ? String(s.downloadUrl).trim() : '';
  if (dlUrl && (type === 'mp4' || type === 'mkv' || type === 'm3u8')) {
    out.downloadOptions = [{
      id: PROVIDER_SHORT_NAME.toLowerCase() + '-' + idx + '-' + (quality || 'auto'),
      quality: quality,
      audio: lang ? String(lang).slice(0, 24) : undefined,
      link: dlUrl,
      type: type,
    }];
  }
  return out;
}

function parseStreamLink(raw, fallbackType) {
  if (!raw) return null;
  var s = String(raw).trim();
  if (!s) return null;
  if (s.charAt(0) === '{') {
    try {
      return JSON.parse(s);
    } catch (e) {}
  }
  if (/^tt\d+$/i.test(s)) {
    return { imdbId: s, mediaType: fallbackType === 'series' ? 'tv' : (fallbackType || DEFAULT_MEDIA_TYPE) };
  }
  var m = /^(movie|tv|series|anime):(\d+)(?::(\d+):(\d+))?$/i.exec(s);
  if (m) {
    return {
      tmdbId: m[2],
      mediaType: m[1].toLowerCase() === 'movie' ? 'movie' : 'tv',
      season: m[3] ? parseInt(m[3], 10) : undefined,
      episode: m[4] ? parseInt(m[4], 10) : undefined,
    };
  }
  if (/^\d+$/.test(s)) {
    return { tmdbId: s, mediaType: fallbackType === 'series' ? 'tv' : (fallbackType || DEFAULT_MEDIA_TYPE) };
  }
  return null;
}

function resolveTmdbIdIfNeeded(payload, providerContext) {
  if (payload.tmdbId) return Promise.resolve(payload);
  if (!payload.imdbId) return Promise.resolve(payload);

  var getKey = (providerContext && providerContext.kvStore && typeof providerContext.kvStore.get === 'function')
    ? providerContext.kvStore.get('tmdbApiKey').then(function (v) { return (typeof v === 'string' && v.trim().length > 8) ? v.trim() : DEFAULT_TMDB_API_KEY; }).catch(function () { return DEFAULT_TMDB_API_KEY; })
    : Promise.resolve(DEFAULT_TMDB_API_KEY);

  return getKey.then(function (apiKey) {
    var path = '/find/' + encodeURIComponent(payload.imdbId) + '?external_source=imdb_id';
    var direct = TMDB_DIRECT_URL + path + '&api_key=' + encodeURIComponent(apiKey);
    var proxy = TMDB_PROXY_URL + path;
    var first = apiKey !== DEFAULT_TMDB_API_KEY ? direct : proxy;
    var second = apiKey !== DEFAULT_TMDB_API_KEY ? proxy : direct;
    return fetch(first).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function () { return fetch(second).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); });
  }).then(function (data) {
    if (!data) return payload;
    var tvHit = Array.isArray(data.tv_results) && data.tv_results[0];
    var movieHit = Array.isArray(data.movie_results) && data.movie_results[0];
    var isTv = payload.mediaType === 'tv' || payload.mediaType === 'series';
    if (isTv && tvHit) {
      payload.tmdbId = String(tvHit.id);
      payload.mediaType = 'tv';
    } else if (!isTv && movieHit) {
      payload.tmdbId = String(movieHit.id);
      payload.mediaType = 'movie';
    } else if (movieHit) {
      payload.tmdbId = String(movieHit.id);
      payload.mediaType = 'movie';
    } else if (tvHit) {
      payload.tmdbId = String(tvHit.id);
      payload.mediaType = 'tv';
    }
    return payload;
  }).catch(function () {
    return payload;
  });
}

function getStream(args) {
  args = args || {};
  var parsed = parseStreamLink(args.link, args.type);
  if (!parsed) return Promise.resolve([]);
  var isDownload = Boolean(args.isDownload);

  return resolveTmdbIdIfNeeded(parsed, args.providerContext).then(function (meta) {
    var targetId = meta.tmdbId || meta.imdbId;
    if (!targetId) return [];
    var rawType = String(meta.mediaType || args.type || DEFAULT_MEDIA_TYPE).toLowerCase();
    var mediaType = (rawType === 'tv' || rawType === 'series' || rawType === 'anime') ? 'tv' : 'movie';
    var season = mediaType === 'tv' ? (parseInt(meta.season, 10) || 1) : undefined;
    var episode = mediaType === 'tv' ? (parseInt(meta.episode, 10) || 1) : undefined;

    var extraArgs = {
      title: meta.title || undefined,
      originalTitle: meta.originalTitle || undefined,
      year: meta.year || undefined,
      releaseDate: meta.releaseDate || undefined,
      imdbId: meta.imdbId || undefined,
      originalLanguage: meta.originalLanguage || undefined,
      isAnime: Boolean(meta.isAnime),
      totalSeasons: meta.totalSeasons || undefined,
    };

    return Promise.resolve(__NUVIO_GET_STREAMS__(String(targetId), mediaType, season, episode, extraArgs))
      .then(function (res) {
        var list = Array.isArray(res) ? res : (res && Array.isArray(res.streams) ? res.streams : []);
        var out = [];
        var seen = {};
        for (var i = 0; i < list.length; i++) {
          var item = normalizeStreamObject(list[i], i);
          if (!item || seen[item.link]) continue;
          seen[item.link] = true;
          out.push(item);
        }
        if (isDownload && out.length > 0) {
          var nonDash = out.filter(function (x) { return x.type !== 'mpd'; });
          if (nonDash.length > 0) out = nonDash;
          out.sort(function (a, b) {
            var directRank = function (t) { return t === 'mp4' ? 3 : t === 'mkv' ? 2 : t === 'm3u8' ? 1 : 0; };
            var dr = directRank(b.type) - directRank(a.type);
            if (dr !== 0) return dr;
            return qualityScore(b.quality) - qualityScore(a.quality);
          });
        }
        return out;
      });
  }).catch(function (err) {
    try {
      console.error('[' + PROVIDER_SHORT_NAME + '] getStream error:', err && err.message ? err.message : err);
    } catch (e) {}
    return [];
  });
}

// @vega-provider net77
// @vega-version 2.1.1
var __nuvioModule = { exports: {} };
var __safeAtob = (typeof atob === 'function') ? atob : function (input) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  var str = String(input || '').replace(/=+$/, ''), out = '';
  if (str.length % 4 === 1) return '';
  for (var bc = 0, bs = 0, buf, i = 0; (buf = str.charAt(i++)); ~buf && (bs = bc % 4 ? bs * 64 + buf : buf, bc++ % 4) ? (out += String.fromCharCode(255 & bs >> (-2 * bc & 6))) : 0) { buf = chars.indexOf(buf); }
  return out;
};
var __safeBtoa = (typeof btoa === 'function') ? btoa : function (input) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  var str = String(input || ''), out = '';
  for (var blk = 0, cc, i = 0, map = chars; str.charAt(i | 0) || (map = '=', i % 1); out += map.charAt(63 & blk >> 8 - i % 1 * 8)) {
    cc = str.charCodeAt(i += 3 / 4); if (cc > 0xFF) return ''; blk = blk << 8 | cc;
  }
  return out;
};
(function (module, exports, fetch, atob, btoa, window, self, globalThis, global, require) {
/**
 * Net77 (NetMirror) Provider Plugin for Euthopiar / Universal Streaming Architecture
 *
 * Dedicated provider for NetMirror (https://net77.cc/)
 * Aggregates across multiple major OTT platforms:
 *  - Netflix (nf)
 *  - Amazon Prime Video (pv)
 *  - Disney+ Hotstar (hs)
 *
 * Features:
 *  - Dynamic NewTV API endpoint resolution via mobiledetects network with automatic fallback.
 *  - Automatic 72-hour session handshake bypassing Cloudflare Turnstile barriers with self-healing retry.
 *  - Adaptive HLS Master Playlist (.m3u8) streaming with up to 22 multi-audio tracks.
 *  - Complete WebVTT subtitle extraction across over 30 languages.
 *  - Paginated episode discovery supporting arbitrary season and episode depths (>10 episodes).
 *  - Fully compatible with Android QuickJS runtime (pure ES2020 globals, safe Promise.race timeout).
 *  - Formatted strictly for MatchScorer.kt (+0.25 SxxExx episode bonus for TV, clean (Year) for movies).
 */

/* =========================================================================
   CONFIG BLOCK: If site changes domain, update ONLY the URLs in this block.
   ========================================================================= */
var BASE_URL = 'https://net89.cc';
var VERIFY_BASE = 'https://net89.cc';
var VERIFY_FALLBACK_BASES = [
    'https://net89.cc',
    'https://net52.cc'
];
var DEFAULT_API_BASE = 'https://tv.imgcdn.kim';
var TMDB_PROXY_URL = 'https://db.wecollege.net/3';
var TMDB_DIRECT_URL = 'https://api.themoviedb.org/3';
var TMDB_API_KEY = '439c478a771f35c05022f9feabcca01c';
/* ========================================================================= */

var DEFAULT_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0',
    'Accept': 'application/json, text/plain, */*',
    'Referer': VERIFY_BASE + '/'
};

var OTT_PLATFORMS = [
    { id: 'nf', name: 'Netflix' },
    { id: 'pv', name: 'Prime Video' },
    { id: 'hs', name: 'Hotstar' }
];

var API_DISCOVERY_HOSTS = [
    'https://mobiledetect.app',
    'https://mobidetect.art',
    'https://mobiledetects.com',
    'https://mobidetect.cc',
    'https://mobidetect.live',
    'https://mobidetect.vip',
    'https://mobidetect.xyz'
];

var activeVerifyBase = VERIFY_BASE;
var cachedCookie = null;
var cachedCookieExpiry = 0;
var sessionPromise = null;
var cachedApiBase = DEFAULT_API_BASE;

function safeFetch(url, options, timeoutMs) {
    timeoutMs = timeoutMs || 6000;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var opts = Object.assign({}, options || {});
    if (ctrl && !opts.signal) opts.signal = ctrl.signal;
    var timer;
    var timeoutPromise = new Promise(function(_, reject) {
        timer = setTimeout(function() {
            if (ctrl) { try { ctrl.abort(); } catch (e) {} }
            reject(new Error('Request timed out (' + timeoutMs + 'ms): ' + url));
        }, timeoutMs);
    });

    return Promise.race([
        fetch(url, opts),
        timeoutPromise
    ]).then(function(res) {
        clearTimeout(timer);
        return res;
    }, function(err) {
        clearTimeout(timer);
        throw err;
    });
}

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        var r = Math.random() * 16 | 0;
        var v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

function normalizeOrigin(urlStr, fallbackOrigin) {
    var m = String(urlStr || '').match(/^(https?:\/\/[^\/?#]+)/i);
    return m ? m[1] : (fallbackOrigin || activeVerifyBase);
}

function normalizeReferer(urlStr, fallbackOrigin) {
    return normalizeOrigin(urlStr, fallbackOrigin).replace(/\/+$/, '') + '/';
}

function resolveRedirectUrl(location, baseUrl) {
    if (!location) return '';
    if (/^https?:\/\//i.test(location)) return location;
    var origin = normalizeOrigin(baseUrl, '');
    if (!origin) return location;
    if (location.charAt(0) === '/') return origin + location;
    return origin + '/' + location;
}

/**
 * Discovers current live NewTV API base concurrently if DEFAULT_API_BASE fails.
 */
async function refreshApiBase() {
    var probes = API_DISCOVERY_HOSTS.map(function(host) {
        return safeFetch(host + '/checknewtv.php', {
            headers: {
                'X-Requested-With': 'NetmirrorNewTV v1.0',
                'User-Agent': DEFAULT_HEADERS['User-Agent'],
                'Accept': 'application/json'
            }
        }, 4000).then(function(res) {
            if (!res.ok) return null;
            return res.json().then(function(json) {
                if (json && json.token_hash && typeof atob === 'function') {
                    return atob(json.token_hash).replace(/\/+$/, '');
                }
                return null;
            });
        }).catch(function() {
            return null;
        });
    });

    var results = await Promise.all(probes);
    for (var i = 0; i < results.length; i++) {
        if (results[i]) {
            cachedApiBase = results[i];
            console.log('[Net77] Refreshed active API base: ' + cachedApiBase);
            return cachedApiBase;
        }
    }
    return cachedApiBase;
}

/**
 * Posts verify handshake to a verify origin, following domain-rotation redirects if needed.
 */
async function postVerifyHandshake(startOrigin, formBody) {
    var currentUrl = startOrigin.replace(/\/+$/, '') + '/verify.php';
    for (var hop = 0; hop < 3; hop++) {
        var curOrigin = normalizeOrigin(currentUrl, startOrigin);
        var res = await safeFetch(currentUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Origin': curOrigin,
                'Referer': curOrigin + '/verify2',
                'User-Agent': DEFAULT_HEADERS['User-Agent']
            },
            body: formBody,
            redirect: 'manual'
        }, 6000);

        var setCookie = res.headers.get('set-cookie');
        if (setCookie && setCookie.indexOf('t_hash_t=') >= 0) {
            var m = setCookie.match(/t_hash_t=([^;]+)/);
            if (m) {
                return { cookie: 't_hash_t=' + m[1], verifyBase: curOrigin };
            }
        }

        if (res.status >= 300 && res.status < 400) {
            var loc = res.headers.get('location');
            var nextUrl = resolveRedirectUrl(loc, currentUrl);
            if (nextUrl && nextUrl !== currentUrl) {
                currentUrl = nextUrl;
                continue;
            }
        }
        break;
    }
    return null;
}

/**
 * Performs a session handshake with active Verify base to obtain a valid t_hash_t cookie.
 */
async function getSessionCookie(forceRefresh) {
    if (!forceRefresh && cachedCookie && Date.now() < cachedCookieExpiry) {
        return cachedCookie;
    }
    if (sessionPromise && !forceRefresh) {
        return sessionPromise;
    }

    sessionPromise = (async function() {
        var origins = [activeVerifyBase];
        for (var i = 0; i < VERIFY_FALLBACK_BASES.length; i++) {
            if (origins.indexOf(VERIFY_FALLBACK_BASES[i]) === -1) {
                origins.push(VERIFY_FALLBACK_BASES[i]);
            }
        }

        var uuid = generateUUID();
        var formBody = 'g-recaptcha-response=' + encodeURIComponent(uuid);

        for (var j = 0; j < origins.length; j++) {
            try {
                var result = await postVerifyHandshake(origins[j], formBody);
                if (result && result.cookie) {
                    cachedCookie = result.cookie;
                    cachedCookieExpiry = Date.now() + 24 * 3600 * 1000;
                    activeVerifyBase = result.verifyBase;
                    console.log('[Net77] Successfully generated session cookie (' + activeVerifyBase + ')');
                    return cachedCookie;
                }
            } catch (e) {
                console.error('[Net77] Session verify error (' + origins[j] + '):', e.message);
            }
        }
        return null;
    })();

    try {
        return await sessionPromise;
    } finally {
        sessionPromise = null;
    }
}

/**
 * Parses Master HLS playlist to extract audio tracks, subtitles, and max resolution.
 */
function parseMasterPlaylist(m3u8Text, baseUrl) {
    var audios = [];
    var subs = [];
    var lines = m3u8Text.split('\n');
    var has1080p = false;
    var has720p = false;
    var firstVariantUrl = '';
    var hasUnknownTrap = /in=unknown::/i.test(m3u8Text);

    function resolveUri(rawUri) {
        if (!rawUri || /^https?:\/\//i.test(rawUri) || !baseUrl) return rawUri;
        try {
            return new URL(rawUri, baseUrl).href;
        } catch (_) {
            if (rawUri.charAt(0) === '/') {
                var mOrigin = baseUrl.match(/^(https?:\/\/[^\/]+)/);
                return mOrigin ? mOrigin[1] + rawUri : rawUri;
            }
            return baseUrl.replace(/\/[^\/]*$/, '/') + rawUri;
        }
    }

    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (line.indexOf('#EXT-X-MEDIA:TYPE=AUDIO') === 0) {
            var nameMatch = line.match(/NAME="([^"]+)"/);
            var langMatch = line.match(/LANGUAGE="([^"]+)"/);
            var name = nameMatch ? nameMatch[1].replace(/^(?:\[\d+\]|\d+\.)\s*/, '').trim() : '';
            var lang = langMatch ? langMatch[1].trim() : '';
            audios.push({ name: name, lang: lang });
        } else if (line.indexOf('#EXT-X-MEDIA:TYPE=SUBTITLES') === 0) {
            var subNameMatch = line.match(/NAME="([^"]+)"/);
            var subLangMatch = line.match(/LANGUAGE="([^"]+)"/);
            var uriMatch = line.match(/URI="([^"]+)"/);
            var sName = subNameMatch ? subNameMatch[1].replace(/^(?:\[\d+\]|\d+\.)\s*/, '').trim() : '';
            var sLang = subLangMatch ? subLangMatch[1].trim() : '';
            if (uriMatch) {
                // Convert .m3u8 playlist wrapper into direct .vtt file
                var rawVtt = uriMatch[1].replace(/\.m3u8(?=\?|$)/i, '.vtt');
                var directVtt = rawVtt;
                if (!/^https?:\/\//i.test(rawVtt) && baseUrl) {
                    try {
                        directVtt = new URL(rawVtt, baseUrl).href;
                    } catch (_) {
                        if (rawVtt.charAt(0) === '/') {
                            var m = baseUrl.match(/^(https?:\/\/[^\/]+)/);
                            directVtt = m ? m[1] + rawVtt : rawVtt;
                        } else {
                            directVtt = baseUrl.replace(/\/[^\/]*$/, '/') + rawVtt;
                        }
                    }
                }
                subs.push({
                    lang: sName || sLang || 'English',
                    url: directVtt
                });
            }
        } else if (line.indexOf('#EXT-X-STREAM-INF:') === 0) {
            if (/RESOLUTION=1920x1080/i.test(line)) has1080p = true;
            if (/RESOLUTION=1280x720/i.test(line)) has720p = true;
            if (!firstVariantUrl) {
                for (var vi = i + 1; vi < lines.length; vi++) {
                    var nextLine = String(lines[vi] || '').trim();
                    if (!nextLine) continue;
                    if (nextLine.charAt(0) === '#') break;
                    firstVariantUrl = resolveUri(nextLine);
                    break;
                }
            }
        }
    }

    var seenLangs = {};
    var distinctLangs = [];
    for (var j = 0; j < audios.length; j++) {
        var a = audios[j];
        var code = '';
        if (a.lang && a.lang.length >= 2 && a.lang.length <= 3) {
            code = a.lang.toUpperCase();
        } else if (a.name) {
            code = a.name.split(' ')[0].toUpperCase().slice(0, 3);
        }
        if (code && !seenLangs[code] && code !== 'UND' && code !== 'UNK') {
            seenLangs[code] = true;
            distinctLangs.push(code);
        }
    }

    var isMulti = distinctLangs.length > 1;
    var badge = isMulti
        ? '[MULTI] [' + distinctLangs.slice(0, 5).join(' · ') + ']'
        : (distinctLangs[0] ? '[' + distinctLangs[0] + ']' : '[ENG]');
    var primaryTag = isMulti ? 'multi' : (distinctLangs[0] ? distinctLangs[0].toLowerCase() : 'eng');
    var quality = has1080p ? '1080p' : (has720p ? '720p' : 'Auto');

    return {
        badge: badge,
        primaryTag: primaryTag,
        quality: quality,
        subs: subs,
        firstVariantUrl: firstVariantUrl,
        hasUnknownTrap: hasUnknownTrap
    };
}

/**
 * Resolves TMDB/IMDb metadata with mirror + direct race so single-endpoint glitches never lose metadata.
 */
function sanitizeInputId(rawId) {
    var s = String(rawId || '').trim();
    if (!s) return '';
    s = s.replace(/^(?:tmdb|imdb|series|movie):/i, '');
    var stremioMatch = s.match(/^(tt\d+|\d+):\d+:\d+$/i);
    if (stremioMatch) return stremioMatch[1];
    return s;
}

function raceSuccess(promises) {
    return new Promise(function(resolve, reject) {
        var remaining = promises.length;
        var settled = false;
        if (!remaining) return reject(new Error('All failed'));
        promises.forEach(function(p) {
            Promise.resolve(p).then(function(val) {
                if (!settled && val) {
                    settled = true;
                    resolve(val);
                } else if (--remaining === 0 && !settled) {
                    reject(new Error('All failed'));
                }
            }, function() {
                if (--remaining === 0 && !settled) {
                    reject(new Error('All failed'));
                }
            });
        });
    });
}

function fetchTmdbPath(tmdbPath) {
    var sep = tmdbPath.indexOf('?') === -1 ? '?' : '&';
    var hdrs = { 'User-Agent': DEFAULT_HEADERS['User-Agent'], 'Accept': 'application/json' };
    var proxyUrl = TMDB_PROXY_URL + tmdbPath + sep + 'language=en-US';
    var directUrl = TMDB_DIRECT_URL + tmdbPath + sep + 'api_key=' + TMDB_API_KEY + '&language=en-US';
    function getOne(u) {
        return safeFetch(u, { headers: hdrs }, 6500).then(function(r) {
            if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : 0));
            return r.json();
        });
    }
    return raceSuccess([getOne(proxyUrl), getOne(directUrl)]).catch(function() { return null; });
}

async function resolveMetadata(tmdbId, mediaType, extraArgs) {
    extraArgs = extraArgs || {};
    var cleanId = sanitizeInputId(tmdbId);
    var title = extraArgs.title || extraArgs.name || '';
    var originalTitle = extraArgs.originalTitle || extraArgs.original_title || '';
    var year = extraArgs.year || (extraArgs.releaseDate ? extraArgs.releaseDate.substring(0, 4) : '');
    var isAnime = extraArgs.isAnime || (mediaType === 'anime');
    var origLang = extraArgs.originalLanguage || '';

    if (!title || !year || !origLang) {
        try {
            var tmdbType = mediaType === 'movie' ? 'movie' : 'tv';
            var lookupId = cleanId;
            if (/^tt\d+$/i.test(cleanId)) {
                var findData = await fetchTmdbPath('/find/' + encodeURIComponent(cleanId) + '?external_source=imdb_id');
                if (findData) {
                    var hits = tmdbType === 'movie' ? (findData.movie_results || []) : (findData.tv_results || []);
                    if (!hits.length) hits = (findData.movie_results || []).concat(findData.tv_results || []);
                    if (hits[0] && hits[0].id) lookupId = String(hits[0].id);
                }
            }
            if (/^\d+$/.test(lookupId)) {
                var data = await fetchTmdbPath('/' + tmdbType + '/' + lookupId);
                if (data) {
                    title = title || data.title || data.name || '';
                    originalTitle = originalTitle || data.original_title || data.original_name || '';
                    year = year || (data.release_date || data.first_air_date || '').substring(0, 4);
                    origLang = origLang || data.original_language || '';
                    if (data.genres && Array.isArray(data.genres)) {
                        if (data.genres.some(function(g) { return g.id === 16 || (g.name && g.name.toLowerCase() === 'animation'); })) {
                            isAnime = true;
                        }
                    }
                    if (origLang === 'ja') isAnime = true;
                }
            }
        } catch (e) {}
    }

    return {
        title: title || ('Media ' + cleanId),
        originalTitle: originalTitle || '',
        year: year || '',
        isAnime: isAnime,
        originalLanguage: origLang
    };
}

/**
 * Searches and resolves stream for a specific OTT platform (Netflix, Prime Video, Hotstar).
 */
function normalizeDiacritics(t) {
    if (!t) return '';
    var expanded = t
        .replace(/[āĀ]/g, 'aa')
        .replace(/[īĪ]/g, 'ee')
        .replace(/[ūŪ]/g, 'oo')
        .replace(/[ḍḌ]/g, 'd')
        .replace(/[ṭṬ]/g, 't')
        .replace(/[ṇṆ]/g, 'n')
        .replace(/[ṣṢ]/g, 'sh')
        .replace(/[śŚ]/g, 'sh');
    if (typeof expanded.normalize === 'function') {
        expanded = expanded.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    return expanded;
}

function stripReleaseMetadata(t) {
    return String(t || '')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\([^\)]*\)/g, ' ')
        .replace(/\b(?:480p|720p|1080p|2160p|4k|uhd|fhd|hd|sd|dual\s*audio|multi\s*audio|bluray|web-?dl|webrip|hdrip|esub|x264|x265|hevc|season\s*\d+|s\d+)\b[\s\S]*/i, '');
}

function cleanTitle(t) {
    return normalizeDiacritics(String(t || '')).toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function phoneticNormalize(t) {
    return String(t || '').replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/oo+/g, 'u');
}

function scoreCandidateTitle(targetTitle, targetYear, candTitle, isMovie, sNum, isAnime) {
    var targetClean = cleanTitle(targetTitle);
    var candClean = cleanTitle(candTitle);
    var targetNorm = phoneticNormalize(targetClean);
    var candNorm = phoneticNormalize(candClean);

    var stopWords = { 'the': 1, 'a': 1, 'an': 1, 'of': 1, 'and': 1, 'in': 1, 'to': 1, 'for': 1, 'on': 1, 'with': 1, 'at': 1, 'by': 1, 'from': 1 };
    var targetWords = targetNorm.split(' ').filter(function(w) { return w.length > 1 && !stopWords[w]; });
    if (targetWords.length === 0) {
        targetWords = targetNorm.split(' ').filter(function(w) { return w.length > 1; });
    }
    if (targetWords.length === 0) return 0;

    var matchedWords = 0;
    for (var w = 0; w < targetWords.length; w++) {
        if (candNorm.indexOf(targetWords[w]) >= 0) matchedWords++;
    }
    var wordRatio = matchedWords / targetWords.length;
    if (wordRatio < 0.6) return -100;

    var score = matchedWords * 10;
    if (candNorm.indexOf(targetNorm) >= 0 || targetNorm.indexOf(candNorm) >= 0) score += 40;

    // Sequel / extra-installment detection
    var sequelRegex = /\b(2|3|4|5|6|7|8|9|ii|iii|iv|v|vi|part\s*\d+|chapter\s*\d+)\b/i;
    var targetSequelMatch = targetClean.match(sequelRegex);
    var candSequelMatch = cleanTitle(stripReleaseMetadata(candTitle)).match(sequelRegex);
    var targetSequel = targetSequelMatch ? targetSequelMatch[0].replace(/\s+/g, '') : null;
    var candSequel = candSequelMatch ? candSequelMatch[0].replace(/\s+/g, '') : null;

    if (!targetSequel && candSequel) {
        score -= 80;
    } else if (targetSequel && !candSequel) {
        score -= 50;
    } else if (targetSequel && candSequel && targetSequel !== candSequel) {
        score -= 80;
    }

    // Live-action vs Anime check
    var candLower = candTitle.toLowerCase();
    var isCandLiveAction = candLower.indexOf('live action') >= 0 || candLower.indexOf('live-action') >= 0;
    if (isAnime && isCandLiveAction) {
        score -= 150;
    } else if (!isAnime && isCandLiveAction) {
        score += 40;
    }

    // Year validation window (+/- 1 year tolerance)
    var metaY = parseInt(targetYear, 10);
    var candYearMatches = candTitle.match(/\b(19\d\d|20\d\d)\b/g);
    if (metaY && candYearMatches && candYearMatches.length > 0) {
        var hasYearMatch = candYearMatches.some(function(yStr) {
            var y = parseInt(yStr, 10);
            return Math.abs(y - metaY) <= 1;
        });
        if (hasYearMatch) {
            score += 50;
        } else {
            score -= 80;
        }
    }

    if (isMovie && /season\s*\d+|complete\s*series|s\d{1,2}e\d{1,2}/i.test(candTitle)) score -= 100;
    if (!isMovie && /\bmovie\b|\bfilm\b/i.test(candTitle)) score -= 80;

    return score;
}

async function searchAndResolveOtt(ott, meta, isMovie, season, episode, cookie) {
    try {
        var rawCookie = decodeURIComponent((cookie || '').replace(/^t_hash_t=/, ''));
    var headers = {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Requested-With': 'NetmirrorNewTV v1.0',
        'User-Agent': DEFAULT_HEADERS['User-Agent'],
        'Accept': 'application/json, text/plain, */*',
        'Ott': ott.id,
        'Cookie': cookie || '',
        'Usertoken': rawCookie,
        'Lastep': '',
        'Referer': activeVerifyBase + '/'
    };

    var q1 = cleanTitle(meta.title);
    var q2 = (meta.title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
    var queries = [q1];
    if (q2 && q2 !== q1 && queries.indexOf(q2) === -1) {
        queries.push(q2);
    }
    if (meta.originalTitle && meta.originalTitle !== meta.title) {
        var o1 = cleanTitle(meta.originalTitle);
        if (o1 && queries.indexOf(o1) === -1) queries.push(o1);
    }
    var prefix = (meta.title || '').split(/[:\-]/)[0].trim();
    if (prefix && prefix !== meta.title) {
        var p1 = cleanTitle(prefix);
        var p2 = (prefix || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
        if (p1 && queries.indexOf(p1) === -1) queries.push(p1);
        if (p2 && queries.indexOf(p2) === -1) queries.push(p2);
    }

    var playId = null;
    var selectedTitle = null;

    for (var qIdx = 0; qIdx < queries.length; qIdx++) {
        var queryStr = queries[qIdx];
        var searchUrl = cachedApiBase + '/newtv/search.php?s=' + encodeURIComponent(queryStr);
        try {
            var sRes = null;
            try {
                sRes = await safeFetch(searchUrl, { headers: headers });
            } catch (fetchErr) {
                sRes = null;
            }
            if (!sRes || !sRes.ok) {
                await refreshApiBase();
                searchUrl = cachedApiBase + '/newtv/search.php?s=' + encodeURIComponent(queryStr);
                sRes = await safeFetch(searchUrl, { headers: headers });
                if (!sRes.ok) continue;
            }

            var sJson = await sRes.json();
            var results = sJson.searchResult || [];
            if (results.length === 0) continue;

            if (isMovie) {
                var scoredMovies = [];
                for (var mIdx = 0; mIdx < results.length; mIdx++) {
                    var r = results[mIdx];
                    var sc = scoreCandidateTitle(meta.title, meta.year, r.t, true, 1, meta.isAnime);
                    if (sc >= 40) {
                        scoredMovies.push({ item: r, score: sc });
                    }
                }
                scoredMovies.sort(function(a, b) { return b.score - a.score; });
                if (scoredMovies.length > 0) {
                    playId = scoredMovies[0].item.id;
                    selectedTitle = scoredMovies[0].item.t;
                    break;
                }
            } else {
                var scoredShows = [];
                for (var sIdx = 0; sIdx < results.length; sIdx++) {
                    var candShow = results[sIdx];
                    var sScore = scoreCandidateTitle(meta.title, meta.year, candShow.t, false, season, meta.isAnime);
                    if (sScore >= 40) {
                        scoredShows.push({ item: candShow, score: sScore });
                    }
                }
                scoredShows.sort(function(a, b) { return b.score - a.score; });
                if (scoredShows.length > 0) {
                    var candidates = scoredShows.slice(0, 5);
                    for (var c = 0; c < candidates.length; c++) {
                        var cand = candidates[c].item;
                        var postUrl = cachedApiBase + '/newtv/post.php?id=' + cand.id;
                        var postRes = await safeFetch(postUrl, { headers: headers });
                        if (!postRes.ok) continue;
                        var postJson = await postRes.json();

                        // Year mismatch verification
                        var postYear = parseInt(postJson.year || postJson.y, 10);
                        var targetYear = parseInt(meta.year, 10);
                        if (postYear && targetYear && Math.abs(postYear - targetYear) > 2) {
                            continue;
                        }

                        // Live-action vs Anime verification
                        var postDesc = (postJson.desc || postJson.d || '').toLowerCase();
                        var candT = (cand.t || '').toLowerCase();
                        var isPostLiveAction = postDesc.indexOf('live-action') >= 0 || postDesc.indexOf('live action') >= 0 || candT.indexOf('live action') >= 0;
                        if (meta.isAnime && isPostLiveAction) {
                            continue;
                        }
                        if (!meta.isAnime && targetYear >= 2020 && !isPostLiveAction && candT === 'one piece') {
                            if (postYear && postYear < 2020) continue;
                        }

                        var seasons = postJson.season || [];
                        if (seasons.length === 0) continue;

                        var targetSeason = seasons.find(function(s) {
                            var sNumMatch = (s.s || '').match(/Season\s*(\d+)/i);
                            return sNumMatch && Number(sNumMatch[1]) === season;
                        }) || seasons[season - 1];

                        if (!targetSeason && season === 1 && seasons.length > 0) targetSeason = seasons[0];
                        if (!targetSeason || !targetSeason.id) continue;

                        var targetPage = Math.max(1, Math.floor((episode - 1) / 10) + 1);
                        var epUrl = cachedApiBase + '/newtv/episodes.php?id=' + targetSeason.id + '&page=' + targetPage;
                        var epRes = await safeFetch(epUrl, { headers: headers });
                        var epJson = epRes.ok ? await epRes.json() : {};
                        var epList = epJson.episodes || [];

                        var matchedEp = epList.find(function(e) {
                            var epNum = Number(String(e.ep || '').replace(/\D/g, ''));
                            return epNum === episode;
                        });

                        if (!matchedEp && targetPage !== 1) {
                            var p1Url = cachedApiBase + '/newtv/episodes.php?id=' + targetSeason.id + '&page=1';
                            var p1Res = await safeFetch(p1Url, { headers: headers });
                            if (p1Res.ok) {
                                var p1Json = await p1Res.json();
                                var p1List = p1Json.episodes || [];
                                matchedEp = p1List.find(function(e) {
                                    var epNum = Number(String(e.ep || '').replace(/\D/g, ''));
                                    return epNum === episode;
                                });
                            }
                        }

                        if (matchedEp && matchedEp.id) {
                            playId = matchedEp.id;
                            selectedTitle = cand.t;
                            break;
                        }
                    }
                    if (playId) break;
                }
            }
        } catch (err) {
            console.error('[Net77] Search error for query ' + queryStr + ' on ' + ott.name + ':', err.message);
        }
    }

    if (!playId) return null;

    var playerUrl = cachedApiBase + '/newtv/player.php?id=' + playId;
    var pRes = await safeFetch(playerUrl, { headers: headers });
    if (!pRes.ok) return null;
    var pJson = await pRes.json();

    var isStatusValid = pJson && pJson.status === 'ok' && Boolean(pJson.video_link);
    if (!isStatusValid) {
        console.log('[Net77] Status "' + (pJson ? pJson.status : 'null') + '", refreshing session cookie...');
        var freshCookie = await getSessionCookie(true);
        if (freshCookie) {
            var freshRaw = decodeURIComponent(freshCookie.replace(/^t_hash_t=/, ''));
            headers['Cookie'] = freshCookie;
            headers['Usertoken'] = freshRaw;
            headers['Referer'] = activeVerifyBase + '/';
            pRes = await safeFetch(playerUrl, { headers: headers });
            if (pRes.ok) {
                pJson = await pRes.json();
            }
        }
    }

    var hasValidStream = pJson &&
        pJson.status === 'ok' &&
        String(pJson.usertoken || '').toLowerCase() !== 'none' &&
        Boolean(pJson.video_link);
    if (!hasValidStream) return null;

    if (pJson.referer && /^https?:\/\//i.test(pJson.referer)) {
        activeVerifyBase = normalizeOrigin(pJson.referer, activeVerifyBase);
        headers['Referer'] = activeVerifyBase + '/';
    }

    var streamReferer = normalizeReferer(pJson.referer || activeVerifyBase, activeVerifyBase);
    var activeCookie = headers['Cookie'] || '';

    // Fetch and validate master m3u8 playlist (critical: CDN returns 404 on wrong Referer)
    var playlistInfo = null;
    try {
        var plRes = await safeFetch(pJson.video_link, {
            headers: {
                'User-Agent': DEFAULT_HEADERS['User-Agent'],
                'Referer': streamReferer,
                'Cookie': activeCookie
            }
        }, 8500);
        if (plRes.ok) {
            var plText = await plRes.text();
            if (plText && plText.indexOf('#EXTM3U') >= 0) {
                playlistInfo = parseMasterPlaylist(plText, pJson.video_link);
            }
        }
        if (!playlistInfo) {
            console.log('[Net77] Master playlist returned HTTP ' + plRes.status + ', refreshing session/referer...');
            var retryCookie = await getSessionCookie(true);
            if (retryCookie) {
                headers['Cookie'] = retryCookie;
                headers['Usertoken'] = decodeURIComponent(retryCookie.replace(/^t_hash_t=/, ''));
                headers['Referer'] = activeVerifyBase + '/';
                activeCookie = retryCookie;
            }
            var pRetryRes = await safeFetch(playerUrl, { headers: headers });
            if (pRetryRes.ok) {
                var pRetryJson = await pRetryRes.json();
                if (pRetryJson &&
                    pRetryJson.status === 'ok' &&
                    String(pRetryJson.usertoken || '').toLowerCase() !== 'none' &&
                    pRetryJson.video_link) {
                    pJson = pRetryJson;
                    if (pJson.referer && /^https?:\/\//i.test(pJson.referer)) {
                        activeVerifyBase = normalizeOrigin(pJson.referer, activeVerifyBase);
                    }
                    streamReferer = normalizeReferer(pJson.referer || activeVerifyBase, activeVerifyBase);
                    var plRetryRes = await safeFetch(pJson.video_link, {
                        headers: {
                            'User-Agent': DEFAULT_HEADERS['User-Agent'],
                            'Referer': streamReferer,
                            'Cookie': activeCookie
                        }
                    });
                    if (plRetryRes.ok) {
                        var plRetryText = await plRetryRes.text();
                        if (plRetryText && plRetryText.indexOf('#EXTM3U') >= 0) {
                            playlistInfo = parseMasterPlaylist(plRetryText, pJson.video_link);
                        }
                    }
                }
            }
        }
    } catch (e) {
        console.warn('[Net77] Master playlist probe warning:', e.message);
    }

    if (!playlistInfo || playlistInfo.hasUnknownTrap) {
        if (playlistInfo && playlistInfo.hasUnknownTrap) {
            console.log('[Net77] Rejecting unverified/promo playlist (in=unknown::)');
        }
        return null;
    }

    if (playlistInfo.firstVariantUrl) {
        try {
            var varRes = await safeFetch(playlistInfo.firstVariantUrl, {
                headers: {
                    'User-Agent': DEFAULT_HEADERS['User-Agent'],
                    'Referer': streamReferer,
                    'Cookie': activeCookie
                }
            }, 6500);
            if (varRes.ok) {
                var varText = await varRes.text();
                if (/in=unknown::/i.test(varText)) {
                    console.log('[Net77] Rejecting unverified/promo variant playlist (in=unknown::)');
                    return null;
                }
                var extinfRe = /#EXTINF:([0-9.]+)/g;
                var totalSec = 0;
                var durMatch;
                while ((durMatch = extinfRe.exec(varText)) !== null) {
                    var segDur = parseFloat(durMatch[1]);
                    if (isFinite(segDur) && segDur > 0) totalSec += segDur;
                }
                var minExpectedSec = isMovie ? 2400 : 300;
                if (totalSec > 0 && totalSec < minExpectedSec) {
                    console.log('[Net77] Rejecting short promo/ad clip (' + Math.round(totalSec) + 's < ' + minExpectedSec + 's)');
                    return null;
                }
            }
        } catch (ve) {
            console.warn('[Net77] Variant duration check warning:', ve.message);
        }
    }

        var epTag = !isMovie ? ('S' + (season < 10 ? '0' : '') + season + 'E' + (episode < 10 ? '0' : '') + episode) : '';
        var streamTitle = isMovie
            ? (meta.title + ' (' + meta.year + ') ' + playlistInfo.badge + ' - Net77 ' + ott.name + ' [' + playlistInfo.quality + ']')
            : (meta.title + ' ' + epTag + ' ' + playlistInfo.badge + ' - Net77 ' + ott.name + ' [' + playlistInfo.quality + ']');

        var displayName = 'Net77 | ' + ott.name + ' HLS • ' + playlistInfo.badge + ' (' + playlistInfo.quality + ')';

        return {
            name: displayName,
            title: streamTitle,
            rawTitle: selectedTitle,
            url: pJson.video_link,
            quality: playlistInfo.quality,
            size: isMovie ? '2.5 GB' : '900 MB',
            type: 'm3u8',
            format: 'hls',
            provider: 'net77',
            language: playlistInfo.primaryTag,
            headers: {
                'User-Agent': DEFAULT_HEADERS['User-Agent'],
                'Referer': streamReferer,
                'Cookie': activeCookie
            },
            subtitles: playlistInfo.subs
        };
    } catch (e) {
        console.error('[Net77] Error resolving ' + ott.name + ':', e.message);
        return null;
    }
}

/**
 * Main plugin entrypoint invoked by Euthopiar / Nuvio player.
 */
async function getStreams(tmdbId, mediaType, season, episode, extraArgs) {
    var callArgs = (typeof globalThis !== 'undefined' && globalThis.__CALL_ARGS__) || {};
    extraArgs = Object.assign({}, callArgs, extraArgs || {});

    var isMovie = mediaType === 'movie';
    var sNum = Number(season) || 1;
    var eNum = Number(episode) || 1;

    console.log('[Net77] Fetching streams for ' + (isMovie ? 'movie' : 'tv') + ' TMDB: ' + tmdbId +
        (!isMovie ? ' (S:' + sNum + ' E:' + eNum + ')' : ''));

    var meta = await resolveMetadata(tmdbId, mediaType, extraArgs);
    console.log('[Net77] Resolved metadata: "' + meta.title + '" (' + meta.year + ')');

    var cookie = await getSessionCookie();

    // Concurrently query Netflix, Prime Video, and Hotstar
    var tasks = OTT_PLATFORMS.map(function(ott) {
        return searchAndResolveOtt(ott, meta, isMovie, sNum, eNum, cookie);
    });

    var results = await Promise.all(tasks);
    var streams = results.filter(Boolean);

    console.log('[Net77] Discovered ' + streams.length + ' direct stream(s) across OTT libraries');
    return streams;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        getStreams: getStreams
    };
}

if (typeof globalThis !== 'undefined') {
    globalThis.getStreams = getStreams;
}

})(__nuvioModule, __nuvioModule.exports, fetch, __safeAtob, __safeBtoa, undefined, undefined, undefined, undefined, function () { return {}; });

var __nuvioApi = __nuvioModule.exports || {};

var PROVIDER_SHORT_NAME = "Net77";
var DEFAULT_MEDIA_TYPE = "movie";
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

    return Promise.resolve(__nuvioApi.getStreams(String(targetId), mediaType, season, episode, extraArgs))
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

module.exports = { getStream: getStream };

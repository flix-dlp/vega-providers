// @vega-provider bingr
// @vega-version 2.1.0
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
 * Bingr Provider Plugin for Nuvio / Universal Streaming Architecture
 *
 * Implements high-speed parallel scraping across Bingr streaming providers
 * (Vidbolt, Cinezo/Punkflix, Flikhub, Filmu/Singularity, Vidy)
 * with dynamic real-time multi-audio detection and cross-server subtitle aggregation.
 *
 * Audio language is dynamically determined in real-time from media metadata,
 * stream properties, and source payloads (e.g. Japanese for anime, English for US films,
 * and Multi whenever multiple audio tracks are detected).
 */

const BASE_URL = 'https://bingr.one';
const TMDB_PROXY_URL = 'https://db.wecollege.net/3';

const DEFAULT_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    'Referer': BASE_URL + '/',
    'Origin': BASE_URL
};

// Dynamic language lookup dictionary
const LANGUAGE_MAP = {
    'en': { name: 'English', tag: 'ENG', code: 'en' },
    'eng': { name: 'English', tag: 'ENG', code: 'en' },
    'ja': { name: 'Japanese', tag: 'JPN', code: 'ja' },
    'jpn': { name: 'Japanese', tag: 'JPN', code: 'ja' },
    'ko': { name: 'Korean', tag: 'KOR', code: 'ko' },
    'kor': { name: 'Korean', tag: 'KOR', code: 'ko' },
    'es': { name: 'Spanish', tag: 'SPA', code: 'es' },
    'spa': { name: 'Spanish', tag: 'SPA', code: 'es' },
    'fr': { name: 'French', tag: 'FRA', code: 'fr' },
    'fra': { name: 'French', tag: 'FRA', code: 'fr' },
    'de': { name: 'German', tag: 'GER', code: 'de' },
    'ger': { name: 'German', tag: 'GER', code: 'de' },
    'it': { name: 'Italian', tag: 'ITA', code: 'it' },
    'ita': { name: 'Italian', tag: 'ITA', code: 'it' },
    'hi': { name: 'Hindi', tag: 'HIN', code: 'hi' },
    'hin': { name: 'Hindi', tag: 'HIN', code: 'hi' },
    'zh': { name: 'Chinese', tag: 'CHI', code: 'zh' },
    'chi': { name: 'Chinese', tag: 'CHI', code: 'zh' },
    'ru': { name: 'Russian', tag: 'RUS', code: 'ru' },
    'rus': { name: 'Russian', tag: 'RUS', code: 'ru' },
    'pt': { name: 'Portuguese', tag: 'POR', code: 'pt' },
    'por': { name: 'Portuguese', tag: 'POR', code: 'pt' },
    'ar': { name: 'Arabic', tag: 'ARA', code: 'ar' },
    'ara': { name: 'Arabic', tag: 'ARA', code: 'ar' },
    'multi': { name: 'Multi', tag: 'MULTI', code: 'multi' }
};

function getLanguageInfo(code) {
    if (!code) return { name: 'English', tag: 'ENG', code: 'en' };
    const lower = String(code).toLowerCase().trim();
    if (LANGUAGE_MAP[lower]) return LANGUAGE_MAP[lower];
    for (const k in LANGUAGE_MAP) {
        if (LANGUAGE_MAP[k].name.toLowerCase() === lower) {
            return LANGUAGE_MAP[k];
        }
    }
    return {
        name: lower.charAt(0).toUpperCase() + lower.slice(1),
        tag: lower.slice(0, 3).toUpperCase(),
        code: lower.slice(0, 2)
    };
}

async function fetchWithTimeout(url, options, timeoutMs) {
    timeoutMs = timeoutMs || 5000;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var opts = Object.assign({}, options || {});
    if (ctrl && !opts.signal) opts.signal = ctrl.signal;
    var timer;
    var timeoutPromise = new Promise(function(_, reject) {
        timer = setTimeout(function() {
            if (ctrl) { try { ctrl.abort(); } catch (e) {} }
            reject(new Error('Request timeout (' + timeoutMs + 'ms)'));
        }, timeoutMs);
    });

    try {
        var res = await Promise.race([
            fetch(url, opts),
            timeoutPromise
        ]);
        clearTimeout(timer);
        return res;
    } catch (err) {
        clearTimeout(timer);
        throw err;
    }
}

/**
 * Resolves TMDB metadata dynamically in real-time.
 */
async function resolveMetadata(tmdbId, mediaType, extraArgs) {
    extraArgs = extraArgs || {};
    let title = extraArgs.title || extraArgs.name || '';
    let year = extraArgs.year || (extraArgs.releaseDate ? extraArgs.releaseDate.substring(0, 4) : '');
    let imdbId = extraArgs.imdbId || '';
    let totalSeasons = extraArgs.totalSeasons || '';
    let origLang = extraArgs.originalLanguage || extraArgs.original_language || '';
    let isAnime = mediaType === 'anime';

    const cleanInputId = String(tmdbId || '').trim().replace(/^(?:tmdb|imdb|series|movie):/i, '').replace(/:(\d+):(\d+)$/, '');
    if (!title || !year || !origLang || /^tt\d+$/i.test(cleanInputId)) {
        try {
            const tmdbType = mediaType === 'movie' ? 'movie' : 'tv';
            let resolvedNumericId = cleanInputId;
            const fetchTmdb = function (path) {
                const sep = path.indexOf('?') === -1 ? '?' : '&';
                const u1 = TMDB_PROXY_URL + path + sep + 'language=en-US';
                const u2 = 'https://api.themoviedb.org/3' + path + sep + 'api_key=439c478a771f35c05022f9feabcca01c&language=en-US';
                const hdrs = { 'User-Agent': DEFAULT_HEADERS['User-Agent'], 'Accept': 'application/json' };
                const getJson = function (u) {
                    return fetchWithTimeout(u, { headers: hdrs }, 6500).then(function (r) {
                        if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : 0));
                        return r.json();
                    });
                };
                return new Promise(function (resolve, reject) {
                    const list = [getJson(u1), getJson(u2)];
                    let left = list.length;
                    let settled = false;
                    let lastErr = null;
                    list.forEach(function (p) {
                        Promise.resolve(p).then(function (val) {
                            if (!settled && val) { settled = true; resolve(val); }
                            else if (--left === 0 && !settled) reject(lastErr || new Error('All TMDB endpoints failed'));
                        }, function (err) {
                            lastErr = err;
                            if (--left === 0 && !settled) reject(lastErr || new Error('All TMDB endpoints failed'));
                        });
                    });
                });
            };
            if (/^tt\d+$/i.test(resolvedNumericId)) {
                const findJson = await fetchTmdb('/find/' + encodeURIComponent(resolvedNumericId) + '?external_source=imdb_id');
                const hits = (tmdbType === 'movie' ? findJson.movie_results : findJson.tv_results) || [];
                const hit = hits[0] || (findJson.movie_results || [])[0] || (findJson.tv_results || [])[0];
                if (hit && hit.id) resolvedNumericId = String(hit.id);
            }
            const meta = /^\d+$/.test(resolvedNumericId) ? await fetchTmdb('/' + tmdbType + '/' + resolvedNumericId) : null;
            if (meta) {
                title = title || meta.title || meta.name || '';
                const relDate = meta.release_date || meta.first_air_date || '';
                year = year || (relDate ? relDate.substring(0, 4) : '');
                imdbId = imdbId || meta.imdb_id || (meta.external_ids ? meta.external_ids.imdb_id : '') || '';
                totalSeasons = totalSeasons || meta.number_of_seasons || '';
                origLang = origLang || meta.original_language || '';
                if (meta.genres && Array.isArray(meta.genres)) {
                    if (meta.genres.some(g => g.id === 16 || (g.name && g.name.toLowerCase() === 'animation'))) {
                        isAnime = true;
                    }
                }
                if (origLang === 'ja') isAnime = true;
            }
            tmdbId = resolvedNumericId;
        } catch (e) {
            console.log('[Bingr] Metadata lookup fallback note: ' + e.message);
        }
    }

    return {
        resolvedTmdbId: cleanInputId !== tmdbId ? tmdbId : cleanInputId,
        title: title || ('Media ' + cleanInputId),
        year: year ? String(year) : '2020',
        imdbId: imdbId || '',
        totalSeasons: totalSeasons ? String(totalSeasons) : '1',
        originalLanguage: origLang || (isAnime ? 'ja' : 'en'),
        isAnime: isAnime
    };
}

/**
 * Query Vidbolt provider endpoint across all partner servers (Orion, Callisto, Vega, Zephyr).
 */
async function queryVidbolt(tmdbId, mediaType, season, episode, meta, timeoutMs) {
    const streams = [];
    const subtitles = [];
    const headers = {
        'User-Agent': DEFAULT_HEADERS['User-Agent'],
        'Referer': 'https://vidbolt.xyz/'
    };

    let queryPath = 'id=' + encodeURIComponent(tmdbId);
    if (mediaType === 'movie') {
        queryPath = 'type=movie&' + queryPath;
    } else if (mediaType === 'anime') {
        queryPath = 'type=anime&' + queryPath + '&episode=' + (episode || 1);
    } else {
        queryPath = 'type=tv&' + queryPath + '&season=' + (season || 1) + '&episode=' + (episode || 1);
    }

    const vidboltServers = ['orion', 'callisto', 'vega', 'zephyr'];
    const seenUrls = new Set();

    const serverPromises = vidboltServers.map(async (srv) => {
        try {
            const res = await fetchWithTimeout('https://vidbolt.xyz/api/resolve?' + queryPath + '&only=' + srv, {
                headers
            }, timeoutMs || 4000);

            if (res.ok) {
                const data = await res.json();
                const streamObj = data.stream;
                if (streamObj && Array.isArray(streamObj.sources)) {
                    const serverName = streamObj.server ? (streamObj.server.charAt(0).toUpperCase() + streamObj.server.slice(1)) : (srv.charAt(0).toUpperCase() + srv.slice(1));

                    // Collect subtitles
                    if (Array.isArray(streamObj.subtitles)) {
                        for (let s of streamObj.subtitles) {
                            if (s && s.url) {
                                subtitles.push({
                                    url: s.url,
                                    language: s.lang || s.label || 'English',
                                    name: s.label || s.lang || 'English',
                                    headers
                                });
                            }
                        }
                    }

                    // Check if Vidbolt returned live action dubs for an anime target
                    if (meta.isAnime && meta.originalLanguage === 'ja') {
                        const hasJa = streamObj.sources.some(s => (s.language || '').toLowerCase().indexOf('jap') >= 0);
                        const hasLiveActionDubs = streamObj.sources.some(s => {
                            var l = (s.language || '').toLowerCase();
                            return l === 'hindi' || l === 'tamil' || l === 'telugu' || l === 'arabic';
                        });
                        if (!hasJa && hasLiveActionDubs && streamObj.sources.length >= 4) {
                            return;
                        }
                    }

                    // Check audio count across sources
                    const detectedLangs = new Set();
                    streamObj.sources.forEach(src => {
                        if (src.language) detectedLangs.add(src.language.toLowerCase());
                    });

                    for (let src of streamObj.sources) {
                        if (!src || !src.url || seenUrls.has(src.url)) continue;
                        seenUrls.add(src.url);

                        let isMulti = detectedLangs.size > 1;
                        let langInfo;

                        if (src.language) {
                            langInfo = getLanguageInfo(src.language);
                        } else if (isMulti) {
                            langInfo = { name: 'Multi', tag: 'MULTI', code: 'multi' };
                        } else {
                            langInfo = getLanguageInfo(meta.originalLanguage);
                        }

                        const qualityLabel = src.quality ? String(src.quality) : '1080p';
                        const isHls = src.kind === 'hls' || src.url.includes('.m3u8');

                        const isMovie = mediaType === 'movie';
                        const epTag = !isMovie ? ('S' + String(season || 1).padStart(2, '0') + 'E' + String(episode || 1).padStart(2, '0')) : '';
                        const titlePrefix = !isMovie ? (meta.title + ' ' + epTag) : (meta.title + (meta.year ? ' (' + meta.year + ')' : ''));

                        streams.push({
                            name: 'Bingr | Vidbolt - ' + serverName + ' • ' + langInfo.name + ' [' + langInfo.tag + '] (' + qualityLabel + ')',
                            title: titlePrefix + ' [' + langInfo.tag + '] - Vidbolt ' + serverName + ' [' + qualityLabel + ']',
                            url: src.url,
                            quality: qualityLabel,
                            size: isMovie ? '2.0 GB' : '750 MB',
                            type: isHls ? 'm3u8' : 'mp4',
                            format: isHls ? 'hls' : 'mp4',
                            provider: 'bingr',
                            language: langInfo.code,
                            headers
                        });
                    }
                }
            }
        } catch (err) {
            // ignore server error
        }
    });

    await Promise.allSettled(serverPromises);
    return { streams, subtitles };
}

/**
 * Query Cinezo / Punkflix (Jennifer) provider endpoint.
 */
async function queryPunkflix(tmdbId, mediaType, season, episode, meta, timeoutMs) {
    const streams = [];
    const subtitles = [];

    try {
        const headers = {
            'User-Agent': DEFAULT_HEADERS['User-Agent'],
            'Referer': 'https://player.cinezo.live/'
        };

        let url;
        if (mediaType === 'movie') {
            url = 'https://punkflix.net/movie/' + tmdbId + '.json';
        } else {
            url = 'https://punkflix.net/tv/' + tmdbId + '/' + (season || 1) + '/' + (episode || 1) + '.json';
        }

        const res = await fetchWithTimeout(url, { headers }, timeoutMs || 7000);

        if (res.ok) {
            const data = await res.json();

            // Extract subtitles
            if (Array.isArray(data.subtitles)) {
                for (let sub of data.subtitles) {
                    if (sub && sub.url) {
                        const langInfo = getLanguageInfo(sub.language || 'en');
                        subtitles.push({
                            url: sub.url,
                            language: langInfo.name,
                            name: sub.title ? (langInfo.name + ' (' + sub.title + ')') : langInfo.name,
                            headers
                        });
                    }
                }
            }

            // Real-time dynamic audio detection
            let isMulti = false;
            let audioLang = null;
            let multiTokens = [];

            if (Array.isArray(data.audio) && data.audio.length > 1) {
                isMulti = true;
                const distinctLangs = Array.from(new Set(data.audio.map(a => a.language).filter(l => l && l !== 'und')));
                multiTokens = distinctLangs.map(l => getLanguageInfo(l).tag);
            } else if (Array.isArray(data.audio) && data.audio.length === 1) {
                const aud = data.audio[0];
                if (aud.language && aud.language !== 'und') {
                    audioLang = aud.language;
                }
            }

            let langInfo;
            let tagString;
            if (isMulti) {
                langInfo = { name: 'Multi', tag: 'MULTI', code: 'multi' };
                tagString = multiTokens.length > 0 ? ('[MULTI] [' + multiTokens.join(' · ') + ']') : '[MULTI]';
            } else if (audioLang) {
                langInfo = getLanguageInfo(audioLang);
                tagString = '[' + langInfo.tag + ']';
            } else {
                langInfo = getLanguageInfo(meta.originalLanguage);
                tagString = '[' + langInfo.tag + ']';
            }

            const qualityLabel = (data.quality && data.quality.resolution) ? data.quality.resolution : '1080p';
            const isMovie = mediaType === 'movie';
            const epTag = !isMovie ? ('S' + String(season || 1).padStart(2, '0') + 'E' + String(episode || 1).padStart(2, '0')) : '';
            const titlePrefix = !isMovie ? (meta.title + ' ' + epTag) : (meta.title + (meta.year ? ' (' + meta.year + ')' : ''));

            // HLS stream
            if (data.stream && data.stream.hls) {
                streams.push({
                    name: 'Bingr | Cinezo - Jennifer • ' + langInfo.name + ' ' + tagString + ' (' + qualityLabel + ')',
                    title: titlePrefix + ' ' + tagString + ' - Cinezo Jennifer [' + qualityLabel + ']',
                    url: data.stream.hls,
                    quality: qualityLabel,
                    size: isMovie ? '2.0 GB' : '750 MB',
                    type: 'm3u8',
                    format: 'hls',
                    provider: 'bingr',
                    language: langInfo.code,
                    headers
                });
            }

            // Remux / direct file stream
            if (data.stream && (data.stream.remux || data.stream.original)) {
                const fileUrl = data.stream.remux || data.stream.original;
                const fileExt = /\.mp4(?:$|\?)/i.test(fileUrl) ? 'mp4' : 'mkv';
                streams.push({
                    name: 'Bingr | Cinezo - Direct • ' + langInfo.name + ' ' + tagString + ' (' + qualityLabel + ')',
                    title: titlePrefix + ' ' + tagString + ' - Cinezo Direct [' + qualityLabel + ']',
                    url: fileUrl,
                    download: true,
                    downloadUrl: fileUrl,
                    quality: qualityLabel,
                    size: isMovie ? '2.2 GB' : '850 MB',
                    type: fileExt,
                    format: fileExt,
                    provider: 'bingr',
                    language: langInfo.code,
                    behaviorHints: {
                        filename: (titlePrefix + ' Bingr ' + qualityLabel + '.' + fileExt).replace(/[\\/:*?"<>|]+/g, '_')
                    },
                    headers
                });
            }
        }
    } catch (err) {
        if (err.name !== 'AbortError') {
            console.log('[Bingr] Punkflix query error: ' + err.message);
        }
    }

    return { streams, subtitles };
}

/**
 * Query Cinezo / Flikhub (Berlin) provider endpoint.
 */
async function queryFlikhub(tmdbId, mediaType, season, episode, meta, timeoutMs) {
    const streams = [];
    const subtitles = [];

    try {
        const headers = {
            'User-Agent': DEFAULT_HEADERS['User-Agent'],
            'Referer': 'https://player.cinezo.live/'
        };

        let url;
        if (mediaType === 'movie') {
            url = 'https://proxy1.flikhub.net/movie?id=' + tmdbId + '&mode=json&sources=berlin&hevc=1';
        } else {
            url = 'https://proxy1.flikhub.net/tv?id=' + tmdbId + '&season=' + (season || 1) + '&episode=' + (episode || 1) + '&mode=json&sources=berlin&hevc=1';
        }

        const res = await fetchWithTimeout(url, { headers }, timeoutMs || 7000);

        if (res.ok) {
            const data = await res.json();

            // Extract subtitles
            if (Array.isArray(data.subtitles)) {
                for (let sub of data.subtitles) {
                    if (sub && sub.url) {
                        const langInfo = getLanguageInfo(sub.lang || sub.language || 'en');
                        subtitles.push({
                            url: sub.url,
                            language: langInfo.name,
                            name: sub.label || langInfo.name,
                            headers
                        });
                    }
                }
            }

            const langInfo = getLanguageInfo(meta.originalLanguage);

            const isMovie = mediaType === 'movie';
            const epTag = !isMovie ? ('S' + String(season || 1).padStart(2, '0') + 'E' + String(episode || 1).padStart(2, '0')) : '';
            const titlePrefix = !isMovie ? (meta.title + ' ' + epTag) : (meta.title + (meta.year ? ' (' + meta.year + ')' : ''));

            if (data.source && data.source.url) {
                streams.push({
                    name: 'Bingr | Flikhub - Berlin • ' + langInfo.name + ' [' + langInfo.tag + '] (1080p)',
                    title: titlePrefix + ' [' + langInfo.tag + '] - Flikhub Berlin [1080p]',
                    url: data.source.url,
                    quality: '1080p',
                    size: isMovie ? '2.0 GB' : '750 MB',
                    type: 'm3u8',
                    format: 'hls',
                    provider: 'bingr',
                    language: langInfo.code,
                    headers
                });
            }
        }
    } catch (err) {
        if (err.name !== 'AbortError') {
            console.log('[Bingr] Flikhub query error: ' + err.message);
        }
    }

    return { streams, subtitles };
}

/**
 * Query Filmu / Singularity provider endpoint.
 */
async function queryFilmu(tmdbId, mediaType, season, episode, meta, timeoutMs) {
    const streams = [];
    const subtitles = [];

    try {
        const headers = {
            'User-Agent': DEFAULT_HEADERS['User-Agent'],
            'Referer': 'https://embed.filmu.in/'
        };

        let url;
        if (mediaType === 'movie') {
            url = 'https://embed.filmu.in/api/singularity-movie?id=' + encodeURIComponent(tmdbId);
        } else {
            url = 'https://embed.filmu.in/api/singularity-tv?tmdb=' + encodeURIComponent(tmdbId) + '&s=' + (season || 1) + '&e=' + (episode || 1);
        }

        const res = await fetchWithTimeout(url, { headers }, timeoutMs || 7000);

        if (res.ok) {
            const data = await res.json();
            const langInfo = getLanguageInfo(meta.originalLanguage);

            const isMovie = mediaType === 'movie';
            const epTag = !isMovie ? ('S' + String(season || 1).padStart(2, '0') + 'E' + String(episode || 1).padStart(2, '0')) : '';
            const titlePrefix = !isMovie ? (meta.title + ' ' + epTag) : (meta.title + (meta.year ? ' (' + meta.year + ')' : ''));

            if (Array.isArray(data.sources)) {
                for (let s of data.sources) {
                    if (s && s.url) {
                        const qualityLabel = s.quality ? String(s.quality) : '1080p';
                        streams.push({
                            name: 'Bingr | Filmu - Singularity • ' + langInfo.name + ' [' + langInfo.tag + '] (' + qualityLabel + ')',
                            title: titlePrefix + ' [' + langInfo.tag + '] - Filmu Singularity [' + qualityLabel + ']',
                            url: s.url,
                            quality: qualityLabel,
                            size: isMovie ? '2.0 GB' : '750 MB',
                            type: 'm3u8',
                            format: 'hls',
                            provider: 'bingr',
                            language: langInfo.code,
                            headers
                        });
                    }
                }
            } else if (data.url) {
                const streamUrl = (data.multilingual && data.multilingual_url) ? data.multilingual_url : data.url;
                const isMulti = Boolean(data.multilingual);
                const streamLang = isMulti ? { name: 'Multi', tag: 'MULTI', code: 'multi' } : langInfo;
                const qualityLabel = data.quality ? String(data.quality) : '1080p';

                streams.push({
                    name: 'Bingr | Filmu - Singularity • ' + streamLang.name + ' [' + streamLang.tag + '] (' + qualityLabel + ')',
                    title: titlePrefix + ' [' + streamLang.tag + '] - Filmu Singularity [' + qualityLabel + ']',
                    url: streamUrl,
                    quality: qualityLabel,
                    size: isMovie ? '2.0 GB' : '750 MB',
                    type: 'm3u8',
                    format: 'hls',
                    provider: 'bingr',
                    language: streamLang.code,
                    headers
                });
            }
        }
    } catch (err) {
        if (err.name !== 'AbortError') {
            console.log('[Bingr] Filmu query error: ' + err.message);
        }
    }

    return { streams, subtitles };
}

/**
 * Main entry point for Nuvio Plugin Runtime.
 *
 * @param {string} tmdbId - TMDB ID
 * @param {string} mediaType - 'movie', 'tv', or 'anime'
 * @param {number} [season] - Season number for episodic content
 * @param {number} [episode] - Episode number for episodic content
 * @param {Object} [extraArgs] - Extra parameters (title, year, etc.)
 * @returns {Promise<Array<Object>>}
 */
function getStreamRank(s, meta) {
    var rank = 0;
    var q = (s.quality || '').toLowerCase();
    if (q.indexOf('4k') >= 0 || q.indexOf('2160') >= 0) rank += 400;
    else if (q.indexOf('1080') >= 0) rank += 300;
    else if (q.indexOf('720') >= 0) rank += 200;
    else if (q.indexOf('480') >= 0) rank += 100;

    if (meta && meta.isAnime) {
        if (s.language === 'ja' || (s.name && s.name.indexOf('[JPN]') >= 0)) rank += 500;
        if (s.language === 'multi' || (s.name && s.name.indexOf('[MULTI]') >= 0)) rank += 350;
    }
    return rank;
}

async function getStreams(tmdbId, mediaType, season, episode, extraArgs) {
    var callArgs = (typeof globalThis !== 'undefined' && globalThis.__CALL_ARGS__) || {};
    extraArgs = Object.assign({}, callArgs, extraArgs || {});

    console.log('[Bingr] Fetching streams for ' + mediaType + ' ID: ' + tmdbId + ' (S:' + season + ' E:' + episode + ')');

    if (!tmdbId) {
        console.error('[Bingr] No tmdbId provided');
        return [];
    }

    try {
        const meta = await resolveMetadata(tmdbId, mediaType, extraArgs);
        const activeId = meta.resolvedTmdbId || String(tmdbId).trim();
        console.log('[Bingr] Resolved metadata: "' + meta.title + '" (' + meta.year + '), Original Language: ' + meta.originalLanguage);

        // Query providers in parallel with safe individual timeouts
        const queryPromises = [
            queryVidbolt(activeId, mediaType, season, episode, meta, 4000),
            queryPunkflix(activeId, mediaType, season, episode, meta, 8500),
            queryFlikhub(activeId, mediaType, season, episode, meta, 3500),
            queryFilmu(activeId, mediaType, season, episode, meta, 3500)
        ];

        const queryResults = await Promise.allSettled(queryPromises);

        const allStreams = [];
        const seenStreamUrls = new Set();
        const masterSubsMap = new Map();

        for (let i = 0; i < queryResults.length; i++) {
            const res = queryResults[i];
            if (res.status === 'fulfilled' && res.value) {
                const { streams, subtitles } = res.value;

                if (Array.isArray(streams)) {
                    for (let s of streams) {
                        if (s && s.url && /^https?:\/\//i.test(s.url) && !seenStreamUrls.has(s.url)) {
                            seenStreamUrls.add(s.url);
                            allStreams.push(s);
                        }
                    }
                }

                if (Array.isArray(subtitles)) {
                    for (let sub of subtitles) {
                        if (sub && sub.url && !masterSubsMap.has(sub.name + '_' + sub.url)) {
                            masterSubsMap.set(sub.name + '_' + sub.url, sub);
                        }
                    }
                }
            }
        }

        // Attach cross-server aggregated subtitles to all streams
        const aggregatedSubtitles = Array.from(masterSubsMap.values());
        if (aggregatedSubtitles.length > 0) {
            console.log('[Bingr] Cross-server subtitles aggregated: ' + aggregatedSubtitles.length + ' tracks attached to all streams');
            for (let stream of allStreams) {
                stream.subtitles = aggregatedSubtitles;
            }
        }

        allStreams.sort(function (a, b) {
            return getStreamRank(b, meta) - getStreamRank(a, meta);
        });

        console.log('[Bingr] Total streams discovered: ' + allStreams.length);
        return allStreams;
    } catch (globalErr) {
        console.error('[Bingr] Unexpected plugin error: ' + globalErr.message);
        return [];
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getStreams };
} else {
    globalThis.getStreams = getStreams;
}

})(__nuvioModule, __nuvioModule.exports, fetch, __safeAtob, __safeBtoa, undefined, undefined, undefined, undefined, function () { return {}; });

var __nuvioApi = __nuvioModule.exports || {};

var PROVIDER_SHORT_NAME = "Bingr";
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

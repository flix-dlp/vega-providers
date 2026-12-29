// @vega-provider streamrip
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
 * Streamrip Provider Plugin for Nuvio / Universal Streaming Architecture
 *
 * Extracts direct high-speed MKV/MP4 download & streaming links from Streamrip
 * (https://streamrip.fun) using SSR TMDB routes (/movie/{id}, /tv/{id}/{s}/{e}),
 * filtering out known broken Summit (&via=lh3) links, resolving /get?t= tokens
 * politely via manual-redirect HEAD requests to Cloudflare R2 (206 Range-capable)
 * and direct Google Drive storage (HEAD-verified), with headerless playback and
 * Android DownloadManager compatibility.
 */

var STREAMRIP_BASE_URL = 'https://streamrip.fun';
var TMDB_PROXY_URL = 'https://db.wecollege.net/3';
var TMDB_DIRECT_URL = 'https://api.themoviedb.org/3';
var TMDB_API_KEY = '439c478a771f35c05022f9feabcca01c';

var DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var PAGE_HEADERS = {
    'User-Agent': DEFAULT_UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
};

var MAX_CANDIDATES_TO_RESOLVE = 8;
var RESOLVE_BATCH_SIZE = 4;

function fetchWithTimeout(url, options, timeoutMs) {
    var ms = timeoutMs || 6000;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var opts = Object.assign({}, options || {});
    if (ctrl && !opts.signal) opts.signal = ctrl.signal;
    var timer;
    var timeoutPromise = new Promise(function(_, reject) {
        timer = setTimeout(function() {
            if (ctrl) { try { ctrl.abort(); } catch (e) {} }
            reject(new Error('Request timeout (' + ms + 'ms)'));
        }, ms);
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

function readWithTimeout(promise, ms) {
    var limit = ms || 5000;
    var timer;
    var tp = new Promise(function(_, reject) {
        timer = setTimeout(function() {
            reject(new Error('Body read timeout (' + limit + 'ms)'));
        }, limit);
    });
    return Promise.race([Promise.resolve(promise), tp]).then(function(v) {
        clearTimeout(timer);
        return v;
    }, function(err) {
        clearTimeout(timer);
        throw err;
    });
}

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

function formatBytes(bytes) {
    var n = Number(bytes);
    if (!n || !isFinite(n) || n <= 0) return null;
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    return Math.round(n / 1048576) + ' MB';
}

function parseSizeToMb(sizeStr) {
    if (!sizeStr) return 0;
    var m = String(sizeStr).match(/([\d.]+)\s*(TB|GB|MB|KB)/i);
    if (!m) return 0;
    var val = parseFloat(m[1]);
    var unit = m[2].toUpperCase();
    if (unit === 'TB') return val * 1024 * 1024;
    if (unit === 'GB') return val * 1024;
    if (unit === 'MB') return val;
    if (unit === 'KB') return val / 1024;
    return 0;
}

function qualityScore(q) {
    var upper = String(q || '').toUpperCase();
    if (upper.indexOf('4K') >= 0 || upper.indexOf('2160') >= 0) return 4;
    if (upper.indexOf('1080') >= 0) return 3;
    if (upper.indexOf('720') >= 0) return 2;
    if (upper.indexOf('480') >= 0) return 1;
    return 0;
}

function hostReliabilityScore(serverName) {
    var lower = String(serverName || '').toLowerCase();
    if (lower.indexOf('beacon') >= 0) return 500;
    if (lower.indexOf('harbor') >= 0) return 220;
    if (lower.indexOf('vault') >= 0) return 60;
    return 80;
}

function normalizeLanguageSummary(rawLang) {
    var s = String(rawLang || '').trim();
    if (!s || /size unknown|unknown/i.test(s)) return { name: 'Multi Audio', tag: 'MULTI', priority: 40 };
    var hasHindi = /\bhindi\b|\bhin\b/i.test(s);
    var hasEnglish = /\benglish\b|\beng\b/i.test(s);
    var hasMulti = s.indexOf('+') >= 0 || /\bmulti\b|\bdual\b/i.test(s);
    var tag = s.split(/\s*\+\s*/).map(function(part) {
        return part.trim().slice(0, 3).toUpperCase();
    }).filter(Boolean).slice(0, 4).join(' \u00b7 ');
    if (hasHindi && hasEnglish) return { name: s, tag: tag || 'HIN \u00b7 ENG', priority: 100 };
    if (hasHindi) return { name: s, tag: tag || 'HIN', priority: 90 };
    if (hasMulti) return { name: s, tag: tag || 'MULTI', priority: 75 };
    if (hasEnglish) return { name: s, tag: tag || 'ENG', priority: 60 };
    return { name: s, tag: tag || s.slice(0, 3).toUpperCase(), priority: 30 };
}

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

async function resolveTmdbId(rawId, mediaType) {
    var strId = sanitizeInputId(rawId);
    if (!/^tt\d+$/i.test(strId)) return strId;
    var tmdbType = (mediaType === 'movie') ? 'movie' : 'tv';
    var hdrs = { 'User-Agent': DEFAULT_UA, 'Accept': 'application/json' };
    var proxyUrl = TMDB_PROXY_URL + '/find/' + encodeURIComponent(strId) + '?external_source=imdb_id';
    var directUrl = TMDB_DIRECT_URL + '/find/' + encodeURIComponent(strId) + '?api_key=' + TMDB_API_KEY + '&external_source=imdb_id';
    function tryFind(u) {
        return fetchWithTimeout(u, { headers: hdrs }, 6500).then(function(res) {
            if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 0));
            return res.json();
        }).then(function(data) {
            var hits = tmdbType === 'movie' ? (data.movie_results || []) : (data.tv_results || []);
            if (!hits.length) hits = (data.movie_results || []).concat(data.tv_results || []);
            if (hits.length > 0 && hits[0].id) return String(hits[0].id);
            throw new Error('No hit');
        });
    }
    try {
        return await raceSuccess([tryFind(proxyUrl), tryFind(directUrl)]);
    } catch (e) {}
    return strId;
}

function parseStreamripCards(html) {
    if (!html) return [];
    var cards = [];
    var seenHref = {};
    var anchorRe = /<a[^>]+href="((?:https?:\/\/(?:www\.)?streamrip\.fun)?\/get\?t=[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    var match;

    while ((match = anchorRe.exec(html)) !== null) {
        var href = decodeHtmlEntities(match[1]).replace(/^https?:\/\/(?:www\.)?streamrip\.fun/i, '');
        if (!href || seenHref[href]) continue;
        seenHref[href] = true;

        var innerHtml = match[2] || '';
        var spans = [];
        var spanRe = /<span[^>]*>([^<]+)<\/span>/gi;
        var spMatch;
        while ((spMatch = spanRe.exec(innerHtml)) !== null) {
            var cleaned = decodeHtmlEntities(spMatch[1]);
            if (cleaned) spans.push(cleaned);
        }

        var fullText = decodeHtmlEntities(innerHtml.replace(/<[^>]+>/g, ' '));
        var quality = 'HD';
        var server = 'Stream';
        var lang = '';
        var size = '';

        for (var i = 0; i < spans.length; i++) {
            var tok = spans[i];
            if (/^(?:4K|2160p|1440p|1080p|720p|480p|360p|CAM|HDRip)$/i.test(tok)) {
                quality = tok.toUpperCase() === '4K' ? '4K' : tok.toLowerCase();
            } else if (/^(?:Summit|Vault|Harbor|Beacon)$/i.test(tok)) {
                server = tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
            } else if (/^[\d.]+\s*(?:TB|GB|MB|KB)$/i.test(tok)) {
                size = tok;
            } else if (/^Size unknown$/i.test(tok)) {
                size = '';
            } else if (tok && !lang && !/^(?:MKV|MP4|AVI)$/i.test(tok)) {
                lang = tok;
            }
        }

        if (server === 'Stream') {
            var srvM = fullText.match(/\b(Summit|Vault|Harbor|Beacon)\b/i);
            if (srvM) server = srvM[1].charAt(0).toUpperCase() + srvM[1].slice(1).toLowerCase();
        }
        if (quality === 'HD') {
            var qM = fullText.match(/\b(4K|2160p|1440p|1080p|720p|480p|360p)\b/i);
            if (qM) quality = qM[1].toUpperCase() === '4K' ? '4K' : qM[1].toLowerCase();
        }
        if (!size) {
            var szM = fullText.match(/\b([\d.]+\s*(?:TB|GB|MB|KB))\b/i);
            if (szM) size = szM[1];
        }

        // Summit links consistently resolve to &via=lh3 googleusercontent URLs returning HTTP 400
        if (/^Summit$/i.test(server)) continue;

        cards.push({
            href: href,
            quality: quality,
            qScore: qualityScore(quality),
            server: server,
            lang: lang,
            size: size || null,
            sizeMb: parseSizeToMb(size)
        });
    }

    return cards;
}

function selectBalancedCandidates(cards) {
    if (!cards.length) return [];

    // Rank individually for tie-breaking (prefer Beacon/Harbor, reasonable playable file sizes, rich audio)
    var scored = cards.map(function(card, idx) {
        var langMeta = normalizeLanguageSummary(card.lang);
        var hostScore = hostReliabilityScore(card.server);
        var bloatPenalty = (card.sizeMb > 18000) ? -45 : (card.sizeMb > 35000 ? -80 : 0);
        var compactBonus = (card.qScore === 3 && card.sizeMb > 0 && card.sizeMb <= 6500) ? 35 : 0;
        return {
            card: card,
            idx: idx,
            score: hostScore + card.qScore * 25 + langMeta.priority + compactBonus + bloatPenalty
        };
    });

    scored.sort(function(a, b) {
        return b.score - a.score || a.idx - b.idx;
    });

    // Ensure representation across quality buckets (4K, 1080p, 720p, 480p) before capping
    var picked = [];
    var pickedHref = {};
    var tierLimits = [
        { qScore: 4, limit: 2 },
        { qScore: 3, limit: 4 },
        { qScore: 2, limit: 2 },
        { qScore: 1, limit: 1 }
    ];

    for (var t = 0; t < tierLimits.length; t++) {
        var tier = tierLimits[t];
        var count = 0;
        for (var i = 0; i < scored.length && count < tier.limit && picked.length < MAX_CANDIDATES_TO_RESOLVE; i++) {
            var c = scored[i].card;
            if (c.qScore === tier.qScore && !pickedHref[c.href]) {
                pickedHref[c.href] = true;
                picked.push(c);
                count++;
            }
        }
    }

    for (var j = 0; j < scored.length && picked.length < MAX_CANDIDATES_TO_RESOLVE; j++) {
        var extra = scored[j].card;
        if (!pickedHref[extra.href]) {
            pickedHref[extra.href] = true;
            picked.push(extra);
        }
    }

    return picked;
}

function extractInlineSubtitles(html) {
    if (!html) return [];
    var subs = [];
    var m = html.match(/\\?"subtitles\\?":(\[[\s\S]*?\])/);
    if (!m) return [];
    try {
        var cleaned = m[1].replace(/\\"/g, '"');
        var arr = JSON.parse(cleaned);
        if (Array.isArray(arr)) {
            for (var i = 0; i < arr.length && subs.length < 6; i++) {
                var item = arr[i];
                var url = item && (item.uri || item.url);
                if (url && /^https?:\/\//i.test(url)) {
                    var langName = item.language || item.title || 'English';
                    subs.push({
                        url: url,
                        language: langName,
                        name: langName,
                        type: item.type || (/\.vtt/i.test(url) ? 'vtt' : 'srt')
                    });
                }
            }
        }
    } catch (e) {}
    return subs;
}

function parseFilenameAndExt(mediaUrl) {
    var cleanUrl = String(mediaUrl || '');
    var dispMatch = cleanUrl.match(/[?&]response-content-disposition=([^&]+)/i);
    var filename = '';
    if (dispMatch) {
        try {
            filename = decodeURIComponent(dispMatch[1])
                .replace(/^(?:attachment|inline)\s*;\s*/i, '')
                .replace(/^filename\*?=(?:UTF-8'')?/i, '')
                .replace(/["']/g, '')
                .trim();
        } catch (e) {}
    }
    if (!filename) {
        var pathPart = cleanUrl.split('?')[0].split('#')[0];
        var lastSeg = pathPart.substring(pathPart.lastIndexOf('/') + 1);
        if (/\.(?:mkv|mp4|webm|avi)$/i.test(lastSeg)) {
            try {
                filename = decodeURIComponent(lastSeg);
            } catch (e) {
                filename = lastSeg;
            }
        }
    }
    if (filename) {
        // Guard against Latin-1 mojibake from presigned R2 disposition strings
        filename = filename.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
    }
    var ext = /\.mp4\b/i.test(filename || cleanUrl) ? 'mp4' : 'mkv';
    return { filename: filename, ext: ext };
}

async function fetchWithRetry(url, options, timeoutMs, retries) {
    var attempts = retries || 1;
    var lastErr = null;
    for (var i = 0; i <= attempts; i++) {
        try {
            var res = await fetchWithTimeout(url, options, timeoutMs);
            if (res && res.status >= 500 && i < attempts) {
                await new Promise(function(r) { setTimeout(r, 350); });
                continue;
            }
            return res;
        } catch (err) {
            lastErr = err;
            if (i < attempts) {
                await new Promise(function(r) { setTimeout(r, 350); });
            }
        }
    }
    if (lastErr) throw lastErr;
    return null;
}

async function resolveAndValidateCard(card) {
    var getUrl = STREAMRIP_BASE_URL + card.href;
    var loc = '';

    // Step 1: HEAD with manual redirect (fast; works where the runtime exposes the Location header)
    var needGetFallback = false;
    try {
        var res = await fetchWithTimeout(getUrl, {
            method: 'HEAD',
            redirect: 'manual',
            headers: { 'User-Agent': DEFAULT_UA }
        }, 4800);

        if (res && res.status >= 300 && res.status < 400) {
            loc = res.headers && typeof res.headers.get === 'function' ? (res.headers.get('location') || '') : '';
        } else if (res && (res.status === 200 || res.status === 206) && res.url && res.url.indexOf('streamrip.fun') < 0) {
            loc = res.url;
        } else if (res && (res.status === 200 || res.status === 405 || res.status === 0)) {
            needGetFallback = true;
        }
    } catch (e) {}

    // Step 2 (fallback): some runtimes (e.g. React Native) ignore redirect:'manual' or reject HEAD
    if (!loc && needGetFallback) {
        try {
            var res2 = await fetchWithTimeout(getUrl, {
                method: 'GET',
                headers: { 'User-Agent': DEFAULT_UA, 'Range': 'bytes=0-0' }
            }, 5000);
            if (res2 && (res2.status === 200 || res2.status === 206) && res2.url && res2.url.indexOf('streamrip.fun') < 0) {
                loc = res2.url;
            }
        } catch (e) {}
    }

    if (!loc || !/^https?:\/\//i.test(loc)) return null;
    if (/[?&]via=lh3\b/i.test(loc) || /challenges\.cloudflare\.com/i.test(loc) || /hubcloud\.mov\/drive\//i.test(loc)) return null;

    var isR2 = /\.r2\.cloudflarestorage\.com/i.test(loc);
    var isGDrive = /video-downloads\.googleusercontent\.com/i.test(loc);
    var resolvedSize = card.size;
    var fileMeta = parseFilenameAndExt(loc);
    var isRangeSeekable = false;

    try {
        var mediaProbe = await fetchWithTimeout(loc, {
            method: 'GET',
            headers: { 'User-Agent': DEFAULT_UA, 'Range': 'bytes=0-63' }
        }, 4500);
        if (!mediaProbe || (mediaProbe.status !== 206 && mediaProbe.status !== 200)) return null;
        if (mediaProbe.headers && typeof mediaProbe.headers.get === 'function') {
            var mCt = String(mediaProbe.headers.get('content-type') || '').toLowerCase();
            if (mCt.indexOf('text/html') >= 0 || mCt.indexOf('application/json') >= 0 || mCt.indexOf('application/xml') >= 0) {
                return null;
            }
            if (isGDrive) {
                if (mCt.indexOf('mp4') >= 0) fileMeta.ext = 'mp4';
                else if (mCt.indexOf('mkv') >= 0 || mCt.indexOf('matroska') >= 0) fileMeta.ext = 'mkv';
            }
            if (!resolvedSize) {
                var cr = mediaProbe.headers.get('content-range') || '';
                var totalMatch = cr.match(/\/(\d+)$/);
                if (totalMatch) resolvedSize = formatBytes(totalMatch[1]);
                if (!resolvedSize) resolvedSize = formatBytes(mediaProbe.headers.get('content-length'));
            }
        }
        if (typeof mediaProbe.arrayBuffer === 'function') {
            var buf = await readWithTimeout(mediaProbe.arrayBuffer(), 4000);
            if (!buf || buf.byteLength < 8) return null;
            var b = new Uint8Array(buf);
            if (b[0] === 0x3c && (b[1] === 0x21 || b[1] === 0x68 || b[1] === 0x48)) return null;
            if (b[0] === 0x7b) return null;
            if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) fileMeta.ext = 'mkv';
            else if (b.length >= 8 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) fileMeta.ext = 'mp4';
        }
        isRangeSeekable = !isGDrive && mediaProbe.status === 206;
    } catch (e) {
        return null;
    }

    var langMeta = normalizeLanguageSummary(card.lang);
    var sizeDisplay = resolvedSize || 'Direct';
    var qLabel = card.quality || 'HD';
    var serverLabel = card.server + (isRangeSeekable ? ' R2' : '');
    var titleText = 'Streamrip | ' + serverLabel + ' \u2022 ' + langMeta.name + ' [' + langMeta.tag + '] (' + qLabel + ' - ' + sizeDisplay + ')';

    var streamObj = {
        name: titleText,
        title: titleText,
        url: loc,
        quality: qLabel,
        size: resolvedSize || null,
        type: fileMeta.ext,
        format: fileMeta.ext,
        provider: 'Streamrip',
        language: langMeta.name,
        download: true,
        downloadUrl: loc
    };
    if (fileMeta.filename) {
        streamObj.behaviorHints = { filename: fileMeta.filename };
    }

    streamObj._rank = (isRangeSeekable ? 400 : 100)
        + card.qScore * 40
        + langMeta.priority
        + hostReliabilityScore(card.server) / 10;

    return streamObj;
}

async function resolveCandidatesInBatches(candidates) {
    var out = [];
    var deadline = Date.now() + 14000;
    for (var i = 0; i < candidates.length; i += RESOLVE_BATCH_SIZE) {
        if (out.length > 0 && Date.now() >= deadline) break;
        var batch = candidates.slice(i, i + RESOLVE_BATCH_SIZE);
        var settled = await Promise.all(batch.map(resolveAndValidateCard));
        for (var j = 0; j < settled.length; j++) {
            if (settled[j]) out.push(settled[j]);
        }
    }
    return out;
}

async function fetchPageHtmlWithRetry(pageUrl) {
    for (var i = 0; i < 2; i++) {
        try {
            var pageRes = await fetchWithTimeout(pageUrl, { headers: PAGE_HEADERS }, 9000);
            if (!pageRes || !pageRes.ok) {
                if (pageRes && pageRes.status >= 500 && i === 0) {
                    await new Promise(function(r) { setTimeout(r, 350); });
                    continue;
                }
                return '';
            }
            var html = await readWithTimeout(pageRes.text(), 8500);
            if (html) return html;
        } catch (e) {
            if (i === 0) {
                await new Promise(function(r) { setTimeout(r, 350); });
            }
        }
    }
    return '';
}

async function getStreams(tmdbId, mediaType, season, episode, extraArgs) {
    try {
        var cleanId = await resolveTmdbId(tmdbId, mediaType);
        if (!cleanId || !/^\d+$/.test(cleanId)) return [];

        var isMovie = (mediaType === 'movie');
        var s = season ? parseInt(season, 10) : 1;
        var e = episode ? parseInt(episode, 10) : 1;

        var pageUrl = isMovie
            ? (STREAMRIP_BASE_URL + '/movie/' + cleanId)
            : (STREAMRIP_BASE_URL + '/tv/' + cleanId + '/' + s + '/' + e);

        var html = await fetchPageHtmlWithRetry(pageUrl);
        if (!html || /cf-turnstile|turnstile\.render/i.test(html)) return [];

        var allCards = parseStreamripCards(html);
        if (!allCards.length) return [];

        var selectedCards = selectBalancedCandidates(allCards);
        var inlineSubs = extractInlineSubtitles(html);

        var streams = await resolveCandidatesInBatches(selectedCards);
        if (!streams.length) return [];

        var seenUrl = {};
        var deduped = [];
        for (var i = 0; i < streams.length; i++) {
            var item = streams[i];
            if (seenUrl[item.url]) continue;
            seenUrl[item.url] = true;
            if (inlineSubs.length > 0) item.subtitles = inlineSubs;
            deduped.push(item);
        }

        deduped.sort(function(a, b) {
            return b._rank - a._rank;
        });
        for (var j = 0; j < deduped.length; j++) {
            delete deduped[j]._rank;
        }

        return deduped;
    } catch (err) {
        console.error('[Streamrip] Fatal error:', err);
        return [];
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getStreams: getStreams };
}
if (typeof globalThis !== 'undefined') {
    globalThis.getStreams = getStreams;
}
if (typeof window !== 'undefined') {
    window.getStreams = getStreams;
}

})(__nuvioModule, __nuvioModule.exports, fetch, __safeAtob, __safeBtoa, undefined, undefined, undefined, undefined, function () { return {}; });

var __nuvioApi = __nuvioModule.exports || {};

var PROVIDER_SHORT_NAME = "Streamrip";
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

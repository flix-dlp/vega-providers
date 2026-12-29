import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const HANDLER_EXPORTS = new Set([
  'getPosts',
  'getSearchPosts',
  'getDetails',
  'getMetaData',
  'getStream',
  'getEpisodeLinks',
  'onSettingsAction',
]);

function validateVersionHeader(code, providerValue, version, fileName) {
  const prefix = code.slice(0, 512);
  const header = /^\uFEFF?\/\/ @vega-provider ([A-Za-z0-9_.-]+)\r?\n\/\/ @vega-version ([A-Za-z0-9_.+-]+)(?:\r?\n|$)/.exec(prefix);
  assert.ok(header, `${providerValue}/${fileName}.js missing valid @vega-provider/@vega-version header`);
  assert.equal(header[1], providerValue, `${providerValue}/${fileName}.js wrong provider stamp`);
  assert.equal(header[2], version, `${providerValue}/${fileName}.js wrong version stamp`);
}

function createMockKv() {
  const map = new Map();
  return {
    async get(k) { return map.get(k); },
    async set(k, v) { map.set(k, v); },
    async delete(k) { return map.delete(k); },
    async keys() { return Array.from(map.keys()); },
    async clear() { map.clear(); },
  };
}

// Mirrors Vega's sandboxWorker.ts execution wrapper (`"use strict"`, shadowed globals, JSON round-trip).
async function invokeInVegaSandbox(moduleCode, exportName, args = {}, mockFetch = null) {
  const exports = {};
  const module = { exports };
  const kvStore = args.__kvStore || createMockKv();
  const cleanArgs = { ...args };
  delete cleanArgs.__kvStore;

  const context = Object.freeze({
    axios: {},
    cheerio: {},
    Crypto: {},
    commonHeaders: {},
    getBaseUrl: async () => '',
    openWebView: async () => { throw new Error('openWebView not available in test'); },
    getCookies: async () => ({}),
    kvStore,
  });

  const sandboxFetch = mockFetch || (async () => {
    throw new Error('Unexpected fetch in offline sandbox test');
  });

  const fn = new Function(
    'exports',
    'module',
    'require',
    'console',
    'Promise',
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'fetch',
    '__awaiter',
    'providerGlobal',
    'globalThis',
    'self',
    'postMessage',
    'XMLHttpRequest',
    'WebSocket',
    'EventSource',
    'Worker',
    'SharedWorker',
    'BroadcastChannel',
    'indexedDB',
    'caches',
    'importScripts',
    `"use strict";\n${moduleCode}`
  );

  const noopConsole = Object.freeze({
    log() {},
    debug() {},
    info() {},
    warn() {},
    error() {},
  });

  fn(
    exports,
    module,
    () => ({}),
    noopConsole,
    Promise,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    sandboxFetch,
    undefined,
    {},
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined
  );

  const modExports = module.exports;
  if (!exportName) {
    const resolved = {};
    for (const [k, v] of Object.entries(modExports)) {
      if (typeof v === 'function' && !HANDLER_EXPORTS.has(k)) {
        resolved[k] = await v({ ...cleanArgs, signal: new AbortController().signal, providerContext: context });
      } else {
        resolved[k] = v;
      }
    }
    return JSON.parse(JSON.stringify(resolved ?? null));
  }

  assert.equal(typeof modExports[exportName], 'function', `Expected export function "${exportName}"`);
  const res = await modExports[exportName]({
    ...cleanArgs,
    signal: new AbortController().signal,
    providerContext: context,
  });
  return JSON.parse(JSON.stringify(res ?? null));
}

function makeMockFetch() {
  const movie = {
    id: 157336,
    title: 'Interstellar',
    original_title: 'Interstellar',
    original_language: 'en',
    release_date: '2014-11-05',
    overview: 'A team of explorers travel through a wormhole in space.',
    poster_path: '/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    backdrop_path: '/rAiYTfKGqDCRIIqo664sY9XZIvQ.jpg',
    vote_average: 8.4,
    genre_ids: [12, 18, 878],
    genres: [{ id: 12, name: 'Adventure' }, { id: 18, name: 'Drama' }, { id: 878, name: 'Sci-Fi' }],
    external_ids: { imdb_id: 'tt0816692' },
    credits: { cast: [{ name: 'Matthew McConaughey' }] },
    videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'zSWdZVtXT7E' }] },
    images: { logos: [{ iso_639_1: 'en', file_path: '/logo.png' }] },
  };
  const show = {
    id: 1396,
    name: 'Breaking Bad',
    original_name: 'Breaking Bad',
    original_language: 'en',
    first_air_date: '2008-01-20',
    overview: 'A chemistry teacher turns to manufacturing.',
    poster_path: '/ggFHVNu6YYI5L9pCfOacjizRGt.jpg',
    backdrop_path: '/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg',
    vote_average: 8.9,
    genre_ids: [18, 80],
    genres: [{ id: 18, name: 'Drama' }, { id: 80, name: 'Crime' }],
    number_of_seasons: 5,
    seasons: [
      { season_number: 0, name: 'Specials', episode_count: 1 },
      { season_number: 1, name: 'Season 1', episode_count: 7 },
    ],
    external_ids: { imdb_id: 'tt0903747' },
    credits: { cast: [{ name: 'Bryan Cranston' }] },
    videos: { results: [] },
    images: { logos: [] },
  };
  const season1 = {
    episodes: [
      { episode_number: 1, name: 'Pilot', overview: 'Walter White begins.', still_path: '/ep1.jpg' },
      { episode_number: 2, name: 'Cat\'s in the Bag...', overview: 'Aftermath.', still_path: '/ep2.jpg' },
    ],
  };

  const jsonRes = (data) => ({
    ok: true,
    status: 200,
    headers: new Map([['content-type', 'application/json']]),
    async json() { return data; },
    async text() { return JSON.stringify(data); },
  });

  return async (url) => {
    const u = String(url);
    if (u.includes('/tv/1396/season/1')) return jsonRes(season1);
    if (u.includes('/tv/1396')) return jsonRes(show);
    if (u.includes('/movie/157336')) return jsonRes(movie);
    if (u.includes('/find/tt0816692')) return jsonRes({ movie_results: [movie], tv_results: [] });
    if (u.includes('/search/multi')) return jsonRes({ results: [{ ...movie, media_type: 'movie' }, { ...show, media_type: 'tv' }] });
    if (u.includes('/trending/') || u.includes('/discover/') || u.includes('/movie/') || u.includes('/tv/')) {
      const isTv = u.includes('/tv/') || u.includes('/discover/tv');
      return jsonRes({ results: [isTv ? show : movie] });
    }
    return { ok: false, status: 404, async json() { return {}; }, async text() { return ''; } };
  };
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.providers.length, 10, 'Expected 10 providers in manifest.json');

  const bundle = JSON.parse(fs.readFileSync(path.join(ROOT, 'vega-providers-bundle.json'), 'utf8'));
  assert.equal(bundle.providers.length, 10, 'Expected 10 providers in local bundle');

  const requiredFiles = ['catalog', 'posts', 'meta', 'episodes', 'stream', 'settings'];
  const mockFetch = makeMockFetch();

  for (const p of manifest.providers) {
    const dir = path.join(ROOT, 'dist', p.value);
    const modules = {};
    for (const file of requiredFiles) {
      const code = fs.readFileSync(path.join(dir, `${file}.js`), 'utf8');
      assert.ok(code.length > 0 && code.length <= 2_000_000, `${p.value}/${file}.js size invalid`);
      validateVersionHeader(code, p.value, p.version, file);
      modules[file] = code;
    }

    // Verify local bundle matches dist files
    const bEntry = bundle.providers.find((x) => x.value === p.value);
    assert.ok(bEntry && bEntry.modules, `Bundle missing modules for ${p.value}`);
    for (const file of requiredFiles) {
      assert.equal(bEntry.modules[file], modules[file], `Bundle mismatch for ${p.value}/${file}`);
    }

    // 1. catalog.js
    const cat = await invokeInVegaSandbox(modules.catalog, undefined, {}, mockFetch);
    assert.ok(Array.isArray(cat.catalog) && cat.catalog.length >= 4, `${p.value} catalog invalid`);
    assert.ok(Array.isArray(cat.genres) && cat.genres.length >= 4, `${p.value} genres invalid`);

    // 2. posts.js
    const posts = await invokeInVegaSandbox(modules.posts, 'getPosts', { filter: cat.catalog[0].filter, page: 1, providerValue: p.value }, mockFetch);
    assert.ok(Array.isArray(posts) && posts.length >= 1, `${p.value} getPosts empty`);
    assert.ok(posts[0].title && posts[0].link && posts[0].image, `${p.value} getPosts missing fields`);

    const search = await invokeInVegaSandbox(modules.posts, 'getSearchPosts', { searchQuery: 'Interstellar', page: 1, providerValue: p.value }, mockFetch);
    assert.ok(Array.isArray(search) && search.length >= 1, `${p.value} getSearchPosts empty`);

    const details = await invokeInVegaSandbox(modules.posts, 'getDetails', { link: search[0].link, providerValue: p.value }, mockFetch);
    assert.ok(details && details.title === 'Interstellar', `${p.value} getDetails failed`);

    // 3. meta.js (movie + series)
    const movieMeta = await invokeInVegaSandbox(modules.meta, 'getMeta', { link: JSON.stringify({ tmdbId: '157336', mediaType: 'movie' }), provider: p.value }, mockFetch);
    assert.equal(movieMeta.type, 'movie');
    assert.equal(movieMeta.imdbId, 'tt0816692');
    assert.ok(movieMeta.linkList[0].directLinks[0].link, `${p.value} movie meta missing directLink`);

    const tvMeta = await invokeInVegaSandbox(modules.meta, 'getMeta', { link: JSON.stringify({ tmdbId: '1396', mediaType: 'tv' }), provider: p.value }, mockFetch);
    assert.equal(tvMeta.type, 'series');
    assert.ok(tvMeta.linkList[0].episodesLink, `${p.value} tv meta missing episodesLink`);

    // 4. episodes.js
    const eps = await invokeInVegaSandbox(modules.episodes, 'getEpisodes', { url: tvMeta.linkList[0].episodesLink }, mockFetch);
    assert.ok(Array.isArray(eps) && eps.length === 2 && eps[0].episodeNumber === 1, `${p.value} episodes failed`);

    // 5. stream.js (loads & executes cleanly in strict isolated Vega sandbox, returns array)
    const streams = await invokeInVegaSandbox(modules.stream, 'getStream', { link: movieMeta.linkList[0].directLinks[0].link, type: 'movie' }, mockFetch);
    assert.ok(Array.isArray(streams), `${p.value} getStream did not return array`);

    // 6. settings.js
    const kvStore = createMockKv();
    const schema = await invokeInVegaSandbox(modules.settings, 'getSettingsSchema', { __kvStore: kvStore }, mockFetch);
    assert.ok(Array.isArray(schema) && schema.length >= 2, `${p.value} settings schema invalid`);
    await kvStore.set('tmdbApiKey', 'custom123456789');
    await invokeInVegaSandbox(modules.settings, 'onSettingsAction', { key: 'resetDefaults', __kvStore: kvStore }, mockFetch);
    assert.equal(await kvStore.get('tmdbApiKey'), undefined, `${p.value} settings reset failed`);

    console.log(`PASS ${p.value.padEnd(11)} | catalog=${cat.catalog.length} genres=${cat.genres.length} eps=${eps.length} stream=OK`);
  }

  console.log('\nAll 10 Vega providers passed strict sandbox contract validation.');
}

main().catch((err) => {
  console.error('SANDBOX TEST FAILED:', err);
  process.exit(1);
});

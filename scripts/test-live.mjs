import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

async function invoke(code, exportName, args = {}) {
  const exports = {};
  const module = { exports };
  const context = {
    axios: {},
    cheerio: {},
    Crypto: {},
    commonHeaders: {},
    getBaseUrl: async () => '',
    openWebView: async () => { throw new Error('openWebView unavailable'); },
    getCookies: async () => ({}),
    kvStore: {
      async get() { return undefined; },
      async set() {},
      async delete() { return false; },
      async keys() { return []; },
      async clear() {},
    },
  };
  const fn = new Function(
    'exports', 'module', 'require', 'console', 'Promise', 'setTimeout', 'clearTimeout',
    'setInterval', 'clearInterval', 'fetch', '__awaiter', 'providerGlobal',
    'globalThis', 'self', 'postMessage', 'XMLHttpRequest', 'WebSocket', 'EventSource',
    'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'importScripts',
    `"use strict";\n${code}`
  );
  fn(
    exports, module, () => ({}), console, Promise, setTimeout, clearTimeout,
    setInterval, clearInterval, globalThis.fetch, undefined, {},
    undefined, undefined, undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, undefined, undefined, undefined
  );
  return module.exports[exportName]({ ...args, signal: new AbortController().signal, providerContext: context });
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const targetFilter = process.argv.slice(2);
  const list = targetFilter.length
    ? manifest.providers.filter((p) => targetFilter.includes(p.value))
    : manifest.providers;

  for (const p of list) {
    const dir = path.join(ROOT, 'dist', p.value);
    const postsCode = fs.readFileSync(path.join(dir, 'posts.js'), 'utf8');
    const metaCode = fs.readFileSync(path.join(dir, 'meta.js'), 'utf8');
    const streamCode = fs.readFileSync(path.join(dir, 'stream.js'), 'utf8');

    const t0 = Date.now();
    try {
      const link = p.value === 'anifam'
        ? JSON.stringify({ tmdbId: '1429', mediaType: 'tv', title: 'Attack on Titan', season: 1, episode: 1, isAnime: true })
        : JSON.stringify({ tmdbId: '157336', mediaType: 'movie', title: 'Interstellar', year: 2014 });

      const search = await invoke(postsCode, 'getSearchPosts', { searchQuery: p.value === 'anifam' ? 'Attack on Titan' : 'Interstellar', page: 1, providerValue: p.value });
      const meta = await invoke(metaCode, 'getMeta', { link: search[0]?.link || link, provider: p.value });
      const streamLink = p.value === 'anifam' ? link : (meta.linkList?.[0]?.directLinks?.[0]?.link || link);
      const streams = await invoke(streamCode, 'getStream', { link: streamLink, type: p.value === 'anifam' ? 'series' : 'movie' });
      console.log(`[${p.value}] ${Date.now() - t0}ms | search=${search.length} | meta="${meta.title}" | streams=${streams.length}`);
      streams.slice(0, 2).forEach((s) => console.log(`   -> ${s.server} | ${s.type} | ${s.quality || 'auto'} | subs=${s.subtitles?.length || 0}`));
    } catch (err) {
      console.error(`[${p.value}] ERROR (${Date.now() - t0}ms):`, err.message);
    }
  }
}

main();

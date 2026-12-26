/**
 * End-to-end verifier for built Vega providers in dist/
 * Tests catalog -> getPosts -> getSearchPosts -> getMeta -> getEpisodes -> getStream
 * using the real compiled dist/*.js modules and injected ProviderContext.
 */
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const cheerio = require("cheerio");

const rootDir = path.join(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));

function makeKvStore() {
  const map = new Map();
  return {
    get: async (k) => map.get(k),
    set: async (k, v) => { map.set(k, v); },
    delete: async (k) => map.delete(k),
    keys: async () => Array.from(map.keys()),
    clear: async () => { map.clear(); },
  };
}

function makeContext() {
  return {
    axios,
    cheerio,
    commonHeaders: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
    kvStore: makeKvStore(),
    openWebView: async () => {
      throw new Error("openWebView not available in CLI test");
    },
    getCookies: async () => ({}),
  };
}

function checkNoTmdbInDist() {
  const distDir = path.join(rootDir, "dist");
  const bad = [];
  const patterns = [
    /api\.themoviedb\.org/i,
    /db\.wecollege\.net/i,
    /439c478a771f35c05022f9feabcca01c/i,
    /1865f43a0549ca50d341dd9ab8b29f49/i,
    /6dc830f9624b43261325bed3bf7d0dfa/i,
    /5f39fd16e987a9e3fce30d55cf09b438/i,
    /TMDB_API_KEY/i,
  ];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith(".js")) {
        const txt = fs.readFileSync(full, "utf8");
        for (const p of patterns) {
          if (p.test(txt)) bad.push(`${path.relative(rootDir, full)} matched ${p}`);
        }
        if (!txt.startsWith("// @vega-provider ")) {
          bad.push(`${path.relative(rootDir, full)} missing @vega-provider header`);
        }
      }
    }
  }
  walk(distDir);
  return bad;
}

const SEARCH_QUERIES = {
  castle: "Interstellar",
  net77: "Stranger",
  moviebox: "Dune",
  anifam: "Naruto",
  histream: "Interstellar",
  p111477: "Interstellar",
  vega: "Interstellar",
  drive: "Interstellar",
  "4khdhub": "Interstellar",
  moviezwap: "Interstellar",
  gokuHD: "Naruto",
  autoEmbed: "Interstellar",
  dramacool: "Squid Game",
  kissKh: "Squid Game",
  rareanimes: "Naruto",
  animesalt: "Naruto",
  animeworld: "Naruto",
  anikoto: "Naruto",
  kickAssAnime: "Naruto",
  aniDream: "Naruto",
  piratexplay: "Naruto",
  kartoons2: "Shinchan",
  internetArchive: "night of the living dead",
  youtube: "music",
  torrentio: "Interstellar",
  animesub: "Naruto",
  liveTv: "",
};

const withTimeout = (p, ms, label) =>
  Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout after ${ms}ms (${label})`)), ms)),
  ]);

async function verifyProvider(entry) {
  const value = entry.value;
  const distDir = path.join(rootDir, "dist", value);
  const ctx = makeContext();
  const ac = new AbortController();

  console.log(`\n==================== ${entry.display_name} (${value}) ====================`);
  const catMod = require(path.join(distDir, "catalog.js"));
  const postsMod = require(path.join(distDir, "posts.js"));
  const metaMod = require(path.join(distDir, "meta.js"));
  const streamMod = require(path.join(distDir, "stream.js"));
  const epPath = path.join(distDir, "episodes.js");
  const epMod = fs.existsSync(epPath) ? require(epPath) : null;

  const catalog = typeof catMod.catalog === "function"
    ? await withTimeout(catMod.catalog({ providerContext: ctx }), 10000, "catalog")
    : (catMod.catalog || []);
  console.log(`catalog: ${catalog.length} rows, genres: ${(catMod.genres || []).length}`);

  let ok = true;
  // 1. getPosts
  const posts = await withTimeout(postsMod.getPosts({
    filter: catalog[0].filter,
    page: 1,
    providerValue: value,
    signal: ac.signal,
    providerContext: ctx,
  }), 15000, "getPosts");
  console.log(`getPosts(${catalog[0].filter}): ${posts.length} items` + (posts[0] ? ` -> "${posts[0].title}"` : ""));
  if (posts.length === 0) ok = false;

  // 2. getSearchPosts
  const q = value in SEARCH_QUERIES ? SEARCH_QUERIES[value] : "Interstellar";
  const searchPosts = q
    ? await withTimeout(postsMod.getSearchPosts({
        searchQuery: q,
        page: 1,
        providerValue: value,
        signal: ac.signal,
        providerContext: ctx,
      }), 15000, "getSearchPosts")
    : [];
  if (q) {
    console.log(`getSearchPosts("${q}"): ${searchPosts.length} items` + (searchPosts[0] ? ` -> "${searchPosts[0].title}"` : ""));
    if (searchPosts.length === 0) ok = false;
  }

  // 3. getMeta on first search result (or first home post)
  const targetPost = searchPosts[0] || posts[0];
  if (!targetPost) return { value, ok: false, reason: "no posts" };

  const meta = await withTimeout(metaMod.getMeta({
    link: targetPost.link,
    provider: value,
    providerContext: ctx,
  }), 20000, "getMeta");
  console.log(`getMeta("${targetPost.title}"): type=${meta.type}, links=${meta.linkList?.length || 0}, imdb=${meta.imdbId || "-"}, isAnime=${Boolean(meta.isAnime)}`);
  if (!meta || !meta.title || !Array.isArray(meta.linkList) || meta.linkList.length === 0) {
    return { value, ok: false, reason: "empty meta linkList" };
  }

  // 4. getEpisodes (if needed)
  let streamLink = "";
  let streamType = meta.type;
  const firstGroup = meta.linkList[0];
  if (Array.isArray(firstGroup.directLinks) && firstGroup.directLinks.length > 0) {
    streamLink = firstGroup.directLinks[0].link;
    streamType = firstGroup.directLinks[0].type || meta.type;
  } else if (firstGroup.episodesLink && epMod) {
    const eps = await epMod.getEpisodes({
      url: firstGroup.episodesLink,
      providerContext: ctx,
    });
    console.log(`getEpisodes("${firstGroup.title}"): ${eps.length} eps` + (eps[0] ? ` -> "${eps[0].title}"` : ""));
    if (eps.length > 0) streamLink = eps[0].link;
  }

  if (!streamLink) {
    return { value, ok: false, reason: "no stream link resolved" };
  }

  // 5. getStream
  const streams = await streamMod.getStream({
    link: streamLink,
    type: streamType,
    signal: ac.signal,
    providerContext: ctx,
    isDownload: false,
  });
  console.log(
    `getStream: ${streams.length} stream(s)` +
      (streams[0] ? ` -> ${streams[0].server} | ${streams[0].type} | ${streams[0].quality}p | subs=${streams[0].subtitles?.length || 0}` : "")
  );
  if (streams.length === 0) ok = false;

  return { value, ok, streams: streams.length };
}

(async () => {
  const staticIssues = checkNoTmdbInDist();
  if (staticIssues.length > 0) {
    console.error("❌ STATIC CHECK FAILED:\n" + staticIssues.join("\n"));
    process.exit(1);
  }
  console.log("✅ Static check passed: ZERO TMDB URLs/keys in dist/, all @vega-provider headers present!");

  const filterArg = process.argv[2];
  const targets = filterArg ? manifest.filter((m) => m.value === filterArg) : manifest;
  const results = [];
  for (const entry of targets) {
    try {
      results.push(await verifyProvider(entry));
    } catch (err) {
      console.error(`❌ ${entry.value} threw:`, err.message);
      results.push({ value: entry.value, ok: false, reason: err.message });
    }
  }

  console.log("\n==================== SUMMARY ====================");
  let allOk = true;
  for (const r of results) {
    console.log(`${r.ok ? "✅" : "❌"} ${r.value}: ${r.ok ? `${r.streams} streams` : r.reason || "failed"}`);
    if (!r.ok) allOk = false;
  }
  if (!allOk) process.exit(1);
})();

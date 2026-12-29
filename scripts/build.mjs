import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDERS, REPO_NAME } from '../src/providers.config.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SOURCE_PROVIDERS_DIR = path.resolve(ROOT, '..', 'providers');
const VENDOR_DIR = path.join(ROOT, 'vendor');
const DIST_DIR = path.join(ROOT, 'dist');
const SHARED_DIR = path.join(ROOT, 'src', 'shared');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function versionHeader(value, version) {
  return `// @vega-provider ${value}\n// @vega-version ${version}\n`;
}

function syncAndPatchVendor(provider) {
  ensureDir(VENDOR_DIR);
  const srcPath = path.join(SOURCE_PROVIDERS_DIR, provider.sourceFile);
  const vendorPath = path.join(VENDOR_DIR, provider.sourceFile);
  let code;
  if (fs.existsSync(srcPath)) {
    code = fs.readFileSync(srcPath, 'utf8');
    // Normalize 111477's blocking webOS spin-wait retry prelude to async setTimeout for Vega's Worker sandbox.
    if (provider.value === '111477') {
      code = code.replace(
        'function spin(ms) { var t = Date.now(); while (Date.now() - t < ms) {} }',
        'function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }'
      );
      code = code.replace(
        'if (r && r.status === 0 && tries < 4) { spin(PAUSES[tries - 1]); return attempt(); }',
        'if (r && r.status === 0 && tries < 4) { return delay(PAUSES[tries - 1]).then(attempt); }'
      );
      code = code.replace(
        'if (tries < 4) { spin(PAUSES[tries - 1]); return attempt(); }',
        'if (tries < 4) { return delay(PAUSES[tries - 1]).then(attempt); }'
      );
      code = code.replace(
        'if (typeof globalThis !== "undefined") { try { globalThis.fetch = wrapped; } catch (e) {} }',
        '// Kept scoped inside Vega provider module'
      );
      if (/\bspin\s*\(/.test(code)) {
        throw new Error('Failed to replace blocking spin() in 11147710.js');
      }
    }
    fs.writeFileSync(vendorPath, code, 'utf8');
  } else if (fs.existsSync(vendorPath)) {
    code = fs.readFileSync(vendorPath, 'utf8');
  } else {
    throw new Error(`Missing source file for ${provider.value}: ${srcPath} and ${vendorPath}`);
  }
  return code;
}

function buildCatalogJs(provider) {
  return (
    versionHeader(provider.value, provider.version) +
    `var catalog = ${JSON.stringify(provider.catalog, null, 2)};\n\n` +
    `var genres = ${JSON.stringify(provider.genres, null, 2)};\n\n` +
    `module.exports = { catalog: catalog, genres: genres };\n`
  );
}

function buildHelperWithConfig(template, provider) {
  return template
    .replaceAll('__DEFAULT_MEDIA_TYPE__', JSON.stringify(provider.defaultMediaType))
    .replaceAll('__SEARCH_MODE__', JSON.stringify(provider.searchMode))
    .replaceAll('__PROVIDER_SHORT_NAME__', JSON.stringify(provider.shortName));
}

function buildPostsJs(provider, catalogHelper) {
  return (
    versionHeader(provider.value, provider.version) +
    buildHelperWithConfig(catalogHelper, provider) +
    `\nmodule.exports = { getPosts: getPosts, getSearchPosts: getSearchPosts, getDetails: getDetails };\n`
  );
}

function buildMetaJs(provider, catalogHelper) {
  return (
    versionHeader(provider.value, provider.version) +
    buildHelperWithConfig(catalogHelper, provider) +
    `\nmodule.exports = { getMeta: getMeta };\n`
  );
}

function buildEpisodesJs(provider, catalogHelper) {
  return (
    versionHeader(provider.value, provider.version) +
    buildHelperWithConfig(catalogHelper, provider) +
    `\nmodule.exports = { getEpisodes: getEpisodes };\n`
  );
}

function buildSettingsJs(provider, settingsHelper) {
  return versionHeader(provider.value, provider.version) + settingsHelper;
}

function buildStreamJs(provider, vendorCode, streamAdapter) {
  const adapterCode = buildHelperWithConfig(streamAdapter, provider).replace(
    '__NUVIO_GET_STREAMS__',
    '__nuvioApi.getStreams'
  );
  return (
    versionHeader(provider.value, provider.version) +
    `var __nuvioModule = { exports: {} };\n` +
    `var __safeAtob = (typeof atob === 'function') ? atob : function (input) {\n` +
    `  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';\n` +
    `  var str = String(input || '').replace(/=+$/, ''), out = '';\n` +
    `  if (str.length % 4 === 1) return '';\n` +
    `  for (var bc = 0, bs = 0, buf, i = 0; (buf = str.charAt(i++)); ~buf && (bs = bc % 4 ? bs * 64 + buf : buf, bc++ % 4) ? (out += String.fromCharCode(255 & bs >> (-2 * bc & 6))) : 0) { buf = chars.indexOf(buf); }\n` +
    `  return out;\n` +
    `};\n` +
    `var __safeBtoa = (typeof btoa === 'function') ? btoa : function (input) {\n` +
    `  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';\n` +
    `  var str = String(input || ''), out = '';\n` +
    `  for (var blk = 0, cc, i = 0, map = chars; str.charAt(i | 0) || (map = '=', i % 1); out += map.charAt(63 & blk >> 8 - i % 1 * 8)) {\n` +
    `    cc = str.charCodeAt(i += 3 / 4); if (cc > 0xFF) return ''; blk = blk << 8 | cc;\n` +
    `  }\n` +
    `  return out;\n` +
    `};\n` +
    `(function (module, exports, fetch, atob, btoa, window, self, globalThis, global, require) {\n` +
    vendorCode +
    `\n})(__nuvioModule, __nuvioModule.exports, fetch, __safeAtob, __safeBtoa, undefined, undefined, undefined, undefined, function () { return {}; });\n\n` +
    `var __nuvioApi = __nuvioModule.exports || {};\n\n` +
    adapterCode +
    `\nmodule.exports = { getStream: getStream };\n`
  );
}

function main() {
  const catalogHelper = fs.readFileSync(path.join(SHARED_DIR, 'catalog-helper.js'), 'utf8');
  const streamAdapter = fs.readFileSync(path.join(SHARED_DIR, 'stream-adapter.js'), 'utf8');
  const settingsHelper = fs.readFileSync(path.join(SHARED_DIR, 'settings-helper.js'), 'utf8');

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  ensureDir(DIST_DIR);

  const manifestProviders = [];
  const bundleProviders = [];

  for (const provider of PROVIDERS) {
    const outDir = path.join(DIST_DIR, provider.value);
    ensureDir(outDir);

    const vendorCode = syncAndPatchVendor(provider);
    const files = {
      catalog: buildCatalogJs(provider),
      posts: buildPostsJs(provider, catalogHelper),
      meta: buildMetaJs(provider, catalogHelper),
      episodes: buildEpisodesJs(provider, catalogHelper),
      stream: buildStreamJs(provider, vendorCode, streamAdapter),
      settings: buildSettingsJs(provider, settingsHelper),
    };

    for (const [name, content] of Object.entries(files)) {
      const bytes = Buffer.byteLength(content, 'utf8');
      if (bytes > 2_000_000) {
        throw new Error(`${provider.value}/${name}.js exceeds Vega 2MB limit (${bytes} bytes)`);
      }
      fs.writeFileSync(path.join(outDir, `${name}.js`), content, 'utf8');
    }

    const entry = {
      value: provider.value,
      display_name: provider.display_name,
      version: provider.version,
      icon: provider.icon,
      type: provider.type,
      disabled: false,
      hasSettings: true,
      capabilities: provider.capabilities,
    };
    manifestProviders.push(entry);
    bundleProviders.push({
      ...entry,
      modules: files,
    });

    console.log(
      `Built ${provider.value.padEnd(11)} v${provider.version.padEnd(6)} | stream=${Math.round(
        Buffer.byteLength(files.stream, 'utf8') / 1024
      )}KB | posts=${Math.round(Buffer.byteLength(files.posts, 'utf8') / 1024)}KB`
    );
  }

  const manifest = {
    name: REPO_NAME,
    providers: manifestProviders,
  };
  fs.writeFileSync(path.join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  const localBundle = {
    name: REPO_NAME,
    providers: bundleProviders,
  };
  const bundleJson = JSON.stringify(localBundle);
  fs.writeFileSync(path.join(ROOT, 'vega-providers-bundle.json'), bundleJson, 'utf8');

  console.log(`\nManifest written with ${manifestProviders.length} providers.`);
  console.log(`Local bundle size: ${(Buffer.byteLength(bundleJson, 'utf8') / 1024).toFixed(1)} KB`);
}

main();

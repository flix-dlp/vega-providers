# All-in-One Vega Providers

All 10 providers from **All-in-One-Nuvio** ported to the **Vega App** extension format (`manifest.json` + `dist/<id>/{catalog,posts,meta,episodes,stream,settings}.js` + local import bundle `vega-providers-bundle.json`).

## Included Providers

| Provider | Value | Type | Version |
| :--- | :--- | :--- | :--- |
| Castle VIP Streams | `castle` | `india` | `2.2.0` |
| NetMirror (Net77) | `net77` | `global` | `2.1.0` |
| Bingr Multi-Source | `bingr` | `global` | `2.1.0` |
| MovieBox Streams | `moviebox` | `global` | `2.2.4` |
| AniFam Anime | `anifam` | `anime` | `2.1.0` |
| RiveStream Multi | `rivestream` | `global` | `2.1.0` |
| Streamrip Direct | `streamrip` | `global` | `2.1.0` |
| Vidbox Multi-Source | `vidbox` | `india` | `2.1.0` |
| HiStream Direct & Hindi | `histream` | `india` | `2.1.0` |
| 111477 Direct (.mkv) | `111477` | `english` | `1.0.10` |

## Add to Vega App (Copy-Paste URLs)

Open **Vega** → **Settings** → **Extensions** → **Add Source**, and paste any one of these:

- **GitHub Short Name:**
  ```text
  flix-dlp
  ```
- **GitHub Repository URL:**
  ```text
  https://github.com/flix-dlp/vega-providers
  ```
- **Direct `manifest.json` Raw URL:**
  ```text
  https://raw.githubusercontent.com/flix-dlp/vega-providers/main/manifest.json
  ```
- **Direct `manifest.json` Raw URL (`refs/heads/main`):**
  ```text
  https://raw.githubusercontent.com/flix-dlp/vega-providers/refs/heads/main/manifest.json
  ```
- **Local JSON Bundle Import URL** (download and import via Vega's local JSON import):
  ```text
  https://raw.githubusercontent.com/flix-dlp/vega-providers/main/vega-providers-bundle.json
  ```

## Build & Verify

```bash
npm run build
npm test
npm run test:live
```

## Notes

- Works out of the box with zero configuration using the TMDB proxy (`db.wecollege.net`), TMDB direct fallback, and Cinemeta fallback.
- Optional **Settings** (`settings.js`) let users supply a custom TMDB v3 API key or change metadata language (`en-US`, `hi-IN`, `ta-IN`, `te-IN`, `ja-JP`).
- All module files include `@vega-provider` / `@vega-version` headers matching `manifest.json`.
- `vendor/11147710.js` replaces the webOS blocking spin-wait retry prelude with an async `setTimeout` retry wrapper so it never blocks Vega's sandbox Worker.

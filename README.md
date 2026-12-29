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

## Add to Vega App

1. Open **Vega** → **Settings** → **Extensions** → **Add Source**.
2. Enter your GitHub username (if the repo is named `vega-providers`) **or** the full repository URL:
   ```text
   https://github.com/<USERNAME>/<REPO>
   ```
3. Or import `vega-providers-bundle.json` directly using Vega's local JSON bundle import.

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

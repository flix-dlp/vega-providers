# Vega Providers (Zero-TMDB)

Converted from **All-in-One-Nuvio** for the **Vega App** — **100% bina TMDB ke** (zero TMDB API calls, zero TMDB keys).

## Included Providers

| Provider | Folder / ID | Features |
| :--- | :--- | :--- |
| **Castle VIP** | `castle` | Native home catalog (Movies, WebSeries, Bollywood, Tollywood, Marvel, Fantasy, Horror, Reality), search, metadata, multi-audio HLS/MP4 & subtitles (pure-JS AES-128-CBC decrypt). |
| **NetMirror (Net77)** | `net77` | Netflix, Prime Video & Hotstar native catalogs (`main.php`), search, metadata, paginated episodes & multi-audio HLS master playlists with VTT subtitles. |
| **MovieBox** | `moviebox` | Native `tab-operating` & `ranking-list` catalogs (Trending, Cinema, Bollywood, South Indian, Hollywood, Anime, K-Drama, C-Drama), search, multi-dub MP4/DASH streams & subtitles. |
| **AniFam Anime** | `anifam` | Native anime home catalog, 66 genres, browse/filter, search, metadata, episodes & Sub/Dub/Hardsub multi-audio HLS streams with subtitles. |
| **HiStream Direct** | `histream` | Native Hollywood, Bollywood, Netflix, Prime Video, JioHotstar, Anime, K-Drama & MX Player catalogs, search, R2 direct MKV/MP4 playback & downloads. |
| **111477 Direct** | `p111477` | Uses Stremio **Cinemeta** (IMDb-based, zero TMDB) for catalog/genres/search/meta/episodes and `st.111477.xyz` directly via IMDb `tt...` IDs for MKV/MP4 streams. |

## Build & Local Test

```bash
npm install
npm run build
npm test
```

## Use in Vega App

1. **Via GitHub:** Push this `vega-providers/` directory as the root of a GitHub repo named `vega-providers` (including `manifest.json` and `dist/`). In Vega App open **Settings → Provider Manager → Add Provider Source** and enter your GitHub username (or full repo URL).
2. **Local Test Server:** Run `npm run dev` and add `http://localhost:3001` (desktop) or `http://<your-lan-ip>:3001` (phone on same Wi-Fi) in Vega App.

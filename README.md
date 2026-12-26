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
| **VMovies (Vegamovies)** | `vega` | Dual-Audio Hindi/English 480p–2160p MKV via HubCloud/R2/Pixeldrain/VegaDrive. |
| **MoviesDrive** | `drive` | Dual-Audio Hindi/English 480p–2160p MKV via HubCloud/CF Worker/GDFlix. |
| **4khdHub** | `4khdhub` | 4K/1080p/720p Multi-Audio MKV via HubCloud/CF Worker. |
| **MoviezWap** | `moviezwap` | Telugu, Tamil, Hindi & South Indian MP4 direct downloads. |
| **GokuHD** | `gokuHD` | Multi-Audio movies, series & anime MKV via CF R2/Gofile/Pixeldrain. |
| **MultiStream (AutoEmbed)** | `autoEmbed` | Multi-source movies & series (Cinejoy, Movy, Vidstuck, 111477). |
| **DramaCool** | `dramacool` | K-Drama & Asian drama adaptive HLS streams. |
| **KissKh** | `kissKh` | K-Drama, Asian drama & anime 1080p MP4/HLS streams with subtitles. |
| **Rareanimes** | `rareanimes` | Hindi-dubbed anime series & movies MKV via Cloudflare R2. |
| **AnimeSalt** | `animesalt` | Hindi & Multi-Audio anime HLS streams (Abbasy/Zypter/FlixCloud). |
| **AnimeWorld** | `animeworld` | Hindi & Multi-Audio anime HLS streams. |
| **Anikoto** | `anikoto` | Sub & Dub anime HLS streams with skip timings. |
| **KickAssAnime** | `kickAssAnime` | Sub & Dub anime adaptive HLS streams with subtitles. |
| **AniDream** | `aniDream` | Sub & Dub anime HLS streams via FlixCloud with chapters/skip. |
| **PirateXPlay** | `piratexplay` | Hindi & Multi-Audio anime HLS streams. |
| **Kartoons2** | `kartoons2` | Hindi cartoons & anime MP4 streams (Orangestream/Toonix). |
| **Internet Archive** | `internetArchive` | Public domain & open-licensed movies/TV MP4 streams with subtitles. |
| **YouTube** | `youtube` | YouTube HLS video & live streams. |
| **Torrentio** | `torrentio` | Stremio Torrentio magnet streams. |
| **AnimeSub+** | `animesub` | Anime torrent streams with Cinemeta & AniSkip metadata. |
| **Live TV** | `liveTv` | Live TV HLS channel playlists. |

## Build & Local Test

```bash
npm install
npm run build
npm test
```

## Use in Vega App

1. **Via GitHub:** Push this `vega-providers/` directory as the root of a GitHub repo named `vega-providers` (including `manifest.json` and `dist/`). In Vega App open **Settings → Provider Manager → Add Provider Source** and enter your GitHub username (or full repo URL).
2. **Local Test Server:** Run `npm run dev` and add `http://localhost:3001` (desktop) or `http://<your-lan-ip>:3001` (phone on same Wi-Fi) in Vega App.

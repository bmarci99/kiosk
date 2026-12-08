# Kiosk

A calm daily news reader for English, Hungarian and German news, plus AI writing and YouTube explainers.
Installable as an app on phones and desktops (PWA). Hosted on GitHub Pages.

## How it works

- `scripts/fetch_news.py` reads the RSS/Atom feeds in `scripts/sources.json` and writes `data/news.json`.
  Python standard library only.
- `.github/workflows/update-news.yml` runs that script every 30 minutes and commits the new `data/news.json`.
- The app (`index.html`, `css/app.css`, `js/app.js`) loads `data/news.json`. Settings, saved stories and
  reading history stay in the browser's localStorage.
- `sw.js` keeps the app working offline with the last news it loaded.

## Run locally

```sh
python3 scripts/fetch_news.py      # refresh the news
python3 -m http.server 8000        # then open http://localhost:8000
```

## Add or remove a source

Edit `scripts/sources.json`. Fields:

| field | meaning |
| --- | --- |
| `id` | unique key |
| `name` | publisher name shown in the app; feeds with the same name are toggled together in Settings |
| `lang` | `en`, `hu` or `de` |
| `color` | brand colour for the little source marker |
| `url` | the RSS or Atom feed |
| `topic` | force every item into one topic (`ai`, `world`, `politics`, `business`, `tech`, `science`, `sport`, `culture`) |
| `default_topic` | topic when the URL section doesn't say |
| `kind` | `video` for YouTube channel feeds (`https://www.youtube.com/feeds/videos.xml?channel_id=…`) |
| `max_age_hours` | how long items stay (default 72) |
| `require_ai` | keep only items that mention AI (for open tag feeds such as Medium) |

## Shipping app changes

After changing the app files, bump `VERSION` in `sw.js` so installed copies pick up the new version.

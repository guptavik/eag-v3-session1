# Anthropic News — Chrome Extension

A Chrome extension that aggregates Claude AI & Anthropic news, releases, and community discussion from multiple sources into a single feed.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue) ![No build step](https://img.shields.io/badge/build-none-green)

## Sources

| Source | Type | Feed |
|---|---|---|
| Anthropic Blog | News | RSS |
| Google News | News | RSS (filtered: "Anthropic Claude") |
| r/ClaudeAI | Discussion | Reddit JSON API |
| r/Anthropic | Discussion | Reddit JSON API |
| Hacker News | Discussion | Algolia search API |
| GitHub: `claude-code` | Releases | GitHub Releases API |
| GitHub: `anthropic-sdk-python` | Releases | GitHub Releases API |
| GitHub: `anthropic-sdk-typescript` | Releases | GitHub Releases API |
| YouTube (Anthropic) | Video | Atom feed |

## Installation

### 1. Generate icons

Open `create-icons.html` in Chrome. Click each download button and save the three PNGs (`icon16.png`, `icon48.png`, `icon128.png`) into the `icons/` folder.

Then add icon references back to `manifest.json`:

```json
"action": {
  "default_popup": "popup.html",
  "default_title": "Anthropic News",
  "default_icon": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
},
"icons": {
  "16": "icons/icon16.png",
  "48": "icons/icon48.png",
  "128": "icons/icon128.png"
}
```

### 2. Load in Chrome

1. Go to `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** → select this folder

The extension icon appears in your toolbar. Click it to open the news feed.

## How it works

- On install and every **30 minutes**, the background service worker fetches all sources in parallel and caches up to 150 items (sorted newest-first) in `chrome.storage.local`.
- The popup reads from cache instantly. If the cache is older than 30 minutes it triggers a silent background refresh.
- The action badge shows the count of items published in the last 24 hours.
- Each source fails independently — a broken feed does not affect the others.

## Adding a source

1. Add a fetcher object to the `SOURCES` array in `background.js`:

```js
{
  id: 'mysource',
  fetch: async () => {
    const r = await fetch('https://example.com/feed.rss');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseXMLFeed(await r.text()).map(item => ({
      ...item,
      source:      'mysource',
      sourceLabel: 'My Source',
      category:    'news',
      id:          `ms_${simpleHash(item.url)}`,
    }));
  }
}
```

2. Add the domain to `host_permissions` in `manifest.json`.

3. Add a color and label to `SOURCE_META` in `popup.js`:

```js
mysource: { color: '#123456', label: 'My Source' },
```

4. Add a filter button in `popup.html`:

```html
<button class="filter-btn" data-filter="mysource">My Source</button>
```

## File structure

```
claude-news-extension/
├── manifest.json       # MV3 extension manifest
├── background.js       # Service worker: fetching, caching, badge updates
├── popup.html          # Popup UI shell
├── popup.js            # Popup logic: render, filter, refresh
├── styles.css          # Dark theme styles
├── create-icons.html   # Open in browser to generate PNG icons
└── icons/              # icon16.png, icon48.png, icon128.png (after generation)
```

# Anthropic News — Chrome Extension

A Chrome extension that aggregates Claude AI & Anthropic news, releases, and community discussion from multiple sources into a single feed.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue) ![No build step](https://img.shields.io/badge/build-none-green)

## Demo

▶️ [Watch the walkthrough on YouTube](https://youtu.be/ZyKKGeGEfKE)

## Sources

| Source | Type | Feed |
|---|---|---|
| Anthropic Blog | News | RSS (`/rss.xml`) |
| Google News | News | RSS (query: "Anthropic Claude") |
| r/ClaudeAI | Discussion | Reddit JSON API |
| r/Anthropic | Discussion | Reddit JSON API |
| Hacker News | Discussion | Algolia search API |
| GitHub: `claude-code` | Release | GitHub Releases API |
| GitHub: `anthropic-sdk-python` | Release | GitHub Releases API |
| GitHub: `anthropic-sdk-typescript` | Release | GitHub Releases API |

> **Default state:** Reddit is disabled on a fresh install. Enable it via the ⚙️ Settings panel in the popup.

## Installation

### 1. Generate icons

Open `create-icons.html` in Chrome. Click each download button and save the three PNGs (`icon16.png`, `icon48.png`, `icon128.png`) into the `icons/` folder.

Then add icon references to `manifest.json`:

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

The extension icon appears in the toolbar. Click it to open the news feed.

## How it works

- On install and every **30 minutes**, the background service worker fetches all enabled sources in parallel and caches up to 150 items (sorted newest-first) in `chrome.storage.local`.
- The popup reads from cache instantly. If the cache is older than 30 minutes it triggers a silent background refresh.
- The action badge shows the count of items published in the last 24 hours.
- Each source fails **independently** — a broken feed does not affect the others.
- Per-source fetch errors are stored in the cache (`sourceErrors` field) and shown in the ⚙️ Settings panel with ✓ / ✗ indicators, making it easy to spot which sources are down.

## Settings panel

Click the **⚙️** icon in the header to open the settings panel. Each source row shows:

| Indicator | Meaning |
|-----------|---------|
| `✓` green | Successfully fetched items |
| `✗` red + message | Fetch failed — hover for the full error |
| `— 0 items` yellow | Connected but returned no results |

Uncheck a source to disable it. The preference is persisted in `chrome.storage.local` and respected by both the popup renderer and the background fetcher.

## Debugging fetch failures

1. Go to `chrome://extensions` → find the extension → click **"Service worker"**.
2. In the DevTools console, every refresh logs one line per source:
   ```
   [Claude News] "github_claudecode" → 10 items
   [Claude News] "reddit_claudeai" failed: HTTP 429
   ```
3. The settings panel also surfaces the same errors without needing DevTools.

## Adding a source

Four files must be touched:

1. **`background.js`** — add a fetcher to the `SOURCES` array:

```js
{
  id: 'mysource',          // unique fetcher id
  source: 'mysource',      // must match SOURCE_META key in popup.js
  fetch: async () => {
    const r = await fetch('https://example.com/feed.rss');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseXMLFeed(await r.text()).map(item => ({
      ...item,
      source:      'mysource',
      sourceLabel: 'My Source',
      category:    'news',        // 'news' | 'discussion' | 'release'
      id:          `ms_${simpleHash(item.url)}`,
    }));
  }
}
```

2. **`manifest.json`** — add the domain to `host_permissions` and, if CORS headers need rewriting, add a rule to `rules.json`.

3. **`popup.js`** — add a color and label to `SOURCE_META`:

```js
mysource: { color: '#123456', label: 'My Source' },
```

4. **`popup.html`** — add a filter button inside `#filters`:

```html
<button class="filter-btn" data-filter="mysource">My Source</button>
```

## File structure

```
session-1/
├── manifest.json        # MV3 extension manifest + host_permissions
├── rules.json           # declarativeNetRequest CORS header rules
├── background.js        # Service worker: fetch, cache, badge, error tracking
├── popup.html           # Popup UI shell + filter tabs
├── popup.js             # Popup logic: render, filter, settings, diagnostics
├── styles.css           # Dark theme + source status indicator styles
├── create-icons.html    # Open in browser to generate PNG icons
└── icons/               # icon16.png, icon48.png, icon128.png (after generation)
```

## Known caveats

- **Anthropic RSS** — existence of `https://www.anthropic.com/rss.xml` is assumed; a 404 silently drops the source.
- **Reddit** — requests use `User-Agent: ClaudeNewsExtension/1.0`; Reddit may rate-limit (HTTP 429) or block without OAuth. Disabled by default.
- **GitHub API** — unauthenticated limit is 60 req/hr per IP; three repos × one call per 30 min is well within limits.
- **Google News RSS** — may return CORS errors or redirect to a consent page depending on region.
- **Icons** — `icons/` is not committed; the manifest ships without icon paths until they are generated and wired in manually.

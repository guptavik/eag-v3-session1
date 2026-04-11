# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Loading in Chrome

1. Open `create-icons.html` in a browser, download the three PNGs (`icon16.png`, `icon48.png`, `icon128.png`) into `icons/`, then wire them into `manifest.json` under both `"action"` and `"icons"` keys (see `README.md` for the snippet).
2. Open `chrome://extensions`, enable **Developer mode**
3. Click **Load unpacked** → select this folder

After any code change, click the **↺ refresh** icon on the extension card in `chrome://extensions` to reload it.

## Architecture

**Manifest V3** extension with two entry points:

- **`background.js`** — Service worker. Owns all network fetching. Runs on install, startup, and every 30 min via `chrome.alarms`. Stores a `news_cache` object in `chrome.storage.local`. Updates the action badge count. Responds to `{ type: 'refresh' }` messages from the popup.

- **`popup.js` + `popup.html`** — Reads directly from `chrome.storage.local` (instant render). If cache is older than 30 min, sends a `refresh` message to the background worker to silently update. The refresh button triggers an explicit refresh and awaits the response.

- **`rules.json`** — `declarativeNetRequest` rules that rewrite CORS response headers for sources that block cross-origin fetches (Google News, Anthropic, Reddit, HN, GitHub). Referenced by `manifest.json` under `declarative_net_request`.

No bundler, no build step — plain ES5-compatible JS loaded via `<script src="">`.

## Cache schema

The `news_cache` object stored in `chrome.storage.local`:

```js
{
  items: NewsItem[],        // deduplicated, sorted newest-first, capped at 150
  lastUpdated: number,      // Date.now() timestamp
  sourceErrors: {           // populated by background.js on each refresh
    [fetcherId: string]: string  // e.g. { reddit_claudeai: "HTTP 429" }
  }
}
```

`sourceErrors` is consumed by the settings panel in `popup.js` to show ✓ / ✗ indicators next to each source.

## Default disabled sources

On a **fresh install** (`details.reason === 'install'`), `background.js` seeds `disabled_sources: ['reddit']` in storage so Reddit is off by default. This only runs if no `disabled_sources` key exists yet (preserves user preferences on update/reload).

The `disabled_sources` array stores **source group names** (e.g. `'reddit'`, `'github'`), not individual fetcher IDs.

## Adding a source

Four files must be touched when adding a new source:

1. **`background.js`** — add a fetcher object to `SOURCES`. The `id` field must be unique (used as the `sourceErrors` key). The `source` field is the group name and must match a key in `SOURCE_META`.
2. **`popup.js`** — add a `{ color, label }` entry to `SOURCE_META` keyed by the `source` value.
3. **`popup.html`** — add a `<button class="filter-btn" data-filter="<source-key>">` inside `#filters`.
4. **`manifest.json`** — add the new domain to `host_permissions`.
5. *(if CORS rewriting needed)* **`rules.json`** — add a new rule to modify `access-control-allow-origin` and `cross-origin-resource-policy` response headers for the new domain.

A `NewsItem` must have: `id`, `title`, `url`, `description`, `publishedAt` (ISO string), `source` (key into `SOURCE_META`), `sourceLabel`, `category` (`'news'` | `'discussion'` | `'release'`).

The `source` field on each item maps to a single `SOURCE_META` entry even when two fetchers share the same logical source (e.g. `reddit_claudeai` and `reddit_anthropic` both emit `source: 'reddit'`).

## Debugging sources

- Open `chrome://extensions` → click **"Service worker"** → DevTools console.
- Each refresh logs one line per fetcher: `[Claude News] "github_claudecode" → 10 items` or `[Claude News] "reddit_claudeai" failed: HTTP 429`.
- The ⚙️ settings panel in the popup also shows live ✓ / ✗ / `— 0 items` status for each source group without needing DevTools.

## XML parsing

`background.js` includes a lightweight regex-based RSS/Atom parser (`parseXMLFeed`) because `DOMParser` is unavailable in service workers. It handles CDATA sections and both RSS 2.0 (`<item>`) and Atom (`<entry>`) formats.

## Security notes in popup.js

- `esc()` — HTML-escapes all user-facing strings before injecting into `innerHTML`.
- `safeURL()` — only allows `http:`/`https:` URLs before passing to `chrome.tabs.create`. Links use `data-url` attributes and a delegated click handler rather than `target="_blank"` (unreliable in MV3 popups).

## Known caveats

- **Anthropic RSS** (`https://www.anthropic.com/rss.xml`) — existence is assumed; if the feed 404s the source silently drops.
- **Reddit** — requests use `User-Agent: ClaudeNewsExtension/1.0`; Reddit may rate-limit (HTTP 429) or block without OAuth. Disabled by default on fresh install.
- **GitHub API** — unauthenticated limit is 60 req/hr per IP; three repos × one call per 30 min is well within limits.
- **Google News RSS** — may return CORS errors or redirect to a consent page depending on region; `rules.json` rule 1 attempts to fix this.
- **Icons** — `icons/` is not committed; the manifest ships without icon paths until they are generated and wired in manually.
- **Storage cleared on dev reload** — reloading the extension via `chrome://extensions` does **not** clear `chrome.storage.local`, but removing and re-adding the unpacked extension does. Re-adding triggers the `install` path and re-seeds `disabled_sources`.

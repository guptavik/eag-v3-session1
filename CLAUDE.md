# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Loading in Chrome

1. Open `create-icons.html` in a browser, download the three PNGs (`icon16.png`, `icon48.png`, `icon128.png`) into `icons/`, then wire them into `manifest.json` under both `"action"` and `"icons"` keys (see `README.md` for the snippet).
2. Open `chrome://extensions`, enable **Developer mode**
3. Click **Load unpacked** → select this folder

## Architecture

**Manifest V3** extension with two entry points:

- **`background.js`** — Service worker. Owns all network fetching. Runs on install, startup, and every 30 min via `chrome.alarms`. Stores a `news_cache` object in `chrome.storage.local`. Updates the action badge count. Responds to `{ type: 'refresh' }` messages from the popup.

- **`popup.js` + `popup.html`** — Reads directly from `chrome.storage.local` (instant render). If cache is older than 30 min, sends a `refresh` message to the background worker to silently update. The refresh button triggers an explicit refresh and awaits the response.

No bundler, no build step — plain ES5-compatible JS loaded via `<script src="">`.

## Adding a source

Four files must be touched when adding a new source:

1. **`background.js`** — add a fetcher to `SOURCES`. Also add the domain to `host_permissions` in `manifest.json`.
2. **`popup.js`** — add a `{ color, label }` entry to `SOURCE_META` keyed by the `source` value.
3. **`popup.html`** — add a `<button class="filter-btn" data-filter="<source-key>">` inside `#filters`.
4. *(optional)* **`manifest.json`** — add the new domain to `host_permissions` if it isn't already listed.

A `NewsItem` must have: `id`, `title`, `url`, `description`, `publishedAt` (ISO string), `source` (key into `SOURCE_META`), `sourceLabel`, `category` (`'news'` | `'discussion'` | `'release'` | `'video'`).

The `source` field on each item maps to a single `SOURCE_META` entry even when two fetchers share the same logical source (e.g. `reddit_claudeai` and `reddit_anthropic` both emit `source: 'reddit'`).

## XML parsing

`background.js` includes a lightweight regex-based RSS/Atom parser (`parseXMLFeed`) because `DOMParser` is unavailable in service workers. It handles CDATA sections and both RSS 2.0 (`<item>`) and Atom (`<entry>`) formats.

## Security notes in popup.js

- `esc()` — HTML-escapes all user-facing strings before injecting into `innerHTML`.
- `safeURL()` — only allows `http:`/`https:` URLs before passing to `chrome.tabs.create`. Links use `data-url` attributes and a delegated click handler rather than `target="_blank"` (unreliable in MV3 popups).

## Known caveats

- **Anthropic RSS** (`https://www.anthropic.com/rss.xml`) — existence is assumed; if the feed 404s the source silently drops.
- **YouTube channel ID** (`UCVmqdCLQFRy1BNLAL3jzm8w`) — verify at `youtube.com/@anthropic-ai` if videos don't appear.
- **Reddit** — requests use `User-Agent: ClaudeNewsExtension/1.0`; Reddit may rate-limit or block without auth.
- **GitHub API** — unauthenticated limit is 60 req/hr per IP; three repos × one call per 30 min is well within limits.
- **Icons** — `icons/` is not committed; the manifest ships without icon paths until they are generated and wired in manually.

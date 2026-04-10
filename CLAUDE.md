# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Loading in Chrome

1. Open `chrome://extensions`, enable **Developer mode**
2. Click **Load unpacked** → select this folder
3. Generate icons first: open `create-icons.html` in a browser and download the three PNGs into `icons/`

## Architecture

**Manifest V3** extension with two entry points:

- **`background.js`** — Service worker. Owns all network fetching. Runs on install, startup, and every 30 min via `chrome.alarms`. Stores a `news_cache` object in `chrome.storage.local`. Updates the action badge count. Responds to `{ type: 'refresh' }` messages from the popup.

- **`popup.js` + `popup.html`** — Reads directly from `chrome.storage.local` (instant render). If cache is older than 30 min, sends a `refresh` message to the background worker to silently update. The refresh button triggers an explicit refresh and awaits the response.

No bundler, no build step — plain ES5-compatible JS loaded via `<script src="">`.

## Adding / editing sources

All sources live in the `SOURCES` array in `background.js`. Each source is an object with:
```js
{ id: string, fetch: async () => NewsItem[] }
```

A `NewsItem` must have: `id`, `title`, `url`, `description`, `publishedAt` (ISO string), `source` (key into `SOURCE_META` in `popup.js`), `sourceLabel`.

The `SOURCE_META` map in `popup.js` controls the badge color and label for each `source` key — add an entry there when adding a new source.

## XML parsing

`background.js` includes a lightweight regex-based RSS/Atom parser (`parseXMLFeed`) because `DOMParser` is unavailable in service workers. It handles CDATA sections and both RSS 2.0 (`<item>`) and Atom (`<entry>`) formats.

## Known caveats

- **Anthropic RSS** (`https://www.anthropic.com/rss.xml`) — existence is assumed; if the feed 404s the source silently drops.
- **YouTube channel ID** (`UCVmqdCLQFRy1BNLAL3jzm8w`) — verify at `youtube.com/@anthropic-ai` if videos don't appear.
- **Reddit** — requests use `User-Agent: ClaudeNewsExtension/1.0`; Reddit may rate-limit or block without auth.
- **GitHub API** — unauthenticated limit is 60 req/hr per IP; three repos × one call per 30 min is well within limits.

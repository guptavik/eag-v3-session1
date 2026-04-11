const CACHE_KEY = 'news_cache';
const CACHE_DURATION_MS = 30 * 60 * 1000;

// ─── XML Parser (no DOMParser in service workers) ───────────────────────────

function xmlField(xml, tag) {
  const re = new RegExp(
    `<${tag}(?:\\s[^>]*)?>\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([^<]*))<\\/${tag}>`,
    'i'
  );
  const m = re.exec(xml);
  return m ? (m[1] || m[2] || '').trim() : '';
}

function xmlLink(xml) {
  const href = /<link(?:\s[^>]*)?href=["']([^"']+)["'][^>]*\/?>/i.exec(xml);
  if (href) return href[1];
  return xmlField(xml, 'link');
}

function parseXMLFeed(text) {
  const isAtom = /<feed[\s>]/i.test(text);
  const tag = isAtom ? 'entry' : 'item';
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const items = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const c = m[1];
    items.push({
      title:       xmlField(c, 'title'),
      url:         xmlLink(c),
      description: xmlField(c, 'description') || xmlField(c, 'summary') || xmlField(c, 'content'),
      publishedAt: xmlField(c, 'pubDate') || xmlField(c, 'published') || xmlField(c, 'updated'),
    });
  }
  return items.filter(i => i.title && i.url);
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) { h = Math.imul(31, h) + str.charCodeAt(i) | 0; }
  return Math.abs(h).toString(36);
}

// ─── Sources ─────────────────────────────────────────────────────────────────

const SOURCES = [
  {
    id: 'anthropic',
    source: 'anthropic',
    fetch: async () => {
      const r = await fetch('https://www.anthropic.com/rss.xml', {
        headers: { Accept: 'application/rss+xml,application/xml,text/xml' }
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parseXMLFeed(await r.text()).map(item => ({
        ...item,
        source: 'anthropic',
        sourceLabel: 'Anthropic',
        category: 'news',
        id: `anthropic_${simpleHash(item.url)}`,
      }));
    }
  },

  {
    id: 'reddit_claudeai',
    source: 'reddit',
    fetch: async () => {
      const r = await fetch('https://www.reddit.com/r/ClaudeAI/new.json?limit=25', {
        headers: { 'User-Agent': 'ClaudeNewsExtension/1.0' }
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { data } = await r.json();
      return data.children.map(({ data: p }) => ({
        title:       p.title,
        url:         `https://reddit.com${p.permalink}`,
        description: p.selftext?.slice(0, 200) || `${p.score} upvotes · ${p.num_comments} comments`,
        publishedAt: new Date(p.created_utc * 1000).toISOString(),
        source:      'reddit',
        sourceLabel: 'r/ClaudeAI',
        category:    'discussion',
        id:          `reddit_${p.id}`,
      }));
    }
  },

  {
    id: 'reddit_anthropic',
    source: 'reddit',
    fetch: async () => {
      const r = await fetch('https://www.reddit.com/r/Anthropic/new.json?limit=15', {
        headers: { 'User-Agent': 'ClaudeNewsExtension/1.0' }
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { data } = await r.json();
      return data.children.map(({ data: p }) => ({
        title:       p.title,
        url:         `https://reddit.com${p.permalink}`,
        description: p.selftext?.slice(0, 200) || `${p.score} upvotes · ${p.num_comments} comments`,
        publishedAt: new Date(p.created_utc * 1000).toISOString(),
        source:      'reddit',
        sourceLabel: 'r/Anthropic',
        category:    'discussion',
        id:          `reddit_ant_${p.id}`,
      }));
    }
  },

  {
    id: 'hackernews',
    source: 'hackernews',
    fetch: async () => {
      const q = encodeURIComponent('anthropic OR "claude ai" OR "claude 3" OR "claude 4" OR "claude code"');
      const r = await fetch(
        `https://hn.algolia.com/api/v1/search_by_date?query=${q}&tags=story&hitsPerPage=25`
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { hits } = await r.json();
      return hits.filter(h => h.title).map(h => ({
        title:       h.title,
        url:         h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        description: `${h.points ?? 0} pts · ${h.num_comments ?? 0} comments — news.ycombinator.com`,
        publishedAt: h.created_at,
        source:      'hackernews',
        sourceLabel: 'Hacker News',
        category:    'discussion',
        id:          `hn_${h.objectID}`,
        hnUrl:       `https://news.ycombinator.com/item?id=${h.objectID}`,
      }));
    }
  },

  {
    id: 'github_claudecode',
    source: 'github',
    fetch: async () => {
      const r = await fetch(
        'https://api.github.com/repos/anthropics/claude-code/releases?per_page=10',
        { headers: { Accept: 'application/vnd.github.v3+json' } }
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const releases = await r.json();
      return releases.map(rel => ({
        title:       `Claude Code ${rel.tag_name}`,
        url:         rel.html_url,
        description: rel.body?.replace(/##.*\n/g, '').trim().slice(0, 200) || 'New release',
        publishedAt: rel.published_at,
        source:      'github',
        sourceLabel: 'GitHub',
        category:    'release',
        id:          `gh_cc_${rel.id}`,
      }));
    }
  },

  {
    id: 'github_sdk_python',
    source: 'github',
    fetch: async () => {
      const r = await fetch(
        'https://api.github.com/repos/anthropics/anthropic-sdk-python/releases?per_page=8',
        { headers: { Accept: 'application/vnd.github.v3+json' } }
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const releases = await r.json();
      return releases.map(rel => ({
        title:       `anthropic-python ${rel.tag_name}`,
        url:         rel.html_url,
        description: rel.body?.replace(/##.*\n/g, '').trim().slice(0, 200) || 'New release',
        publishedAt: rel.published_at,
        source:      'github',
        sourceLabel: 'GitHub',
        category:    'release',
        id:          `gh_py_${rel.id}`,
      }));
    }
  },

  {
    id: 'github_sdk_ts',
    source: 'github',
    fetch: async () => {
      const r = await fetch(
        'https://api.github.com/repos/anthropics/anthropic-sdk-typescript/releases?per_page=8',
        { headers: { Accept: 'application/vnd.github.v3+json' } }
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const releases = await r.json();
      return releases.map(rel => ({
        title:       `anthropic-typescript ${rel.tag_name}`,
        url:         rel.html_url,
        description: rel.body?.replace(/##.*\n/g, '').trim().slice(0, 200) || 'New release',
        publishedAt: rel.published_at,
        source:      'github',
        sourceLabel: 'GitHub',
        category:    'release',
        id:          `gh_ts_${rel.id}`,
      }));
    }
  },

  {
    id: 'googlenews',
    source: 'googlenews',
    fetch: async () => {
      const q = encodeURIComponent('Anthropic Claude');
      const r = await fetch(
        `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parseXMLFeed(await r.text()).map(item => ({
        ...item,
        source:      'googlenews',
        sourceLabel: 'Google News',
        category:    'news',
        id:          `gn_${simpleHash(item.url)}`,
      }));
    }
  },

];

// ─── Core refresh logic ───────────────────────────────────────────────────────

async function refreshAllSources() {
  console.log('[Claude News] Refreshing…');

  const { disabled_sources: disabledArr = [] } = await chrome.storage.local.get('disabled_sources');
  const disabled = new Set(disabledArr);
  const active = SOURCES.filter(s => !disabled.has(s.source));

  const results = await Promise.allSettled(active.map(s => s.fetch()));
  const allItems = [];
  const sourceErrors = {}; // track errors per source id for diagnostics

  results.forEach((res, i) => {
    const src = active[i];
    if (res.status === 'fulfilled') {
      allItems.push(...res.value);
      console.log(`[Claude News] "${src.id}" → ${res.value.length} items`);
    } else {
      const msg = res.reason?.message ?? String(res.reason);
      console.warn(`[Claude News] Source "${src.id}" failed:`, msg);
      sourceErrors[src.id] = msg;
    }
  });

  // Deduplicate by id, sort newest first, cap at 150 items
  const seen = new Set();
  const items = allItems
    .filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0))
    .slice(0, 150);

  const cache = { items, lastUpdated: Date.now(), sourceErrors };
  await chrome.storage.local.set({ [CACHE_KEY]: cache });

  // Badge: count of items from the last 24 h
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const recentCount = items.filter(i => new Date(i.publishedAt) > cutoff).length;
  chrome.action.setBadgeText({ text: recentCount > 0 ? String(Math.min(recentCount, 99)) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#FF6B35' });

  console.log(`[Claude News] Cached ${items.length} items. Errors:`, sourceErrors);
  return cache;
}

// ─── Extension lifecycle ──────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener((details) => {
  chrome.alarms.create('refresh', { periodInMinutes: 30 });
  // On fresh install, disable Reddit by default (user can re-enable in settings)
  if (details.reason === 'install') {
    chrome.storage.local.get('disabled_sources', (data) => {
      if (!data.disabled_sources) {
        chrome.storage.local.set({ disabled_sources: ['reddit'] }, () => {
          refreshAllSources();
        });
      } else {
        refreshAllSources();
      }
    });
  } else {
    refreshAllSources();
  }
});

chrome.runtime.onStartup.addListener(() => {
  refreshAllSources();
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'refresh') refreshAllSources();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'refresh') {
    refreshAllSources()
      .then(cache => sendResponse({ ok: true, cache }))
      .catch(e   => sendResponse({ ok: false, error: e.message }));
    return true; // keep port open for async response
  }
});

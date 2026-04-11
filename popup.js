'use strict';

// ─── Config ──────────────────────────────────────────────────────────────────

const SOURCE_META = {
  anthropic:  { color: '#FF6B35', label: 'Anthropic' },
  reddit:     { color: '#FF4500', label: 'Reddit' },
  hackernews: { color: '#FF6600', label: 'HN' },
  github:     { color: '#7C3AED', label: 'GitHub' },
  googlenews: { color: '#4285F4', label: 'Google News' },
};

const CACHE_KEY     = 'news_cache';
const DISABLED_KEY  = 'disabled_sources';
const STALE_AFTER   = 30 * 60 * 1000; // 30 min

// ─── State ───────────────────────────────────────────────────────────────────

let allItems        = [];
let currentFilter   = 'all';
let disabledSources = new Set();
let sourceErrors    = {}; // { sourceId: errorMessage } from last fetch

// ─── Helpers ─────────────────────────────────────────────────────────────────

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeURL(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? url : null;
  } catch { return null; }
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (isNaN(diff) || diff < 0) return '';
  const m = Math.floor(diff / 60000);
  if (m < 1)  return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function lastUpdatedLabel(ts) {
  if (!ts) return '';
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1)  return 'just now';
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

// ─── Rendering ───────────────────────────────────────────────────────────────

function renderItem(item) {
  const meta  = SOURCE_META[item.source] ?? { color: '#888', label: item.source };
  const url   = safeURL(item.hnUrl || item.url);
  const desc  = (item.description || '').trim().slice(0, 180);

  return `
    <li class="news-item">
      <div class="item-meta">
        <span class="source-badge" style="background:${meta.color}">${esc(item.sourceLabel || meta.label)}</span>
        <span class="time-ago">${esc(timeAgo(item.publishedAt))}</span>
      </div>
      ${url
        ? `<a class="item-title" href="${esc(url)}" data-url="${esc(url)}">${esc(item.title)}</a>`
        : `<span class="item-title no-link">${esc(item.title)}</span>`
      }
      ${desc ? `<p class="item-desc">${esc(desc)}</p>` : ''}
    </li>`;
}

function renderItems() {
  const list  = document.getElementById('items-list');
  const empty = document.getElementById('empty');

  const filtered = (currentFilter === 'all'
    ? allItems
    : allItems.filter(i => i.source === currentFilter))
    .filter(i => !disabledSources.has(i.source));

  if (filtered.length === 0) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
  } else {
    list.innerHTML = filtered.map(renderItem).join('');
    empty.classList.add('hidden');
  }
}

function setLoading(on) {
  document.getElementById('loading').classList.toggle('hidden', !on);
  document.getElementById('items-list').style.display = on ? 'none' : '';
}

function setError(msg) {
  document.getElementById('error-msg').textContent = msg;
  document.getElementById('error').classList.remove('hidden');
  document.getElementById('items-list').style.display = 'none';
}

function clearError() {
  document.getElementById('error').classList.add('hidden');
  document.getElementById('items-list').style.display = '';
}

function setRefreshing(on) {
  const btn  = document.getElementById('refresh-btn');
  const icon = document.getElementById('refresh-icon');
  btn.disabled = on;
  icon.classList.toggle('spinning', on);
}

// ─── Data loading ─────────────────────────────────────────────────────────────

function getCache() {
  return new Promise(resolve => {
    chrome.storage.local.get(CACHE_KEY, data => resolve(data[CACHE_KEY] ?? null));
  });
}

function loadDisabledSources() {
  return new Promise(resolve => {
    chrome.storage.local.get(DISABLED_KEY, data => {
      disabledSources = new Set(data[DISABLED_KEY] ?? []);
      resolve();
    });
  });
}

function requestRefresh() {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: 'refresh' }, response => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (!response?.ok) return reject(new Error(response?.error ?? 'Unknown error'));
      resolve(response.cache);
    });
  });
}

function updateFilterVisibility() {
  const activeSources = new Set(allItems.map(i => i.source));
  document.querySelectorAll('.filter-btn[data-filter]').forEach(btn => {
    const f = btn.dataset.filter;
    if (f === 'all') return;
    const visible = activeSources.has(f) && !disabledSources.has(f);
    btn.style.display = visible ? '' : 'none';
    if (!visible && currentFilter === f) {
      currentFilter = 'all';
      document.querySelector('.filter-btn[data-filter="all"]').classList.add('active');
      btn.classList.remove('active');
    }
  });
}

function renderSettingsPanel() {
  const panel = document.getElementById('settings-panel');

  // Build a map: source group → list of fetcher IDs that had errors
  // sourceErrors keys are fetcher IDs like 'reddit_claudeai', 'github_claudecode', etc.
  // SOURCE_META keys are source group names like 'reddit', 'github'
  // We need to check if any fetcher for a group errored
  const groupErrors = {};
  Object.entries(sourceErrors).forEach(([fetcherId, msg]) => {
    // fetcher ids prefix with the group name (reddit_*, github_*, hackernews, googlenews, anthropic)
    const group = fetcherId.replace(/_.*$/, '');
    if (!groupErrors[group]) groupErrors[group] = [];
    groupErrors[group].push(msg);
  });

  panel.innerHTML = Object.entries(SOURCE_META).map(([key, meta]) => {
    const errors = groupErrors[key];
    const hasItems = allItems.some(i => i.source === key);
    const isDisabled = disabledSources.has(key);
    let statusHtml = '';
    if (!isDisabled) {
      if (hasItems) {
        statusHtml = `<span class="src-status src-ok" title="Fetching OK">✓</span>`;
      } else if (errors) {
        statusHtml = `<span class="src-status src-err" title="${esc(errors.join('; '))}">✗ ${esc(errors[0].slice(0, 40))}</span>`;
      } else {
        statusHtml = `<span class="src-status src-warn" title="No items returned">— 0 items</span>`;
      }
    }
    return `
    <label class="source-toggle-row">
      <input type="checkbox" class="source-checkbox" data-source="${esc(key)}"
             ${isDisabled ? '' : 'checked'}>
      <span class="source-badge" style="background:${meta.color}">${esc(meta.label)}</span>
      ${statusHtml}
    </label>`;
  }).join('');
}

function applyCache(cache) {
  allItems = cache?.items ?? [];
  sourceErrors = cache?.sourceErrors ?? {};
  updateFilterVisibility();
  renderItems();
  const ts = cache?.lastUpdated;
  document.getElementById('last-updated').textContent =
    ts ? `Updated ${lastUpdatedLabel(ts)}` : '';
  // Refresh settings panel if it's open so status indicators update
  const panel = document.getElementById('settings-panel');
  if (!panel.classList.contains('hidden')) renderSettingsPanel();
}

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  clearError();
  await loadDisabledSources();
  const cache = await getCache();

  if (cache?.items?.length) {
    applyCache(cache);
    // Silent background refresh if stale
    if (Date.now() - cache.lastUpdated > STALE_AFTER) {
      requestRefresh().then(applyCache).catch(() => {/* silent */});
    }
  } else {
    // First run — fetch now
    setLoading(true);
    try {
      const fresh = await requestRefresh();
      applyCache(fresh);
    } catch (e) {
      setError('Could not load news. Check your connection.');
    } finally {
      setLoading(false);
    }
  }
}

// ─── Event wiring ─────────────────────────────────────────────────────────────

// Filter tabs
document.getElementById('filters').addEventListener('click', e => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentFilter = btn.dataset.filter;
  renderItems();
});

// Refresh button
document.getElementById('refresh-btn').addEventListener('click', async () => {
  clearError();
  setRefreshing(true);
  document.getElementById('last-updated').textContent = 'Refreshing…';
  try {
    const fresh = await requestRefresh();
    applyCache(fresh);
  } catch (e) {
    document.getElementById('last-updated').textContent = 'Refresh failed';
  } finally {
    setRefreshing(false);
  }
});

// Retry button (error state)
document.getElementById('retry-btn').addEventListener('click', () => {
  clearError();
  init();
});

// Settings panel toggle
document.getElementById('settings-btn').addEventListener('click', () => {
  const panel = document.getElementById('settings-panel');
  const opening = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !opening);
  if (opening) renderSettingsPanel();
});

// Source enable/disable checkboxes
document.getElementById('settings-panel').addEventListener('change', async e => {
  const cb = e.target.closest('.source-checkbox');
  if (!cb) return;
  const source = cb.dataset.source;
  if (cb.checked) {
    disabledSources.delete(source);
  } else {
    disabledSources.add(source);
  }
  await chrome.storage.local.set({ [DISABLED_KEY]: [...disabledSources] });
  updateFilterVisibility();
  renderItems();
  requestRefresh().then(applyCache).catch(() => {});
});

// Open links in new tab (target="_blank" is unreliable in MV3 popups)
document.getElementById('items-list').addEventListener('click', e => {
  const a = e.target.closest('a[data-url]');
  if (!a) return;
  e.preventDefault();
  const url = safeURL(a.dataset.url);
  if (url) chrome.tabs.create({ url });
});

// ─── Start ────────────────────────────────────────────────────────────────────

init();

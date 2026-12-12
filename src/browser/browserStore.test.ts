import test from 'node:test';
import assert from 'node:assert/strict';
import {BrowserStore, type StorageLike} from './browserStore';
import {
  extractDomain,
  extractGitHubRepo,
  extractWikipediaTopic,
  extractYouTubeVideoId,
  getSecurityLevel,
  INTERNAL_URLS,
  isRemoteWebUrl,
  normalizeOmniboxInput,
  resolveLiveEmbedUrl,
} from './urlUtils';
import {getBuiltinSite, searchIndexedSites} from './siteRegistry';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

test('urlUtils normalizes domains, shortcuts, real web searches, internal pages, and blocks unsafe schemes', () => {
  assert.equal(normalizeOmniboxInput('threejs.org'), 'https://threejs.org');
  assert.equal(normalizeOmniboxInput('google'), 'https://www.google.com');
  assert.equal(normalizeOmniboxInput('youtube'), 'https://www.youtube.com');
  assert.equal(normalizeOmniboxInput('yt'), 'https://www.youtube.com');
  assert.equal(normalizeOmniboxInput('github'), 'https://github.com');
  assert.equal(
    normalizeOmniboxInput('https://webgpu.org/'),
    'https://webgpu.org',
  );
  assert.equal(normalizeOmniboxInput('chrome://gpu'), 'chrome://gpu');
  assert.equal(normalizeOmniboxInput('chrome://UNKNOWN'), INTERNAL_URLS.NEW_TAB);

  const bingSearch = normalizeOmniboxInput('Quest 3S WebGPU', 'bing');
  assert.equal(bingSearch, 'https://www.bing.com/search?q=Quest%203S%20WebGPU');
  assert.equal(isRemoteWebUrl(bingSearch), true);

  const googleSearch = normalizeOmniboxInput('Meta Quest 3S', 'google');
  assert.equal(googleSearch, 'https://www.google.com/search?q=Meta%20Quest%203S');

  const blocked = normalizeOmniboxInput('javascript:alert(1)', 'bing');
  assert.ok(blocked.startsWith('https://www.bing.com/search?q='));
  assert.equal(extractDomain('https://en.wikipedia.org/wiki/Meta_Quest_3S'), 'en.wikipedia.org');
  assert.equal(getSecurityLevel('https://webgpu.org'), 'secure');
  assert.equal(getSecurityLevel('chrome://settings'), 'internal');
  assert.equal(isRemoteWebUrl('chrome://newtab'), false);
});

test('urlUtils parses YouTube videos, GitHub repos, and Wikipedia topics', () => {
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=aqz-KE-bpKQ'),
    'aqz-KE-bpKQ',
  );
  assert.equal(
    extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ'),
    'dQw4w9WgXcQ',
  );
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/shorts/abc123XYZ'),
    'abc123XYZ',
  );
  assert.equal(extractYouTubeVideoId('https://www.youtube.com'), null);

  assert.deepEqual(
    extractGitHubRepo('https://github.com/mrdoob/three.js'),
    {owner: 'mrdoob', repo: 'three.js'},
  );
  assert.equal(extractGitHubRepo('https://github.com/explore'), null);

  assert.deepEqual(
    extractWikipediaTopic('https://en.wikipedia.org/wiki/Meta_Quest_3S'),
    {lang: 'en', title: 'Meta Quest 3S'},
  );

  const ytEmbed = resolveLiveEmbedUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.equal(ytEmbed.isVideo, true);
});

test('BrowserStore manages per-tab back/forward history and remote Chromium state sync', () => {
  const store = new BrowserStore({storage: new MemoryStorage(), now: () => 1000});
  const winId = store.getActiveWindow().id;

  assert.equal(store.canGoBack(winId), false);
  assert.equal(store.canGoForward(winId), false);

  store.navigate(winId, 'webgpu.org');
  store.navigate(winId, 'threejs.org');
  store.navigate(winId, 'developer.mozilla.org');

  assert.equal(store.getActiveTab(winId).url, 'https://developer.mozilla.org');
  assert.equal(store.canGoBack(winId), true);
  assert.equal(store.canGoForward(winId), false);

  // Sync a link click reported by remote headless Chromium
  const tabId = store.getActiveTab(winId).id;
  store.syncRemoteTabState(
    winId,
    tabId,
    'https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API',
    'WebXR Device API - MDN',
    false,
  );
  assert.equal(
    store.getActiveTab(winId).url,
    'https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API',
  );
  assert.equal(store.getActiveTab(winId).title, 'WebXR Device API - MDN');
  assert.equal(store.getActiveTab(winId).loading, false);

  assert.equal(store.goBack(winId), true);
  assert.equal(store.getActiveTab(winId).url, 'https://developer.mozilla.org');
  assert.equal(store.canGoForward(winId), true);
});

test('BrowserStore enforces incognito history isolation and supports reopen closed tab', () => {
  const storage = new MemoryStorage();
  const store = new BrowserStore({storage, now: () => 2000});
  const normalWinId = store.getActiveWindow().id;

  store.navigate(normalWinId, 'webgpu.org');
  const tab2 = store.openTab(normalWinId, 'threejs.org');
  assert.ok(tab2);
  assert.equal(store.getSnapshot().history.length, 2);

  // Close second tab and reopen it
  store.closeTab(normalWinId, tab2.id);
  assert.equal(store.getActiveWindow().tabs.length, 1);
  const reopened = store.reopenClosedTab(normalWinId);
  assert.ok(reopened);
  assert.equal(reopened.url, 'https://threejs.org');

  // Open an incognito window and navigate — must NOT pollute global history
  const incog = store.openWindow({incognito: true, initialUrl: 'chrome://newtab'});
  assert.ok(incog);
  assert.equal(incog.incognito, true);

  const historyCountBefore = store.getSnapshot().history.length;
  store.navigate(incog.id, 'news.ycombinator.com');
  assert.equal(store.getSnapshot().history.length, historyCountBefore);
});

test('BrowserStore toggles bookmarks, clamps zoom, limits windows, and persists state', () => {
  const storage = new MemoryStorage();
  const store = new BrowserStore({storage, now: () => 3000});
  const winId = store.getActiveWindow().id;

  store.navigate(winId, 'https://news.ycombinator.com/item/42101');
  assert.equal(store.isBookmarked('https://news.ycombinator.com/item/42101'), false);
  assert.equal(store.toggleBookmark(winId), true);
  assert.equal(store.isBookmarked('https://news.ycombinator.com/item/42101'), true);

  assert.equal(store.adjustZoom(winId, 100), 150);
  assert.equal(store.adjustZoom(winId, -200), 80);

  assert.ok(store.openWindow());
  assert.ok(store.openWindow());
  assert.equal(store.openWindow(), null);
  assert.equal(store.getSnapshot().windows.length, 3);

  store.setSearchEngine('duckduckgo');
  const restored = new BrowserStore({storage});
  assert.equal(restored.isBookmarked('https://news.ycombinator.com/item/42101'), true);
  assert.equal(restored.getSnapshot().settings.searchEngine, 'duckduckgo');
});

test('siteRegistry includes Google, YouTube, GitHub portals and search index', () => {
  assert.ok(getBuiltinSite('https://www.google.com'));
  assert.ok(getBuiltinSite('https://www.youtube.com'));
  assert.ok(getBuiltinSite('https://github.com'));
  assert.ok(getBuiltinSite('https://en.wikipedia.org/wiki/Meta_Quest_3S'));

  const matches = searchIndexedSites('Quest 3S');
  assert.ok(matches.length >= 1);
  assert.equal(matches[0].url, 'https://en.wikipedia.org/wiki/Meta_Quest_3S');
});

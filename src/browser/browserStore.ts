import type {
  BookmarkItem,
  BrowserSettings,
  BrowserSnapshot,
  BrowserTab,
  BrowserWindowState,
  ClosedTabRecord,
  EnvironmentMode,
  HistoryRecord,
  RendererDiagnostics,
  SearchEngineId,
  SpatialThemeId,
} from './types';
import {getPageMetaForUrl} from './siteRegistry';
import {
  INTERNAL_URLS,
  isValidBookmarkableUrl,
  normalizeOmniboxInput,
} from './urlUtils';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY = 'prismxr_browser_state_v1';
const MAX_WINDOWS = 3;
const MAX_TABS_PER_WINDOW = 8;
const MAX_HISTORY_ITEMS = 80;
const MIN_ZOOM = 80;
const MAX_ZOOM = 150;

export const DEFAULT_BOOKMARKS: BookmarkItem[] = [
  {
    id: 'bm-google',
    title: 'Google',
    url: 'https://www.google.com',
    icon: 'search',
    folder: 'Bookmarks Bar',
    createdAt: 1733700000000,
  },
  {
    id: 'bm-youtube',
    title: 'YouTube',
    url: 'https://www.youtube.com',
    icon: 'play_circle',
    folder: 'Bookmarks Bar',
    createdAt: 1733700001000,
  },
  {
    id: 'bm-github',
    title: 'GitHub',
    url: 'https://github.com',
    icon: 'code',
    folder: 'Bookmarks Bar',
    createdAt: 1733700002000,
  },
  {
    id: 'bm-quest3s',
    title: 'Quest 3S Wiki',
    url: 'https://en.wikipedia.org/wiki/Meta_Quest_3S',
    icon: 'view_in_ar',
    folder: 'Bookmarks Bar',
    createdAt: 1733700003000,
  },
  {
    id: 'bm-webgpu',
    title: 'WebGPU Spec',
    url: 'https://webgpu.org',
    icon: 'memory',
    folder: 'Bookmarks Bar',
    createdAt: 1733700004000,
  },
  {
    id: 'bm-gpu',
    title: 'GPU Status',
    url: INTERNAL_URLS.GPU,
    icon: 'speed',
    folder: 'Bookmarks Bar',
    createdAt: 1733700005000,
  },
];

export const DEFAULT_SETTINGS: BrowserSettings = {
  searchEngine: 'bing',
  theme: 'chromeDark',
  environmentMode: 'studio',
  defaultZoom: 100,
  arcRadius: 1.10,
  showBookmarksBarByDefault: true,
};

export const DEFAULT_DIAGNOSTICS: RendererDiagnostics = {
  requestedBackend: 'webgl',
  activeBackend: 'WebGL2 Multiview',
  hasNavigatorGpu: false,
  hasWebXr: false,
  adapterInfo: 'Detecting GPU adapter...',
  isSoftwareGl: false,
  questOptimized: true,
  targetFps: 90,
  framebufferScale: 1.0,
};

type Listener = (snapshot: BrowserSnapshot) => void;

interface PersistedPayload {
  bookmarks: BookmarkItem[];
  history: HistoryRecord[];
  settings: BrowserSettings;
}

export class BrowserStore {
  private windows: BrowserWindowState[] = [];
  private activeWindowId = '';
  private bookmarks: BookmarkItem[] = [];
  private history: HistoryRecord[] = [];
  private closedTabs: ClosedTabRecord[] = [];
  private settings: BrowserSettings = {...DEFAULT_SETTINGS};
  private keyboardVisible = false;
  private diagnostics: RendererDiagnostics = {...DEFAULT_DIAGNOSTICS};
  private listeners = new Set<Listener>();
  private idCounter = 1;
  private storage?: StorageLike;
  private nowFn: () => number;

  constructor(options?: {storage?: StorageLike; now?: () => number}) {
    this.storage = options?.storage;
    this.nowFn = options?.now ?? (() => Date.now());
    this.loadPersisted();

    const initialWin = this.createWindowInternal({
      initialUrl: INTERNAL_URLS.NEW_TAB,
      incognito: false,
      slotIndex: 0,
    });
    this.windows.push(initialWin);
    this.activeWindowId = initialWin.id;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): BrowserSnapshot {
    return {
      windows: this.windows.map((w) => ({
        ...w,
        tabs: w.tabs.map((t) => ({...t, historyStack: [...t.historyStack]})),
      })),
      activeWindowId: this.activeWindowId,
      bookmarks: this.bookmarks.map((b) => ({...b})),
      history: this.history.map((h) => ({...h})),
      closedTabs: this.closedTabs.map((c) => ({...c})),
      settings: {...this.settings},
      keyboardVisible: this.keyboardVisible,
      diagnostics: {...this.diagnostics},
    };
  }

  getActiveWindow(): BrowserWindowState {
    return (
      this.windows.find((w) => w.id === this.activeWindowId) ?? this.windows[0]
    );
  }

  getActiveTab(windowId = this.activeWindowId): BrowserTab {
    const win = this.findWindow(windowId) ?? this.windows[0];
    return win.tabs.find((t) => t.id === win.activeTabId) ?? win.tabs[0];
  }

  setActiveWindow(windowId: string): void {
    if (this.activeWindowId === windowId) return;
    if (!this.findWindow(windowId)) return;
    this.activeWindowId = windowId;
    this.emit();
  }

  openWindow(options?: {initialUrl?: string; incognito?: boolean}): BrowserWindowState | null {
    if (this.windows.length >= MAX_WINDOWS) {
      return null;
    }
    const usedSlots = new Set(this.windows.map((w) => w.slotIndex));
    const slotOrder = [0, 1, -1];
    const slotIndex = slotOrder.find((slot) => !usedSlots.has(slot)) ?? 1;

    const win = this.createWindowInternal({
      initialUrl: options?.initialUrl ?? INTERNAL_URLS.NEW_TAB,
      incognito: Boolean(options?.incognito),
      slotIndex,
    });
    this.windows.push(win);
    this.activeWindowId = win.id;
    this.emit();
    return win;
  }

  closeWindow(windowId: string): boolean {
    if (this.windows.length <= 1) {
      return false;
    }
    const idx = this.windows.findIndex((w) => w.id === windowId);
    if (idx === -1) return false;
    this.windows.splice(idx, 1);
    if (this.activeWindowId === windowId) {
      this.activeWindowId = this.windows[Math.max(0, idx - 1)].id;
    }
    this.emit();
    return true;
  }

  openTab(
    windowId = this.activeWindowId,
    url: string = INTERNAL_URLS.NEW_TAB,
    activate = true,
  ): BrowserTab | null {
    const win = this.findWindow(windowId);
    if (!win) return null;
    if (win.tabs.length >= MAX_TABS_PER_WINDOW) {
      return null;
    }
    const normalizedUrl = normalizeOmniboxInput(url, this.settings.searchEngine);
    const tab = this.createTabInternal(normalizedUrl);
    win.tabs.push(tab);
    if (activate) {
      win.activeTabId = tab.id;
      this.activeWindowId = win.id;
    }
    this.recordHistoryIfAllowed(win, normalizedUrl, tab.title, tab.faviconIcon);
    this.emit();
    return tab;
  }

  switchTab(windowId: string, tabId: string): void {
    const win = this.findWindow(windowId);
    if (!win) return;
    if (!win.tabs.some((t) => t.id === tabId)) return;
    win.activeTabId = tabId;
    this.activeWindowId = win.id;
    win.menuOpen = false;
    this.emit();
  }

  closeTab(windowId: string, tabId: string): void {
    const win = this.findWindow(windowId);
    if (!win) return;
    const idx = win.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;

    const [removed] = win.tabs.splice(idx, 1);
    if (!win.incognito && removed.url !== INTERNAL_URLS.NEW_TAB) {
      this.closedTabs.unshift({
        url: removed.url,
        title: removed.title,
        closedAt: this.nowFn(),
      });
      if (this.closedTabs.length > 20) {
        this.closedTabs.length = 20;
      }
    }

    if (win.tabs.length === 0) {
      const fresh = this.createTabInternal(INTERNAL_URLS.NEW_TAB);
      win.tabs.push(fresh);
      win.activeTabId = fresh.id;
    } else if (win.activeTabId === tabId) {
      const nextIdx = Math.min(idx, win.tabs.length - 1);
      win.activeTabId = win.tabs[nextIdx].id;
    }
    this.emit();
  }

  reopenClosedTab(windowId = this.activeWindowId): BrowserTab | null {
    const last = this.closedTabs.shift();
    if (!last) return null;
    return this.openTab(windowId, last.url, true);
  }

  navigate(windowId: string, rawInput: string): string {
    const win = this.findWindow(windowId);
    if (!win) return INTERNAL_URLS.NEW_TAB;
    const tab = this.getActiveTab(windowId);
    const normalizedUrl = normalizeOmniboxInput(rawInput, this.settings.searchEngine);
    const meta = getPageMetaForUrl(normalizedUrl);

    if (tab.historyStack[tab.historyIndex] !== normalizedUrl) {
      tab.historyStack = tab.historyStack.slice(0, tab.historyIndex + 1);
      tab.historyStack.push(normalizedUrl);
      tab.historyIndex = tab.historyStack.length - 1;
    }

    tab.url = normalizedUrl;
    tab.title = meta.title;
    tab.faviconIcon = meta.icon;
    tab.scrollTop = 0;
    tab.loading = true;
    win.menuOpen = false;
    this.activeWindowId = win.id;

    this.recordHistoryIfAllowed(win, normalizedUrl, meta.title, meta.icon);
    this.emit();
    return normalizedUrl;
  }

  /**
   * Synchronizes real URL, title, and loading state reported by the server-side
   * Chromium engine whenever links are clicked or redirected inside the 3D viewport.
   */
  syncRemoteTabState(
    windowId: string,
    tabId: string,
    remoteUrl: string,
    remoteTitle: string,
    loading: boolean,
  ): void {
    const win = this.findWindow(windowId);
    if (!win) return;
    const tab = win.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    let changed = false;
    const cleanUrl = remoteUrl.trim();
    if (cleanUrl && /^https?:\/\//i.test(cleanUrl) && tab.url !== cleanUrl) {
      tab.url = cleanUrl;
      if (tab.historyStack[tab.historyIndex] !== cleanUrl) {
        tab.historyStack = tab.historyStack.slice(0, tab.historyIndex + 1);
        tab.historyStack.push(cleanUrl);
        tab.historyIndex = tab.historyStack.length - 1;
      }
      const meta = getPageMetaForUrl(cleanUrl);
      tab.faviconIcon = meta.icon;
      this.recordHistoryIfAllowed(win, cleanUrl, remoteTitle || meta.title, meta.icon);
      changed = true;
    }

    const cleanTitle = remoteTitle.trim();
    if (cleanTitle && tab.title !== cleanTitle) {
      tab.title = cleanTitle.slice(0, 48);
      changed = true;
    }

    if (tab.loading !== loading) {
      tab.loading = loading;
      changed = true;
    }

    if (changed) {
      this.emit();
    }
  }

  finishTabLoad(windowId: string, tabId: string, overrideTitle?: string): void {
    const win = this.findWindow(windowId);
    if (!win) return;
    const tab = win.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    tab.loading = false;
    if (overrideTitle && overrideTitle.trim()) {
      tab.title = overrideTitle.trim();
    }
    this.emit();
  }

  canGoBack(windowId = this.activeWindowId): boolean {
    const tab = this.getActiveTab(windowId);
    return tab.historyIndex > 0;
  }

  canGoForward(windowId = this.activeWindowId): boolean {
    const tab = this.getActiveTab(windowId);
    return tab.historyIndex < tab.historyStack.length - 1;
  }

  goBack(windowId = this.activeWindowId): boolean {
    const win = this.findWindow(windowId);
    if (!win) return false;
    const tab = this.getActiveTab(windowId);
    if (tab.historyIndex <= 0) return false;

    tab.historyIndex -= 1;
    const targetUrl = tab.historyStack[tab.historyIndex];
    const meta = getPageMetaForUrl(targetUrl);
    tab.url = targetUrl;
    tab.title = meta.title;
    tab.faviconIcon = meta.icon;
    tab.scrollTop = 0;
    tab.loading = true;
    win.menuOpen = false;
    this.emit();
    return true;
  }

  goForward(windowId = this.activeWindowId): boolean {
    const win = this.findWindow(windowId);
    if (!win) return false;
    const tab = this.getActiveTab(windowId);
    if (tab.historyIndex >= tab.historyStack.length - 1) return false;

    tab.historyIndex += 1;
    const targetUrl = tab.historyStack[tab.historyIndex];
    const meta = getPageMetaForUrl(targetUrl);
    tab.url = targetUrl;
    tab.title = meta.title;
    tab.faviconIcon = meta.icon;
    tab.scrollTop = 0;
    tab.loading = true;
    win.menuOpen = false;
    this.emit();
    return true;
  }

  reloadTab(windowId = this.activeWindowId): void {
    const tab = this.getActiveTab(windowId);
    tab.loading = true;
    this.emit();
  }

  isBookmarked(url: string): boolean {
    return this.bookmarks.some((b) => b.url === url);
  }

  toggleBookmark(windowId = this.activeWindowId): boolean {
    const tab = this.getActiveTab(windowId);
    if (!isValidBookmarkableUrl(tab.url)) {
      return false;
    }
    const existingIdx = this.bookmarks.findIndex((b) => b.url === tab.url);
    if (existingIdx !== -1) {
      this.bookmarks.splice(existingIdx, 1);
      this.persist();
      this.emit();
      return false;
    }

    const item: BookmarkItem = {
      id: this.nextId('bm'),
      title: tab.title.slice(0, 32),
      url: tab.url,
      icon: tab.faviconIcon || 'bookmark',
      folder: 'Bookmarks Bar',
      createdAt: this.nowFn(),
    };
    this.bookmarks.unshift(item);
    this.persist();
    this.emit();
    return true;
  }

  removeBookmark(bookmarkId: string): void {
    const idx = this.bookmarks.findIndex((b) => b.id === bookmarkId);
    if (idx === -1) return;
    this.bookmarks.splice(idx, 1);
    this.persist();
    this.emit();
  }

  clearHistory(): void {
    this.history = [];
    this.closedTabs = [];
    this.persist();
    this.emit();
  }

  adjustZoom(windowId: string, deltaPercent: number): number {
    const win = this.findWindow(windowId);
    if (!win) return 100;
    win.zoom = clampInt(win.zoom + deltaPercent, MIN_ZOOM, MAX_ZOOM);
    this.emit();
    return win.zoom;
  }

  resetZoom(windowId: string): void {
    const win = this.findWindow(windowId);
    if (!win) return;
    win.zoom = 100;
    this.emit();
  }

  toggleBookmarksBar(windowId: string): void {
    const win = this.findWindow(windowId);
    if (!win) return;
    win.showBookmarksBar = !win.showBookmarksBar;
    this.emit();
  }

  toggleMenu(windowId: string, force?: boolean): void {
    const win = this.findWindow(windowId);
    if (!win) return;
    win.menuOpen = force !== undefined ? force : !win.menuOpen;
    this.emit();
  }

  setKeyboardVisible(visible: boolean): void {
    if (this.keyboardVisible === visible) return;
    this.keyboardVisible = visible;
    this.emit();
  }

  toggleKeyboard(): boolean {
    this.keyboardVisible = !this.keyboardVisible;
    this.emit();
    return this.keyboardVisible;
  }

  updateSettings(patch: Partial<BrowserSettings>): void {
    if (patch.searchEngine) this.settings.searchEngine = patch.searchEngine;
    if (patch.theme) this.settings.theme = patch.theme;
    if (patch.environmentMode) this.settings.environmentMode = patch.environmentMode;
    if (patch.defaultZoom !== undefined) {
      this.settings.defaultZoom = clampInt(patch.defaultZoom, MIN_ZOOM, MAX_ZOOM);
    }
    if (patch.arcRadius !== undefined) {
      this.settings.arcRadius = Math.min(1.65, Math.max(1.05, patch.arcRadius));
    }
    if (patch.showBookmarksBarByDefault !== undefined) {
      this.settings.showBookmarksBarByDefault = patch.showBookmarksBarByDefault;
    }
    this.persist();
    this.emit();
  }

  setSearchEngine(engine: SearchEngineId): void {
    this.updateSettings({searchEngine: engine});
  }

  setTheme(theme: SpatialThemeId): void {
    this.updateSettings({theme});
  }

  setEnvironmentMode(mode: EnvironmentMode): void {
    this.updateSettings({environmentMode: mode});
  }

  updateDiagnostics(patch: Partial<RendererDiagnostics>): void {
    this.diagnostics = {...this.diagnostics, ...patch};
    this.emit();
  }

  resetAllData(): void {
    this.bookmarks = DEFAULT_BOOKMARKS.map((b) => ({...b}));
    this.history = [];
    this.closedTabs = [];
    this.settings = {...DEFAULT_SETTINGS};
    this.storage?.removeItem(STORAGE_KEY);
    this.emit();
  }

  private findWindow(windowId: string): BrowserWindowState | undefined {
    return this.windows.find((w) => w.id === windowId);
  }

  private createWindowInternal(params: {
    initialUrl: string;
    incognito: boolean;
    slotIndex: number;
  }): BrowserWindowState {
    const tab = this.createTabInternal(params.initialUrl);
    return {
      id: this.nextId('win'),
      incognito: params.incognito,
      tabs: [tab],
      activeTabId: tab.id,
      zoom: this.settings.defaultZoom,
      showBookmarksBar: this.settings.showBookmarksBarByDefault,
      slotIndex: params.slotIndex,
      menuOpen: false,
    };
  }

  private createTabInternal(url: string): BrowserTab {
    const meta = getPageMetaForUrl(url);
    return {
      id: this.nextId('tab'),
      url,
      title: meta.title,
      faviconIcon: meta.icon,
      loading: false,
      historyStack: [url],
      historyIndex: 0,
      scrollTop: 0,
    };
  }

  private recordHistoryIfAllowed(
    win: BrowserWindowState,
    url: string,
    title: string,
    icon: string,
  ): void {
    if (win.incognito) return;
    if (url === INTERNAL_URLS.NEW_TAB) return;

    this.history.unshift({
      id: this.nextId('hist'),
      title,
      url,
      icon,
      visitedAt: this.nowFn(),
    });
    if (this.history.length > MAX_HISTORY_ITEMS) {
      this.history.length = MAX_HISTORY_ITEMS;
    }
    this.persist();
  }

  private loadPersisted(): void {
    this.bookmarks = DEFAULT_BOOKMARKS.map((b) => ({...b}));
    this.history = [];
    this.settings = {...DEFAULT_SETTINGS};

    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedPayload>;
      if (Array.isArray(parsed.bookmarks) && parsed.bookmarks.length > 0) {
        this.bookmarks = parsed.bookmarks;
      }
      if (Array.isArray(parsed.history)) {
        this.history = parsed.history.slice(0, MAX_HISTORY_ITEMS);
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        this.settings = {...DEFAULT_SETTINGS, ...parsed.settings};
      }
    } catch {
      // Ignore corrupted persisted payloads and retain clean defaults.
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      const payload: PersistedPayload = {
        bookmarks: this.bookmarks,
        history: this.history,
        settings: this.settings,
      };
      this.storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors.
    }
  }

  private nextId(prefix: string): string {
    this.idCounter += 1;
    return `${prefix}-${this.idCounter}`;
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

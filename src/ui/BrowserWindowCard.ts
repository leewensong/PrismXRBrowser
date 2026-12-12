import * as THREE from 'three';
import * as xb from 'xrblocks';
import type {BrowserStore} from '../browser/browserStore';
import {
  fetchLiveGitHubRepo,
  fetchLiveWikipediaArticle,
  fetchYouTubeVideoInfo,
  searchLiveWeb,
  type LiveGitHubRepo,
  type LiveSearchHit,
  type LiveWikiArticle,
} from '../browser/liveWebService';
import {
  buildExternalReaderFallback,
  buildGitHubRepoDocument,
  buildSearchDocument,
  buildYouTubeVideoDocument,
  DEFAULT_QUICK_DIALS,
  getBuiltinSite,
} from '../browser/siteRegistry';
import type {
  BrowserSnapshot,
  BrowserWindowState,
  PageBlock,
  SiteDocument,
} from '../browser/types';
import {
  extractGitHubRepo,
  extractWikipediaTopic,
  extractYouTubeVideoId,
  formatDisplayUrl,
  getSecurityLevel,
  INTERNAL_URLS,
  isRemoteWebUrl,
  isValidBookmarkableUrl,
  parseSearchQuery,
} from '../browser/urlUtils';
import {getSiteBannerTexture} from '../scene/textures';
import {SpatialWebViewport} from './SpatialWebViewport';

const _vpWorldPos = new THREE.Vector3();
const _vpWorldQuat = new THREE.Quaternion();
const _vpWorldScale = new THREE.Vector3();

interface Palette {
  frameBg: string;
  toolbarBg: string;
  tabActiveBg: string;
  tabIdleBg: string;
  omniboxBg: string;
  surfaceBg: string;
  cardBg: string;
  border: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
}

function resolvePalette(win: BrowserWindowState, theme: string): Palette {
  if (win.incognito) {
    return {
      frameBg: '#191426',
      toolbarBg: '#241d36',
      tabActiveBg: '#362a52',
      tabIdleBg: 'rgba(255,255,255,0.04)',
      omniboxBg: '#141020',
      surfaceBg: '#14101f',
      cardBg: 'rgba(192, 132, 252, 0.09)',
      border: 'rgba(192, 132, 252, 0.34)',
      textPrimary: '#f4effc',
      textMuted: '#b7a8d4',
      accent: '#c084fc',
    };
  }
  if (theme === 'chromeLight') {
    return {
      frameBg: '#e4e9f2',
      toolbarBg: '#ffffff',
      tabActiveBg: '#ffffff',
      tabIdleBg: 'rgba(15,23,42,0.06)',
      omniboxBg: '#eef2f8',
      surfaceBg: '#f8fafc',
      cardBg: '#ffffff',
      border: 'rgba(15,23,42,0.14)',
      textPrimary: '#0f172a',
      textMuted: '#475569',
      accent: '#1a73e8',
    };
  }
  if (theme === 'questMidnight') {
    return {
      frameBg: '#0c111d',
      toolbarBg: '#131b2e',
      tabActiveBg: '#1d2b47',
      tabIdleBg: 'rgba(255,255,255,0.04)',
      omniboxBg: '#090d17',
      surfaceBg: '#0a0f1a',
      cardBg: 'rgba(56, 189, 248, 0.08)',
      border: 'rgba(56, 189, 248, 0.28)',
      textPrimary: '#e6f0ff',
      textMuted: '#8ea4c8',
      accent: '#38bdf8',
    };
  }
  return {
    frameBg: '#181c24',
    toolbarBg: '#222836',
    tabActiveBg: '#30394d',
    tabIdleBg: 'rgba(255,255,255,0.045)',
    omniboxBg: '#131720',
    surfaceBg: '#12161f',
    cardBg: 'rgba(255,255,255,0.055)',
    border: 'rgba(148, 174, 224, 0.24)',
    textPrimary: '#eef2fa',
    textMuted: '#9aa7bd',
    accent: '#4f8cff',
  };
}

const SEARCH_ENGINE_LABELS: Record<string, string> = {
  google: 'Google',
  duckduckgo: 'DuckDuckGo',
  bing: 'Bing',
};

/**
 * Full Chrome-inspired spatial browser window (`xb.UICard`) supporting:
 * - Multi-tab strip (+ new tab, switch, close, Incognito badge, close window)
 * - Back / Forward / Reload / Home controls
 * - Interactive `UITextInput` omnibox synced with the 3D Virtual Keyboard
 * - Immersive 3D live Chromium viewport (`SpatialWebViewport`) for real websites
 */
export class BrowserWindowCard extends xb.UICard {
  readonly windowId: string;
  readonly webViewport: SpatialWebViewport;
  private readonly store: BrowserStore;
  private readonly onFocusWindow: (windowId: string) => void;
  private readonly onRequestArcReset: () => void;

  private tabBar!: xb.UIPanel;
  private toolbar!: xb.UIPanel;
  private bookmarksBar!: xb.UIPanel;
  private menuDrawer!: xb.UIPanel;
  private viewportContainer!: xb.UIPanel;
  private viewportScroll!: xb.UIScrollView;
  private liveWebImage!: xb.UIImage;
  private contentColumn!: xb.UIPanel;
  private statusFooter!: xb.UIPanel;

  private backBtn!: xb.UIButton;
  private forwardBtn!: xb.UIButton;
  private reloadBtn!: xb.UIButton;
  private securityIcon!: xb.UIIcon;
  private omnibox!: xb.UITextInput;
  private starBtn!: xb.UIButton;
  private keyboardBtn!: xb.UIButton;
  private menuBtn!: xb.UIButton;
  private progressBar!: xb.UIProgress;
  private footerText!: xb.UIText;
  private zoomBadge!: xb.UIText;
  private scrollUpBtn!: xb.UIButton;
  private scrollDownBtn!: xb.UIButton;

  private lastRenderedPageKey = '';
  private lastTabStripKey = '';
  private lastBookmarksKey = '';
  private lastPaletteKey = '';
  private activeTabId = '';
  private isShowingRemoteWeb = false;
  private showBookmarksBarCached = true;
  private keyboardTarget: 'omnibox' | 'viewport' = 'omnibox';
  private viewportTypedPreview = '';
  private physicalKeyListener: (ev: KeyboardEvent) => void;
  private liveFetchVersion = 0;
  private liveSearchCache = new Map<string, LiveSearchHit[]>();
  private liveWikiCache = new Map<string, LiveWikiArticle>();
  private liveGitHubCache = new Map<string, LiveGitHubRepo>();
  private liveYouTubeCache = new Map<string, {title: string; author: string}>();
  private loadingAnimTimer: number | null = null;

  constructor(
    windowId: string,
    store: BrowserStore,
    callbacks: {
      onFocusWindow: (windowId: string) => void;
      onRequestArcReset: () => void;
    },
  ) {
    super({
      size: {width: 1.24, height: 0.82},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 0,
        padding: 0,
        borderRadius: 20,
        overflow: 'hidden',
        backgroundColor: '#181c24',
        borderWidth: 1.5,
        borderColor: 'rgba(148, 174, 224, 0.24)',
      },
    });
    this.windowId = windowId;
    this.store = store;
    this.onFocusWindow = callbacks.onFocusWindow;
    this.onRequestArcReset = callbacks.onRequestArcReset;
    this.name = `PrismXR Browser Window (${windowId})`;

    // SpatialWebViewport provides the shared live CanvasTexture (rendered natively
    // via xb.UIImage inside this card) plus an invisible raycast UV hit plane added
    // as a sibling under SpatialBrowserApp for XR laser click/scroll/direct-touch.
    this.webViewport = new SpatialWebViewport({
      onFocusViewport: () => {
        this.onFocusWindow(this.windowId);
        this.keyboardTarget = 'viewport';
        this.store.toggleMenu(this.windowId, false);
      },
      onRemoteState: (remoteState) => {
        if (!this.isShowingRemoteWeb || remoteState.tabId !== this.activeTabId) return;
        this.store.syncRemoteTabState(
          this.windowId,
          this.activeTabId,
          remoteState.url,
          remoteState.title,
          remoteState.loading,
        );
      },
    });

    this.buildChromeShell();

    // Forward physical keyboard typing in desktop simulator directly to focused 3D webpage
    this.physicalKeyListener = (ev: KeyboardEvent) => {
      if (
        !this.isShowingRemoteWeb ||
        this.store.getActiveWindow().id !== this.windowId ||
        this.keyboardTarget !== 'viewport'
      ) {
        return;
      }
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

      if (ev.key === 'Enter' || ev.key === 'Backspace' || ev.key === 'Tab' || ev.key === 'Escape') {
        ev.preventDefault();
        this.webViewport.sendKey(ev.key);
      } else if (ev.key.startsWith('Arrow') || ev.key === 'PageUp' || ev.key === 'PageDown') {
        ev.preventDefault();
        this.webViewport.sendKey(ev.key);
      } else if (ev.key.length === 1) {
        ev.preventDefault();
        this.webViewport.sendText(ev.key);
      }
    };
    window.addEventListener('keydown', this.physicalKeyListener);
  }

  /**
   * Aligns the sibling 3D live Chromium viewport flush inside this card's
   * content area in world space (follows drag, rotation, and resize in XR).
   */
  syncWebViewportTransform(): void {
    const w = typeof this.size.width === 'number' ? this.size.width : 1.24;
    const h = typeof this.size.height === 'number' ? this.size.height : 0.82;
    const px = this.pixelSize || 0.001;

    // Top chrome: tabBar (48) + toolbar (54) + bookmarksBar (36 if shown) + progressBar (4 if shown)
    const topChromePx =
      48 +
      54 +
      (this.showBookmarksBarCached ? 36 : 0) +
      (this.progressBar.visible ? 4 : 0);
    const bottomFooterPx = 36;

    const topChromeMeters = topChromePx * px;
    const bottomFooterMeters = bottomFooterPx * px;
    const sideInset = Math.max(0.003, 3 * px);

    const topY = h / 2 - topChromeMeters;
    const bottomY = -h / 2 + bottomFooterMeters;
    const contentH = Math.max(0.16, topY - bottomY);
    const contentW = Math.max(0.26, w - sideInset * 2);
    const centerY = (topY + bottomY) / 2;

    this.updateWorldMatrix(true, false);
    _vpWorldPos.set(0, centerY, 0.005);
    this.localToWorld(_vpWorldPos);
    this.getWorldQuaternion(_vpWorldQuat);
    this.getWorldScale(_vpWorldScale);

    this.webViewport.position.copy(_vpWorldPos);
    this.webViewport.quaternion.copy(_vpWorldQuat);
    this.webViewport.scale.set(
      contentW * _vpWorldScale.x,
      contentH * _vpWorldScale.y,
      1,
    );
  }

  getOmniboxValue(): string {
    return this.omnibox.value;
  }

  getVirtualKeyboardPreview(): string {
    return this.keyboardTarget === 'viewport'
      ? this.viewportTypedPreview || 'Typing directly into 3D webpage'
      : this.omnibox.value;
  }

  handleVirtualKeyboardChar(text: string): void {
    if (this.keyboardTarget === 'viewport' && this.isShowingRemoteWeb) {
      this.viewportTypedPreview = `${this.viewportTypedPreview}${text}`.slice(-48);
      this.webViewport.sendText(text);
      return;
    }
    this.omnibox.value = `${this.omnibox.value}${text}`;
  }

  handleVirtualKeyboardBackspace(): void {
    if (this.keyboardTarget === 'viewport' && this.isShowingRemoteWeb) {
      this.viewportTypedPreview = this.viewportTypedPreview.slice(0, -1);
      this.webViewport.sendKey('Backspace');
      return;
    }
    const val = this.omnibox.value;
    if (val.length > 0) {
      this.omnibox.value = val.slice(0, -1);
    }
  }

  handleVirtualKeyboardClear(): void {
    if (this.keyboardTarget === 'viewport' && this.isShowingRemoteWeb) {
      this.viewportTypedPreview = '';
      return;
    }
    this.omnibox.value = '';
  }

  handleVirtualKeyboardEnter(): boolean {
    if (this.keyboardTarget === 'viewport' && this.isShowingRemoteWeb) {
      this.webViewport.sendKey('Enter');
      this.viewportTypedPreview = '';
      return true;
    }
    this.onFocusWindow(this.windowId);
    this.store.navigate(this.windowId, this.omnibox.value);
    return false;
  }

  sync(snapshot: BrowserSnapshot): void {
    const win = snapshot.windows.find((w) => w.id === this.windowId);
    if (!win) return;

    const activeTab = win.tabs.find((t) => t.id === win.activeTabId) ?? win.tabs[0];
    const isFocused = snapshot.activeWindowId === this.windowId;
    const palette = resolvePalette(win, snapshot.settings.theme);

    // 1. Apply palette / focus border updates
    const paletteKey = `${win.incognito}:${snapshot.settings.theme}:${isFocused}`;
    if (paletteKey !== this.lastPaletteKey) {
      this.lastPaletteKey = paletteKey;
      this.style.backgroundColor = palette.frameBg;
      this.style.borderColor = isFocused ? palette.accent : palette.border;
      this.toolbar.style.backgroundColor = palette.toolbarBg;
      this.bookmarksBar.style.backgroundColor = palette.toolbarBg;
      this.viewportScroll.style.backgroundColor = palette.surfaceBg;
      this.statusFooter.style.backgroundColor = palette.toolbarBg;
      this.omnibox.style.backgroundColor = palette.omniboxBg;
      this.omnibox.style.color = palette.textPrimary;
      this.footerText.style.color = palette.textMuted;
      this.zoomBadge.style.color = palette.textMuted;
    }

    // 2. Navigation button states
    this.backBtn.disabled = activeTab.historyIndex <= 0;
    this.forwardBtn.disabled = activeTab.historyIndex >= activeTab.historyStack.length - 1;
    this.reloadBtn.icon = activeTab.loading ? 'close' : 'refresh';

    // 3. Security icon & omnibox text
    const sec = getSecurityLevel(activeTab.url);
    this.securityIcon.icon =
      sec === 'secure'
        ? 'lock'
        : sec === 'internal'
          ? 'verified_user'
          : sec === 'search'
            ? 'search'
            : 'public';
    this.securityIcon.style.color =
      sec === 'secure'
        ? '#34d399'
        : sec === 'internal'
          ? palette.accent
          : palette.textMuted;

    if (!this.omnibox.focused) {
      const displayUrl = formatDisplayUrl(activeTab.url);
      if (this.omnibox.value !== displayUrl) {
        this.omnibox.value = displayUrl;
      }
    }

    // 4. Bookmark star & keyboard toggle states
    const bookmarked = this.store.isBookmarked(activeTab.url);
    this.starBtn.disabled = !isValidBookmarkableUrl(activeTab.url);
    this.starBtn.icon = 'star';
    this.starBtn.style.color = bookmarked ? '#facc15' : palette.textMuted;

    this.keyboardBtn.style.backgroundColor = snapshot.keyboardVisible
      ? 'rgba(79, 140, 255, 0.35)'
      : 'transparent';

    // 5. Loading bar & live remote WebXR viewport activation
    const remoteMode = isRemoteWebUrl(activeTab.url);
    this.activeTabId = activeTab.id;
    this.isShowingRemoteWeb = remoteMode;
    this.showBookmarksBarCached = win.showBookmarksBar;
    this.scrollUpBtn.visible = remoteMode;
    this.scrollDownBtn.visible = remoteMode;

    this.progressBar.visible = activeTab.loading;
    if (activeTab.loading) {
      this.progressBar.value = 62;
      if (!remoteMode) {
        this.scheduleLoadFinish(activeTab.id, activeTab.url);
      }
    }

    // 6. Bookmarks bar & Chrome menu visibility
    this.bookmarksBar.visible = win.showBookmarksBar;
    this.menuDrawer.visible = win.menuOpen;
    if (win.menuOpen) {
      this.rebuildMenuDrawer(win, snapshot, palette);
    }

    if (remoteMode) {
      this.viewportScroll.visible = false;
      this.liveWebImage.visible = true;
      this.syncWebViewportTransform();
      this.webViewport.activate(activeTab.id, win.incognito, activeTab.url);
      this.webViewport.setMenuOccluded(win.menuOpen);
    } else {
      this.webViewport.deactivate();
      this.liveWebImage.visible = false;
      this.viewportScroll.visible = true;
      this.contentColumn.visible = true;
      this.keyboardTarget = 'omnibox';
    }

    // 7. Rebuild Tab Strip only when tabs/active/theme change
    const tabKey =
      win.tabs.map((t) => `${t.id}:${t.title}:${t.faviconIcon}`).join('|') +
      `#${win.activeTabId}#${win.incognito}#${snapshot.windows.length}#${snapshot.settings.theme}`;
    if (tabKey !== this.lastTabStripKey) {
      this.lastTabStripKey = tabKey;
      this.rebuildTabStrip(win, snapshot.windows.length, palette);
    }

    // 8. Rebuild Bookmarks Bar when bookmarks/theme change
    const bmKey =
      snapshot.bookmarks.map((b) => `${b.id}:${b.title}:${b.url}`).join('|') +
      `#${snapshot.settings.theme}#${win.incognito}`;
    if (bmKey !== this.lastBookmarksKey) {
      this.lastBookmarksKey = bmKey;
      this.rebuildBookmarksBar(snapshot, palette);
    }

    // 9. Rebuild internal spatial pages when not in live 3D Chromium mode
    if (!remoteMode) {
      const extraStateKey =
        activeTab.url === INTERNAL_URLS.BOOKMARKS
          ? `bm:${snapshot.bookmarks.length}`
          : activeTab.url === INTERNAL_URLS.HISTORY
            ? `hist:${snapshot.history.length}`
            : activeTab.url === INTERNAL_URLS.SETTINGS
              ? `set:${JSON.stringify(snapshot.settings)}`
              : activeTab.url === INTERNAL_URLS.GPU
                ? `gpu:${snapshot.diagnostics.activeBackend}:${snapshot.diagnostics.adapterInfo}:${snapshot.diagnostics.hasNavigatorGpu}`
                : '';
      const pageKey = `${activeTab.id}|${activeTab.url}|${win.zoom}|${win.incognito}|${snapshot.settings.theme}|${extraStateKey}`;
      if (pageKey !== this.lastRenderedPageKey) {
        this.lastRenderedPageKey = pageKey;
        this.renderPage(win, activeTab.url, snapshot, palette);
      }
    }

    // 10. Footer status (ASCII-safe separators)
    this.zoomBadge.text = `${win.zoom}%`;
    const engineLabel = remoteMode
      ? 'Live Chromium 3D'
      : snapshot.diagnostics.activeBackend;
    this.footerText.text = win.incognito
      ? `Incognito | History paused | ${engineLabel}`
      : `${activeTab.url} | ${engineLabel}`;
  }

  private buildChromeShell(): void {
    this.tabBar = new xb.UIPanel({
      style: {
        width: '100%',
        height: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 12,
        paddingRight: 12,
        paddingTop: 6,
        paddingBottom: 4,
        flexShrink: 0,
      },
    });

    this.backBtn = this.makeToolbarIconButton('arrow_back', 'Back', () => {
      this.onFocusWindow(this.windowId);
      this.store.goBack(this.windowId);
    });
    this.forwardBtn = this.makeToolbarIconButton('arrow_forward', 'Forward', () => {
      this.onFocusWindow(this.windowId);
      this.store.goForward(this.windowId);
    });
    this.reloadBtn = this.makeToolbarIconButton('refresh', 'Reload page', () => {
      this.onFocusWindow(this.windowId);
      if (this.isShowingRemoteWeb) {
        this.webViewport.reload();
      } else {
        this.store.reloadTab(this.windowId);
      }
    });
    const homeBtn = this.makeToolbarIconButton('home', 'Home (New Tab)', () => {
      this.onFocusWindow(this.windowId);
      this.store.navigate(this.windowId, INTERNAL_URLS.NEW_TAB);
    });

    this.securityIcon = new xb.UIIcon({
      icon: 'lock',
      pointerEvents: 'none',
      style: {width: 18, height: 18, color: '#34d399', flexShrink: 0},
    });

    this.omnibox = new xb.UITextInput({
      ariaLabel: 'Address and search bar',
      placeholder: 'Search or enter URL (google.com, youtube.com, github.com)',
      value: '',
      style: {
        flexGrow: 1,
        height: 36,
        fontSize: 15,
        paddingLeft: 8,
        paddingRight: 8,
        borderRadius: 10,
        backgroundColor: '#131720',
        color: '#eef2fa',
      },
      onFocus: () => {
        this.onFocusWindow(this.windowId);
        this.keyboardTarget = 'omnibox';
      },
      onSubmit: (value) => {
        this.onFocusWindow(this.windowId);
        this.store.navigate(this.windowId, value);
      },
    });

    this.starBtn = this.makeToolbarIconButton('star', 'Bookmark this tab', () => {
      this.onFocusWindow(this.windowId);
      this.store.toggleBookmark(this.windowId);
    });

    const omniboxPill = new xb.UIPanel({
      style: {
        flexGrow: 1,
        height: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 10,
        paddingRight: 4,
        borderRadius: 20,
        backgroundColor: 'rgba(0,0,0,0.28)',
        borderWidth: 1,
        borderColor: 'rgba(148,174,224,0.2)',
      },
      children: [this.securityIcon, this.omnibox, this.starBtn],
    });

    this.keyboardBtn = this.makeToolbarIconButton('keyboard', 'Toggle 3D Virtual Keyboard', () => {
      this.onFocusWindow(this.windowId);
      this.store.toggleKeyboard();
    });

    this.menuBtn = this.makeToolbarIconButton('more_vert', 'Chrome menu', () => {
      this.onFocusWindow(this.windowId);
      this.store.toggleMenu(this.windowId);
    });

    this.toolbar = new xb.UIPanel({
      style: {
        width: '100%',
        height: 54,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 10,
        paddingRight: 10,
        backgroundColor: '#222836',
        flexShrink: 0,
      },
      children: [
        this.backBtn,
        this.forwardBtn,
        this.reloadBtn,
        homeBtn,
        omniboxPill,
        this.keyboardBtn,
        this.menuBtn,
      ],
    });

    this.bookmarksBar = new xb.UIPanel({
      style: {
        width: '100%',
        height: 36,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 12,
        paddingRight: 12,
        backgroundColor: '#222836',
        borderWidth: 0,
        flexShrink: 0,
      },
    });

    this.progressBar = new xb.UIProgress({
      ariaLabel: 'Page loading progress',
      min: 0,
      max: 100,
      value: 0,
      visible: false,
      style: {
        width: '100%',
        height: 4,
        flexShrink: 0,
      },
    });

    this.menuDrawer = new xb.UIPanel({
      visible: false,
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 6,
        padding: 10,
        backgroundColor: 'rgba(15, 20, 32, 0.96)',
        borderWidth: 1,
        borderColor: 'rgba(148,174,224,0.25)',
        flexShrink: 0,
      },
    });

    this.contentColumn = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 14,
        padding: 18,
      },
    });

    this.viewportScroll = new xb.UIScrollView({
      ariaLabel: 'Web page content',
      style: {
        width: '100%',
        height: '100%',
        flexGrow: 1,
        flexBasis: 0,
        backgroundColor: '#12161f',
      },
      children: [this.contentColumn],
    });

    this.liveWebImage = new xb.UIImage({
      src: this.webViewport.texture,
      ariaLabel: 'Live immersive 3D web page',
      pointerEvents: 'none',
      visible: false,
      style: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        width: '100%',
        height: '100%',
        objectFit: 'fill',
      },
    });

    this.viewportContainer = new xb.UIPanel({
      style: {
        position: 'relative',
        width: '100%',
        flexGrow: 1,
        flexBasis: 0,
        minHeight: 200,
        overflow: 'hidden',
        backgroundColor: '#0c1220',
      },
      children: [this.viewportScroll, this.liveWebImage],
    });

    this.footerText = new xb.UIText({
      text: 'PrismXR Browser | Quest 3S',
      pointerEvents: 'none',
      style: {
        flexGrow: 1,
        fontSize: 12,
        color: '#9aa7bd',
        overflow: 'hidden',
      },
    });
    this.zoomBadge = new xb.UIText({
      text: '100%',
      pointerEvents: 'none',
      style: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#9aa7bd',
      },
    });

    this.scrollUpBtn = new xb.UIButton({
      label: 'Up',
      icon: 'keyboard_arrow_up',
      ariaLabel: 'Scroll page up',
      visible: false,
      style: {
        height: 26,
        paddingLeft: 8,
        paddingRight: 8,
        fontSize: 12,
        borderRadius: 6,
        backgroundColor: 'rgba(255,255,255,0.08)',
      },
      onClick: () => this.webViewport.scrollBy(-420),
    });

    this.scrollDownBtn = new xb.UIButton({
      label: 'Down',
      icon: 'keyboard_arrow_down',
      ariaLabel: 'Scroll page down',
      visible: false,
      style: {
        height: 26,
        paddingLeft: 8,
        paddingRight: 8,
        fontSize: 12,
        borderRadius: 6,
        backgroundColor: 'rgba(255,255,255,0.08)',
      },
      onClick: () => this.webViewport.scrollBy(420),
    });

    this.statusFooter = new xb.UIPanel({
      style: {
        width: '100%',
        height: 36,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        paddingLeft: 14,
        paddingRight: 10,
        backgroundColor: '#222836',
        flexShrink: 0,
      },
      children: [
        this.footerText,
        this.scrollUpBtn,
        this.scrollDownBtn,
        new xb.UIButton({
          label: '-',
          ariaLabel: 'Zoom out',
          style: {
            width: 26,
            height: 24,
            padding: 0,
            fontSize: 15,
            borderRadius: 6,
            backgroundColor: 'rgba(255,255,255,0.08)',
          },
          onClick: () => this.store.adjustZoom(this.windowId, -10),
        }),
        this.zoomBadge,
        new xb.UIButton({
          label: '+',
          ariaLabel: 'Zoom in',
          style: {
            width: 26,
            height: 24,
            padding: 0,
            fontSize: 15,
            borderRadius: 6,
            backgroundColor: 'rgba(255,255,255,0.08)',
          },
          onClick: () => this.store.adjustZoom(this.windowId, 10),
        }),
        new xb.UIExitButton({
          style: {
            height: 26,
            paddingLeft: 10,
            paddingRight: 10,
            fontSize: 12,
            borderRadius: 8,
          },
        }),
      ],
    });

    this.add(
      this.tabBar,
      this.toolbar,
      this.bookmarksBar,
      this.progressBar,
      this.menuDrawer,
      this.viewportContainer,
      this.statusFooter,
    );
  }

  private makeToolbarIconButton(
    icon: string,
    ariaLabel: string,
    onClick: () => void,
  ): xb.UIButton {
    return new xb.UIButton({
      icon,
      ariaLabel,
      style: {
        width: 36,
        height: 36,
        padding: 0,
        borderRadius: 18,
        backgroundColor: 'transparent',
        color: '#e5ecf8',
        flexShrink: 0,
        ':hover': {backgroundColor: 'rgba(255,255,255,0.12)'},
        ':active': {backgroundColor: 'rgba(79,140,255,0.32)'},
      },
      onClick,
    });
  }

  private rebuildTabStrip(
    win: BrowserWindowState,
    windowCount: number,
    palette: Palette,
  ): void {
    clearChildren(this.tabBar);

    if (win.incognito) {
      this.tabBar.add(
        new xb.UIPanel({
          pointerEvents: 'none',
          style: {
            height: 32,
            paddingLeft: 10,
            paddingRight: 10,
            borderRadius: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: 'rgba(192, 132, 252, 0.2)',
            flexShrink: 0,
          },
          children: [
            new xb.UIIcon({
              icon: 'visibility_off',
              pointerEvents: 'none',
              style: {width: 16, height: 16, color: '#e9d5ff'},
            }),
            new xb.UIText({
              text: 'Incognito',
              pointerEvents: 'none',
              style: {fontSize: 13, fontWeight: 'bold', color: '#e9d5ff'},
            }),
          ],
        }),
      );
    }

    for (const tab of win.tabs) {
      const isActive = tab.id === win.activeTabId;
      const truncatedTitle =
        tab.title.length > 18 ? `${tab.title.slice(0, 16)}...` : tab.title;

      const tabSelectBtn = new xb.UIButton({
        ariaLabel: `Switch to tab ${tab.title}`,
        style: {
          flexGrow: 1,
          height: 34,
          paddingLeft: 10,
          paddingRight: 6,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: 6,
          backgroundColor: 'transparent',
          borderRadius: 10,
        },
        children: [
          new xb.UIIcon({
            icon: tab.faviconIcon || 'public',
            pointerEvents: 'none',
            style: {
              width: 16,
              height: 16,
              color: isActive ? palette.accent : palette.textMuted,
              flexShrink: 0,
            },
          }),
          new xb.UIText({
            text: truncatedTitle,
            pointerEvents: 'none',
            style: {
              fontSize: 14,
              fontWeight: isActive ? 'bold' : 'normal',
              color: isActive ? palette.textPrimary : palette.textMuted,
              overflow: 'hidden',
            },
          }),
        ],
        onClick: () => {
          this.onFocusWindow(this.windowId);
          this.store.switchTab(this.windowId, tab.id);
        },
      });

      const closeTabBtn = new xb.UIButton({
        icon: 'close',
        ariaLabel: `Close tab ${tab.title}`,
        style: {
          width: 24,
          height: 24,
          padding: 0,
          borderRadius: 12,
          backgroundColor: 'transparent',
          color: palette.textMuted,
          flexShrink: 0,
          ':hover': {backgroundColor: 'rgba(255,255,255,0.16)'},
        },
        onClick: () => {
          this.onFocusWindow(this.windowId);
          this.store.closeTab(this.windowId, tab.id);
        },
      });

      const tabChip = new xb.UIPanel({
        style: {
          flexGrow: 1,
          maxWidth: 210,
          height: 36,
          flexDirection: 'row',
          alignItems: 'center',
          paddingRight: 6,
          borderRadius: 12,
          backgroundColor: isActive ? palette.tabActiveBg : palette.tabIdleBg,
          borderWidth: isActive ? 1 : 0,
          borderColor: palette.border,
        },
        children: [tabSelectBtn, closeTabBtn],
      });

      this.tabBar.add(tabChip);
    }

    this.tabBar.add(
      new xb.UIButton({
        icon: 'add',
        ariaLabel: 'New tab',
        style: {
          width: 34,
          height: 34,
          padding: 0,
          borderRadius: 17,
          backgroundColor: 'rgba(255,255,255,0.08)',
          color: palette.textPrimary,
          flexShrink: 0,
          ':hover': {backgroundColor: 'rgba(79,140,255,0.35)'},
        },
        onClick: () => {
          this.onFocusWindow(this.windowId);
          this.store.openTab(this.windowId, INTERNAL_URLS.NEW_TAB, true);
        },
      }),
    );

    if (windowCount > 1) {
      this.tabBar.add(
        new xb.UIButton({
          icon: 'close',
          ariaLabel: 'Close browser window',
          style: {
            width: 32,
            height: 32,
            padding: 0,
            borderRadius: 10,
            backgroundColor: 'rgba(239, 68, 68, 0.22)',
            color: '#fecaca',
            flexShrink: 0,
            ':hover': {backgroundColor: 'rgba(239, 68, 68, 0.45)'},
          },
          onClick: () => this.store.closeWindow(this.windowId),
        }),
      );
    }
  }

  private rebuildBookmarksBar(snapshot: BrowserSnapshot, palette: Palette): void {
    clearChildren(this.bookmarksBar);

    const visibleBookmarks = snapshot.bookmarks.slice(0, 6);
    for (const bm of visibleBookmarks) {
      this.bookmarksBar.add(
        new xb.UIButton({
          ariaLabel: `Open bookmark ${bm.title}`,
          style: {
            height: 28,
            paddingLeft: 10,
            paddingRight: 10,
            borderRadius: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: 'rgba(255,255,255,0.06)',
            ':hover': {backgroundColor: 'rgba(79,140,255,0.28)'},
          },
          children: [
            new xb.UIIcon({
              icon: bm.icon || 'bookmark',
              pointerEvents: 'none',
              style: {width: 14, height: 14, color: palette.accent},
            }),
            new xb.UIText({
              text: bm.title.length > 15 ? `${bm.title.slice(0, 13)}...` : bm.title,
              pointerEvents: 'none',
              style: {fontSize: 13, color: palette.textPrimary},
            }),
          ],
          onClick: () => {
            this.onFocusWindow(this.windowId);
            this.store.navigate(this.windowId, bm.url);
          },
        }),
      );
    }
  }

  private rebuildMenuDrawer(
    win: BrowserWindowState,
    snapshot: BrowserSnapshot,
    palette: Palette,
  ): void {
    clearChildren(this.menuDrawer);

    const makeAction = (label: string, icon: string, onClick: () => void, disabled = false) =>
      new xb.UIButton({
        label,
        icon,
        disabled,
        style: {
          height: 36,
          paddingLeft: 12,
          paddingRight: 12,
          fontSize: 13,
          borderRadius: 10,
          backgroundColor: 'rgba(255,255,255,0.08)',
          color: palette.textPrimary,
        },
        onClick: () => {
          this.store.toggleMenu(this.windowId, false);
          onClick();
        },
      });

    const row1 = new xb.UIPanel({
      style: {width: '100%', flexDirection: 'row', gap: 6},
      children: [
        makeAction(
          'New Window',
          'open_in_new',
          () => this.store.openWindow({incognito: false}),
          snapshot.windows.length >= 3,
        ),
        makeAction(
          'New Incognito',
          'visibility_off',
          () => this.store.openWindow({incognito: true}),
          snapshot.windows.length >= 3,
        ),
        makeAction(
          'Reopen Tab',
          'undo',
          () => this.store.reopenClosedTab(this.windowId),
          snapshot.closedTabs.length === 0,
        ),
        makeAction(
          win.showBookmarksBar ? 'Hide Bar' : 'Show Bar',
          'view_agenda',
          () => this.store.toggleBookmarksBar(this.windowId),
        ),
        makeAction('Snap Arc', 'center_focus_strong', () => this.onRequestArcReset()),
      ],
    });
    const row2 = new xb.UIPanel({
      style: {width: '100%', flexDirection: 'row', gap: 6},
      children: [
        makeAction('Bookmarks', 'bookmarks', () =>
          this.store.navigate(this.windowId, INTERNAL_URLS.BOOKMARKS),
        ),
        makeAction('History', 'history', () =>
          this.store.navigate(this.windowId, INTERNAL_URLS.HISTORY),
        ),
        makeAction('GPU Status', 'speed', () =>
          this.store.navigate(this.windowId, INTERNAL_URLS.GPU),
        ),
        makeAction('Settings', 'settings', () =>
          this.store.navigate(this.windowId, INTERNAL_URLS.SETTINGS),
        ),
      ],
    });
    this.menuDrawer.add(row1, row2);
  }

  private renderPage(
    win: BrowserWindowState,
    url: string,
    snapshot: BrowserSnapshot,
    palette: Palette,
  ): void {
    clearChildren(this.contentColumn);
    this.viewportScroll.scrollTo(0);

    const scale = win.zoom / 100;

    if (url === INTERNAL_URLS.NEW_TAB) {
      this.renderNewTabPage(win, snapshot, palette, scale);
      return;
    }
    if (url === INTERNAL_URLS.BOOKMARKS) {
      this.renderBookmarksManager(snapshot, palette, scale);
      return;
    }
    if (url === INTERNAL_URLS.HISTORY) {
      this.renderHistoryManager(snapshot, palette, scale);
      return;
    }
    if (url === INTERNAL_URLS.GPU) {
      this.renderGpuDiagnostics(snapshot, palette, scale);
      return;
    }
    if (url === INTERNAL_URLS.SETTINGS) {
      this.renderSettingsPage(snapshot, palette, scale);
      return;
    }

    // Fallback internal reader when rendering non-remote URLs
    const cachedWiki = this.liveWikiCache.get(url) ?? null;
    const fallbackDoc = buildExternalReaderFallback(url, cachedWiki);
    this.renderSiteDocument(fallbackDoc, palette, scale);
  }

  private renderNewTabPage(
    win: BrowserWindowState,
    snapshot: BrowserSnapshot,
    palette: Palette,
    scale: number,
  ): void {
    const heroPanel = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        paddingTop: 12,
        paddingBottom: 8,
      },
      children: [
        new xb.UIText({
          text: win.incognito ? 'PrismXR Incognito' : 'PrismXR',
          pointerEvents: 'none',
          style: {
            fontSize: Math.round(36 * scale),
            fontWeight: 'bold',
            color: win.incognito ? '#e9d5ff' : palette.textPrimary,
            textAlign: 'center',
          },
        }),
        new xb.UIText({
          text: win.incognito
            ? 'Pages you browse in this spatial window will not be saved to history.'
            : `WebXR Spatial Browser | ${snapshot.diagnostics.activeBackend} | Meta Quest 3S Ready`,
          pointerEvents: 'none',
          style: {
            fontSize: Math.round(15 * scale),
            color: palette.textMuted,
            textAlign: 'center',
          },
        }),
      ],
    });
    this.contentColumn.add(heroPanel);

    const chipRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 8,
      },
      children: [
        'google.com',
        'youtube.com',
        'Quest 3S WebGPU',
        'chrome://gpu',
      ].map(
        (query) =>
          new xb.UIButton({
            label: query,
            icon: query.startsWith('chrome://') ? 'speed' : 'search',
            style: {
              height: 34,
              paddingLeft: 12,
              paddingRight: 12,
              fontSize: 13,
              borderRadius: 17,
              backgroundColor: palette.cardBg,
              color: palette.textPrimary,
              borderWidth: 1,
              borderColor: palette.border,
            },
            onClick: () => this.store.navigate(this.windowId, query),
          }),
      ),
    });
    this.contentColumn.add(chipRow);

    for (let rowStart = 0; rowStart < DEFAULT_QUICK_DIALS.length; rowStart += 3) {
      const rowItems = DEFAULT_QUICK_DIALS.slice(rowStart, rowStart + 3);
      const rowPanel = new xb.UIPanel({
        style: {
          width: '100%',
          flexDirection: 'row',
          gap: 12,
        },
        children: rowItems.map(
          (item) =>
            new xb.UIButton({
              ariaLabel: `Open ${item.title}`,
              style: {
                flexGrow: 1,
                flexBasis: 0,
                height: 108,
                padding: 14,
                borderRadius: 16,
                flexDirection: 'column',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                backgroundColor: palette.cardBg,
                borderWidth: 1,
                borderColor: palette.border,
                ':hover': {backgroundColor: 'rgba(79,140,255,0.22)'},
              },
              children: [
                new xb.UIPanel({
                  pointerEvents: 'none',
                  style: {
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: `${item.accent}33`,
                  },
                  children: [
                    new xb.UIIcon({
                      icon: item.icon,
                      pointerEvents: 'none',
                      style: {width: 22, height: 22, color: item.accent},
                    }),
                  ],
                }),
                new xb.UIPanel({
                  pointerEvents: 'none',
                  style: {flexDirection: 'column', gap: 2},
                  children: [
                    new xb.UIText({
                      text: item.title,
                      pointerEvents: 'none',
                      style: {
                        fontSize: Math.round(16 * scale),
                        fontWeight: 'bold',
                        color: palette.textPrimary,
                      },
                    }),
                    new xb.UIText({
                      text: item.subtitle,
                      pointerEvents: 'none',
                      style: {
                        fontSize: Math.round(12 * scale),
                        color: palette.textMuted,
                      },
                    }),
                  ],
                }),
              ],
              onClick: () => this.store.navigate(this.windowId, item.url),
            }),
        ),
      });
      this.contentColumn.add(rowPanel);
    }

    const workspaceRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        gap: 10,
        paddingTop: 4,
      },
      children: [
        new xb.UIButton({
          label: 'Open 2nd Window',
          icon: 'view_carousel',
          disabled: snapshot.windows.length >= 3,
          style: {
            flexGrow: 1,
            height: 40,
            fontSize: 14,
            borderRadius: 12,
            backgroundColor: palette.cardBg,
            color: palette.textPrimary,
          },
          onClick: () => this.store.openWindow({incognito: false}),
        }),
        new xb.UIButton({
          label: '3D Keyboard',
          icon: 'keyboard',
          style: {
            flexGrow: 1,
            height: 40,
            fontSize: 14,
            borderRadius: 12,
            backgroundColor: palette.cardBg,
            color: palette.textPrimary,
          },
          onClick: () => this.store.toggleKeyboard(),
        }),
        new xb.UIButton({
          label: 'Settings',
          icon: 'settings',
          style: {
            flexGrow: 1,
            height: 40,
            fontSize: 14,
            borderRadius: 12,
            backgroundColor: palette.cardBg,
            color: palette.textPrimary,
          },
          onClick: () => this.store.navigate(this.windowId, INTERNAL_URLS.SETTINGS),
        }),
      ],
    });
    this.contentColumn.add(workspaceRow);
  }

  private renderBookmarksManager(
    snapshot: BrowserSnapshot,
    palette: Palette,
    scale: number,
  ): void {
    this.contentColumn.add(
      new xb.UIText({
        text: `Bookmarks Manager (${snapshot.bookmarks.length})`,
        pointerEvents: 'none',
        style: {
          fontSize: Math.round(26 * scale),
          fontWeight: 'bold',
          color: palette.textPrimary,
        },
      }),
    );

    if (snapshot.bookmarks.length === 0) {
      this.contentColumn.add(
        new xb.UIText({
          text: 'No bookmarks saved yet. Tap the star icon in the address bar on any site to save it.',
          pointerEvents: 'none',
          style: {fontSize: Math.round(15 * scale), color: palette.textMuted},
        }),
      );
      return;
    }

    for (const bm of snapshot.bookmarks) {
      const row = new xb.UIPanel({
        style: {
          width: '100%',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          padding: 12,
          borderRadius: 14,
          backgroundColor: palette.cardBg,
          borderWidth: 1,
          borderColor: palette.border,
        },
        children: [
          new xb.UIIcon({
            icon: bm.icon || 'bookmark',
            pointerEvents: 'none',
            style: {width: 22, height: 22, color: palette.accent, flexShrink: 0},
          }),
          new xb.UIPanel({
            pointerEvents: 'none',
            style: {flexGrow: 1, flexDirection: 'column', gap: 2},
            children: [
              new xb.UIText({
                text: bm.title,
                pointerEvents: 'none',
                style: {
                  fontSize: Math.round(16 * scale),
                  fontWeight: 'bold',
                  color: palette.textPrimary,
                },
              }),
              new xb.UIText({
                text: bm.url,
                pointerEvents: 'none',
                style: {fontSize: Math.round(13 * scale), color: palette.textMuted},
              }),
            ],
          }),
          new xb.UIButton({
            label: 'Open',
            style: {
              height: 34,
              paddingLeft: 12,
              paddingRight: 12,
              fontSize: 13,
              borderRadius: 10,
              backgroundColor: palette.accent,
              color: '#ffffff',
            },
            onClick: () => this.store.navigate(this.windowId, bm.url),
          }),
          new xb.UIButton({
            icon: 'delete',
            ariaLabel: `Delete bookmark ${bm.title}`,
            style: {
              width: 34,
              height: 34,
              padding: 0,
              borderRadius: 10,
              backgroundColor: 'rgba(239,68,68,0.2)',
              color: '#fca5a5',
            },
            onClick: () => this.store.removeBookmark(bm.id),
          }),
        ],
      });
      this.contentColumn.add(row);
    }
  }

  private renderHistoryManager(
    snapshot: BrowserSnapshot,
    palette: Palette,
    scale: number,
  ): void {
    const header = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      },
      children: [
        new xb.UIText({
          text: `Browsing History (${snapshot.history.length})`,
          pointerEvents: 'none',
          style: {
            fontSize: Math.round(26 * scale),
            fontWeight: 'bold',
            color: palette.textPrimary,
          },
        }),
        new xb.UIButton({
          label: 'Clear History',
          icon: 'delete_sweep',
          disabled: snapshot.history.length === 0,
          style: {
            height: 36,
            paddingLeft: 12,
            paddingRight: 12,
            fontSize: 13,
            borderRadius: 10,
            backgroundColor: 'rgba(239,68,68,0.24)',
            color: '#fecaca',
          },
          onClick: () => this.store.clearHistory(),
        }),
      ],
    });
    this.contentColumn.add(header);

    if (snapshot.history.length === 0) {
      this.contentColumn.add(
        new xb.UIText({
          text: 'Your browsing history is empty. Pages visited in standard windows appear here automatically.',
          pointerEvents: 'none',
          style: {fontSize: Math.round(15 * scale), color: palette.textMuted},
        }),
      );
      return;
    }

    for (const item of snapshot.history.slice(0, 18)) {
      const timeLabel = new Date(item.visitedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.contentColumn.add(
        new xb.UIButton({
          ariaLabel: `Revisit ${item.title}`,
          style: {
            width: '100%',
            padding: 12,
            borderRadius: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            backgroundColor: palette.cardBg,
            borderWidth: 1,
            borderColor: palette.border,
          },
          children: [
            new xb.UIText({
              text: timeLabel,
              pointerEvents: 'none',
              style: {fontSize: 13, color: palette.textMuted, flexShrink: 0},
            }),
            new xb.UIIcon({
              icon: item.icon || 'public',
              pointerEvents: 'none',
              style: {width: 18, height: 18, color: palette.accent, flexShrink: 0},
            }),
            new xb.UIPanel({
              pointerEvents: 'none',
              style: {flexGrow: 1, flexDirection: 'column', gap: 2},
              children: [
                new xb.UIText({
                  text: item.title,
                  pointerEvents: 'none',
                  style: {
                    fontSize: Math.round(15 * scale),
                    fontWeight: 'bold',
                    color: palette.textPrimary,
                  },
                }),
                new xb.UIText({
                  text: item.url,
                  pointerEvents: 'none',
                  style: {fontSize: Math.round(12 * scale), color: palette.textMuted},
                }),
              ],
            }),
          ],
          onClick: () => this.store.navigate(this.windowId, item.url),
        }),
      );
    }
  }

  private renderGpuDiagnostics(
    snapshot: BrowserSnapshot,
    palette: Palette,
    scale: number,
  ): void {
    const diag = snapshot.diagnostics;
    this.contentColumn.add(
      new xb.UIText({
        text: 'chrome://gpu - WebGPU & Quest 3S Diagnostics',
        pointerEvents: 'none',
        style: {
          fontSize: Math.round(24 * scale),
          fontWeight: 'bold',
          color: palette.textPrimary,
        },
      }),
    );

    const rows: Array<[string, string, string]> = [
      ['Active XR Renderer', diag.activeBackend, '#22c55e'],
      [
        'WebGPU Hardware (navigator.gpu)',
        diag.hasNavigatorGpu ? 'Detected (Ready)' : 'Unavailable on this host',
        diag.hasNavigatorGpu ? '#22c55e' : '#f59e0b',
      ],
      [
        'WebXR Device API',
        diag.hasWebXr ? 'Supported (immersive-ar / vr)' : 'Desktop Simulator Mode',
        diag.hasWebXr ? '#22c55e' : '#38bdf8',
      ],
      ['GPU Adapter', diag.adapterInfo, palette.textPrimary],
      [
        'Quest 3S Target Frame Rate',
        `${diag.targetFps} Hz | Framebuffer ${diag.framebufferScale.toFixed(2)}x`,
        '#a855f7',
      ],
      ['Spatial UI Typography', 'MSDF Vector + CJK Canvas Fallback (Active)', '#22c55e'],
    ];

    for (const [label, value, color] of rows) {
      this.contentColumn.add(
        new xb.UIPanel({
          pointerEvents: 'none',
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: 12,
            borderRadius: 12,
            backgroundColor: palette.cardBg,
            borderWidth: 1,
            borderColor: palette.border,
          },
          children: [
            new xb.UIText({
              text: label,
              pointerEvents: 'none',
              style: {fontSize: Math.round(14 * scale), color: palette.textMuted},
            }),
            new xb.UIText({
              text: value,
              pointerEvents: 'none',
              style: {
                fontSize: Math.round(14 * scale),
                fontWeight: 'bold',
                color,
                textAlign: 'right',
              },
            }),
          ],
        }),
      );
    }
  }

  private renderSettingsPage(
    snapshot: BrowserSnapshot,
    palette: Palette,
    scale: number,
  ): void {
    const {settings} = snapshot;
    this.contentColumn.add(
      new xb.UIText({
        text: 'PrismXR Settings',
        pointerEvents: 'none',
        style: {
          fontSize: Math.round(26 * scale),
          fontWeight: 'bold',
          color: palette.textPrimary,
        },
      }),
    );

    this.contentColumn.add(
      this.makeSettingCard(
        'Default Search Engine',
        'Used when typing queries into the omnibox.',
        palette,
        scale,
        new xb.UIPanel({
          style: {flexDirection: 'row', gap: 8},
          children: (['google', 'duckduckgo', 'bing'] as const).map((eng) =>
            new xb.UIButton({
              label: SEARCH_ENGINE_LABELS[eng],
              style: {
                flexGrow: 1,
                height: 36,
                fontSize: 13,
                borderRadius: 10,
                backgroundColor:
                  settings.searchEngine === eng
                    ? palette.accent
                    : 'rgba(255,255,255,0.08)',
                color: settings.searchEngine === eng ? '#ffffff' : palette.textPrimary,
              },
              onClick: () => this.store.setSearchEngine(eng),
            }),
          ),
        }),
      ),
    );

    this.contentColumn.add(
      this.makeSettingCard(
        'Spatial Browser Theme',
        'Switch between dark glass, Chrome light, and Quest midnight.',
        palette,
        scale,
        new xb.UIPanel({
          style: {flexDirection: 'row', gap: 8},
          children: (
            [
              ['chromeDark', 'Dark Glass'],
              ['chromeLight', 'Chrome Light'],
              ['questMidnight', 'Quest Midnight'],
            ] as const
          ).map(([id, label]) =>
            new xb.UIButton({
              label,
              style: {
                flexGrow: 1,
                height: 36,
                fontSize: 13,
                borderRadius: 10,
                backgroundColor:
                  settings.theme === id ? palette.accent : 'rgba(255,255,255,0.08)',
                color: settings.theme === id ? '#ffffff' : palette.textPrimary,
              },
              onClick: () => this.store.setTheme(id),
            }),
          ),
        }),
      ),
    );

    this.contentColumn.add(
      this.makeSettingCard(
        'Quest 3S Space Mode',
        'Toggle between Virtual Studio Sanctuary and AR Passthrough.',
        palette,
        scale,
        new xb.UIPanel({
          style: {flexDirection: 'row', gap: 8},
          children: [
            new xb.UIButton({
              label: 'VR Studio',
              icon: 'vrpano',
              style: {
                flexGrow: 1,
                height: 36,
                fontSize: 13,
                borderRadius: 10,
                backgroundColor:
                  settings.environmentMode === 'studio'
                    ? palette.accent
                    : 'rgba(255,255,255,0.08)',
                color: settings.environmentMode === 'studio' ? '#ffffff' : palette.textPrimary,
              },
              onClick: () => this.store.setEnvironmentMode('studio'),
            }),
            new xb.UIButton({
              label: 'AR Passthrough',
              icon: 'view_in_ar',
              style: {
                flexGrow: 1,
                height: 36,
                fontSize: 13,
                borderRadius: 10,
                backgroundColor:
                  settings.environmentMode === 'passthrough'
                    ? palette.accent
                    : 'rgba(255,255,255,0.08)',
                color:
                  settings.environmentMode === 'passthrough' ? '#ffffff' : palette.textPrimary,
              },
              onClick: () => this.store.setEnvironmentMode('passthrough'),
            }),
          ],
        }),
      ),
    );

    const arcSlider = new xb.UISlider({
      ariaLabel: 'Browser arc viewing distance',
      min: 1.05,
      max: 1.65,
      step: 0.05,
      value: settings.arcRadius,
      style: {width: '100%', height: 32},
      onChange: (value) => this.store.updateSettings({arcRadius: value}),
    });
    this.contentColumn.add(
      this.makeSettingCard(
        `Window Arc Distance (${settings.arcRadius.toFixed(2)} m)`,
        'Adjust ergonomic reading distance for Quest 3S comfort.',
        palette,
        scale,
        arcSlider,
      ),
    );
  }

  private makeSettingCard(
    title: string,
    description: string,
    palette: Palette,
    scale: number,
    control: xb.UIElement,
  ): xb.UIPanel {
    return new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 8,
        padding: 14,
        borderRadius: 14,
        backgroundColor: palette.cardBg,
        borderWidth: 1,
        borderColor: palette.border,
      },
      children: [
        new xb.UIText({
          text: title,
          pointerEvents: 'none',
          style: {
            fontSize: Math.round(16 * scale),
            fontWeight: 'bold',
            color: palette.textPrimary,
          },
        }),
        new xb.UIText({
          text: description,
          pointerEvents: 'none',
          style: {fontSize: Math.round(13 * scale), color: palette.textMuted},
        }),
        control,
      ],
    });
  }

  private renderSiteDocument(
    doc: SiteDocument,
    palette: Palette,
    scale: number,
  ): void {
    for (const block of doc.blocks) {
      this.appendPageBlock(block, doc.accentColor || palette.accent, palette, scale);
    }
  }

  private appendPageBlock(
    block: PageBlock,
    accent: string,
    palette: Palette,
    scale: number,
  ): void {
    if (block.kind === 'hero') {
      const tex = getSiteBannerTexture(block.bannerId ?? 'reader', block.accent ?? accent);
      const hero = new xb.UIPanel({
        style: {
          position: 'relative',
          width: '100%',
          height: 146,
          flexDirection: 'column',
          alignItems: 'flex-start',
          borderRadius: 16,
          overflow: 'hidden',
          padding: 18,
          justifyContent: 'flex-end',
          gap: 6,
          backgroundColor: '#101828',
        },
        children: [
          new xb.UIImage({
            src: tex,
            ariaLabel: block.title ?? 'Article banner',
            pointerEvents: 'none',
            style: {
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            },
          }),
          new xb.UIText({
            text: block.title ?? '',
            pointerEvents: 'none',
            style: {
              fontSize: Math.round(28 * scale),
              fontWeight: 'bold',
              color: '#ffffff',
              zIndex: 1,
            },
          }),
          new xb.UIText({
            text: block.subtitle ?? '',
            pointerEvents: 'none',
            style: {
              fontSize: Math.round(14 * scale),
              color: '#cbd5e1',
              zIndex: 1,
            },
          }),
        ],
      });
      this.contentColumn.add(hero);
      return;
    }

    if (block.kind === 'metrics' && block.metrics) {
      this.contentColumn.add(
        new xb.UIPanel({
          pointerEvents: 'none',
          style: {width: '100%', flexDirection: 'row', gap: 10},
          children: block.metrics.map(
            (m) =>
              new xb.UIPanel({
                pointerEvents: 'none',
                style: {
                  flexGrow: 1,
                  flexBasis: 0,
                  padding: 12,
                  borderRadius: 12,
                  flexDirection: 'column',
                  gap: 4,
                  backgroundColor: palette.cardBg,
                  borderWidth: 1,
                  borderColor: palette.border,
                },
                children: [
                  new xb.UIText({
                    text: m.label,
                    pointerEvents: 'none',
                    style: {fontSize: Math.round(12 * scale), color: palette.textMuted},
                  }),
                  new xb.UIText({
                    text: m.value,
                    pointerEvents: 'none',
                    style: {
                      fontSize: Math.round(17 * scale),
                      fontWeight: 'bold',
                      color: m.accent ?? palette.accent,
                    },
                  }),
                ],
              }),
          ),
        }),
      );
      return;
    }

    if (block.kind === 'heading') {
      this.contentColumn.add(
        new xb.UIText({
          text: block.text ?? '',
          pointerEvents: 'none',
          style: {
            fontSize: Math.round(20 * scale),
            fontWeight: 'bold',
            color: palette.textPrimary,
            paddingTop: 4,
          },
        }),
      );
      return;
    }

    if (block.kind === 'paragraph') {
      this.contentColumn.add(
        new xb.UIText({
          text: block.text ?? '',
          pointerEvents: 'none',
          style: {
            fontSize: Math.round(15 * scale),
            lineHeight: 1.5,
            color: palette.textPrimary,
          },
        }),
      );
      return;
    }

    if (block.kind === 'callout') {
      this.contentColumn.add(
        new xb.UIPanel({
          pointerEvents: 'none',
          style: {
            width: '100%',
            padding: 14,
            borderRadius: 14,
            flexDirection: 'column',
            gap: 6,
            backgroundColor: palette.cardBg,
            borderWidth: 1,
            borderColor: block.accent ?? accent,
          },
          children: [
            new xb.UIText({
              text: block.title ?? '',
              pointerEvents: 'none',
              style: {
                fontSize: Math.round(15 * scale),
                fontWeight: 'bold',
                color: block.accent ?? accent,
              },
            }),
            new xb.UIText({
              text: block.text ?? '',
              pointerEvents: 'none',
              style: {
                fontSize: Math.round(14 * scale),
                lineHeight: 1.45,
                color: palette.textPrimary,
              },
            }),
          ],
        }),
      );
      return;
    }

    if (block.kind === 'code') {
      this.contentColumn.add(
        new xb.UIPanel({
          pointerEvents: 'none',
          style: {
            width: '100%',
            padding: 14,
            borderRadius: 12,
            backgroundColor: '#0a0e18',
            borderWidth: 1,
            borderColor: 'rgba(148,174,224,0.2)',
          },
          children: [
            new xb.UIText({
              text: block.text ?? '',
              pointerEvents: 'none',
              style: {
                fontSize: Math.round(13 * scale),
                lineHeight: 1.4,
                color: '#93c5fd',
                whiteSpace: 'pre-line',
              },
            }),
          ],
        }),
      );
      return;
    }

    if (block.kind === 'list' && block.items) {
      this.contentColumn.add(
        new xb.UIPanel({
          pointerEvents: 'none',
          style: {width: '100%', flexDirection: 'column', gap: 8},
          children: block.items.map(
            (item) =>
              new xb.UIText({
                text: `-  ${item}`,
                pointerEvents: 'none',
                style: {
                  fontSize: Math.round(15 * scale),
                  lineHeight: 1.45,
                  color: palette.textPrimary,
                },
              }),
          ),
        }),
      );
      return;
    }

    if (block.kind === 'links' && block.links) {
      for (const link of block.links) {
        this.contentColumn.add(
          new xb.UIButton({
            ariaLabel: `Navigate to ${link.label}`,
            style: {
              width: '100%',
              padding: 14,
              borderRadius: 14,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              backgroundColor: palette.cardBg,
              borderWidth: 1,
              borderColor: palette.border,
              ':hover': {backgroundColor: 'rgba(79,140,255,0.2)'},
            },
            children: [
              new xb.UIIcon({
                icon: link.icon || 'open_in_new',
                pointerEvents: 'none',
                style: {width: 22, height: 22, color: accent, flexShrink: 0},
              }),
              new xb.UIPanel({
                pointerEvents: 'none',
                style: {flexGrow: 1, flexDirection: 'column', gap: 3},
                children: [
                  new xb.UIText({
                    text: link.label,
                    pointerEvents: 'none',
                    style: {
                      fontSize: Math.round(16 * scale),
                      fontWeight: 'bold',
                      color: palette.textPrimary,
                    },
                  }),
                  new xb.UIText({
                    text: link.description,
                    pointerEvents: 'none',
                    style: {
                      fontSize: Math.round(13 * scale),
                      lineHeight: 1.35,
                      color: palette.textMuted,
                    },
                  }),
                ],
              }),
              new xb.UIIcon({
                icon: 'chevron_right',
                pointerEvents: 'none',
                style: {width: 20, height: 20, color: palette.textMuted, flexShrink: 0},
              }),
            ],
            onClick: () => {
              this.onFocusWindow(this.windowId);
              this.store.navigate(this.windowId, link.url);
            },
          }),
        );
      }
    }
  }

  private scheduleLoadFinish(tabId: string, url: string): void {
    if (this.loadingAnimTimer !== null) {
      window.clearTimeout(this.loadingAnimTimer);
    }

    const fetchId = ++this.liveFetchVersion;

    // 1. Live multi-source search
    const searchQuery = parseSearchQuery(url);
    if (searchQuery !== null && !this.liveSearchCache.has(url)) {
      void searchLiveWeb(searchQuery).then((hits) => {
        if (fetchId !== this.liveFetchVersion) return;
        this.liveSearchCache.set(url, hits);
        this.lastRenderedPageKey = '';
        this.store.finishTabLoad(this.windowId, tabId);
      });
    }

    // 2. Live YouTube oEmbed metadata
    const ytId = extractYouTubeVideoId(url);
    if (ytId && !this.liveYouTubeCache.has(url)) {
      void fetchYouTubeVideoInfo(ytId).then((info) => {
        if (fetchId !== this.liveFetchVersion || !info) return;
        this.liveYouTubeCache.set(url, info);
        this.lastRenderedPageKey = '';
        this.store.finishTabLoad(this.windowId, tabId, `${info.title} - YouTube`);
      });
    }

    // 3. Live GitHub repository metadata
    const ghRepo = extractGitHubRepo(url);
    if (ghRepo && !this.liveGitHubCache.has(url)) {
      void fetchLiveGitHubRepo(ghRepo.owner, ghRepo.repo).then((repoData) => {
        if (fetchId !== this.liveFetchVersion || !repoData) return;
        this.liveGitHubCache.set(url, repoData);
        this.lastRenderedPageKey = '';
        this.store.finishTabLoad(this.windowId, tabId, `${repoData.fullName} - GitHub`);
      });
    }

    // 4. Live Wikipedia article reader (EN / ZH / any language)
    const wiki = extractWikipediaTopic(url);
    if (wiki && !getBuiltinSite(url) && !this.liveWikiCache.has(url)) {
      void fetchLiveWikipediaArticle(wiki.title, wiki.lang).then((article) => {
        if (fetchId !== this.liveFetchVersion || !article) return;
        this.liveWikiCache.set(url, article);
        this.lastRenderedPageKey = '';
        this.store.finishTabLoad(this.windowId, tabId, `${article.title} - Wikipedia`);
      });
    }

    this.loadingAnimTimer = window.setTimeout(() => {
      this.loadingAnimTimer = null;
      this.progressBar.value = 100;
      this.store.finishTabLoad(this.windowId, tabId);
    }, 240);
  }

  dispose() {
    window.removeEventListener('keydown', this.physicalKeyListener);
    this.webViewport.dispose();
    if (this.loadingAnimTimer !== null) {
      window.clearTimeout(this.loadingAnimTimer);
      this.loadingAnimTimer = null;
    }
  }
}

function clearChildren(parent: xb.UIElement): void {
  while (parent.children.length > 0) {
    parent.remove(parent.children[0]);
  }
}

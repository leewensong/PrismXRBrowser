import type {BrowserStore} from '../browser/browserStore';
import type {BrowserSnapshot} from '../browser/types';
import {
  formatDisplayUrl,
  INTERNAL_URLS,
  isValidBookmarkableUrl,
} from '../browser/urlUtils';

export interface CompanionHudActions {
  onSnapArc: () => void;
}

/**
 * Compact, collapsible bottom control dock + minimal top-left spec badge for
 * desktop simulator preview. Zero popup iframe overlays — all live web pages
 * render directly inside the 3D WebXR spatial browser windows.
 */
export class DesktopCompanionHud {
  private readonly store: BrowserStore;
  private readonly actions: CompanionHudActions;
  private readonly root: HTMLDivElement;
  private readonly badge: HTMLDivElement;
  private readonly dockWrap: HTMLDivElement;
  private readonly collapseBtn: HTMLButtonElement;
  private readonly dockBar: HTMLElement;
  private readonly urlForm: HTMLFormElement;
  private readonly urlInput: HTMLInputElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly forwardBtn: HTMLButtonElement;
  private readonly starBtn: HTMLButtonElement;
  private readonly newTabBtn: HTMLButtonElement;
  private readonly newWinBtn: HTMLButtonElement;
  private readonly incognitoBtn: HTMLButtonElement;
  private readonly keyboardBtn: HTMLButtonElement;
  private readonly envBtn: HTMLButtonElement;
  private readonly backendBadge: HTMLSpanElement;
  private readonly tabMeta: HTMLSpanElement;

  private collapsed = false;
  private visible = false;
  private unsubscribe?: () => void;
  private keyListener: (e: KeyboardEvent) => void;

  constructor(store: BrowserStore, actions: CompanionHudActions) {
    this.store = store;
    this.actions = actions;

    this.root = document.createElement('div');
    this.root.className = 'prism-hud-root';
    this.root.hidden = true;

    // Minimal top-left title & renderer spec badge
    this.badge = document.createElement('div');
    this.badge.className = 'prism-spec-badge';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'prism-spec-title';
    titleSpan.textContent = 'PrismXR';
    this.backendBadge = document.createElement('span');
    this.backendBadge.className = 'prism-spec-chip';
    this.backendBadge.textContent = 'WebXR Chromium 3D · Quest 3S';
    this.tabMeta = document.createElement('span');
    this.tabMeta.className = 'prism-spec-meta';
    this.tabMeta.textContent = '1 window · 1 tab';
    this.collapseBtn = document.createElement('button');
    this.collapseBtn.type = 'button';
    this.collapseBtn.className = 'prism-collapse-btn';
    this.collapseBtn.setAttribute('aria-expanded', 'true');
    this.collapseBtn.textContent = 'Hide Dock';
    this.collapseBtn.addEventListener('click', () => this.toggleCollapsed());

    this.badge.append(titleSpan, this.backendBadge, this.tabMeta, this.collapseBtn);

    // Collapsible bottom dock container
    this.dockWrap = document.createElement('div');
    this.dockWrap.className = 'prism-dock-wrap';

    this.dockBar = document.createElement('nav');
    this.dockBar.className = 'prism-dock-bar';
    this.dockBar.setAttribute('aria-label', 'Spatial browser quick controls');

    // Navigation buttons
    this.backBtn = this.makeBtn('←', 'Go back', () => {
      this.store.goBack(this.store.getActiveWindow().id);
    });
    this.forwardBtn = this.makeBtn('→', 'Go forward', () => {
      this.store.goForward(this.store.getActiveWindow().id);
    });

    // Omnibox form
    this.urlForm = document.createElement('form');
    this.urlForm.className = 'prism-url-form';
    this.urlInput = document.createElement('input');
    this.urlInput.type = 'text';
    this.urlInput.className = 'prism-url-input';
    this.urlInput.setAttribute('aria-label', 'Browser address bar');
    this.urlInput.placeholder = 'Search or enter URL (e.g. google.com, youtube.com, github.com)';

    const goBtn = this.makeBtn('Go', 'Navigate to URL or search', () => {});
    goBtn.type = 'submit';
    goBtn.classList.add('prism-btn-primary');

    this.urlForm.append(this.urlInput, goBtn);
    this.urlForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const winId = this.store.getActiveWindow().id;
      this.store.navigate(winId, this.urlInput.value);
      this.urlInput.blur();
    });

    this.starBtn = this.makeBtn('☆', 'Toggle bookmark for current page', () => {
      this.store.toggleBookmark(this.store.getActiveWindow().id);
    });

    this.newTabBtn = this.makeBtn('+ Tab', 'Open new tab', () => {
      this.store.openTab(this.store.getActiveWindow().id, INTERNAL_URLS.NEW_TAB, true);
    });

    this.newWinBtn = this.makeBtn('+ Window', 'Open new spatial browser window', () => {
      this.store.openWindow({incognito: false});
    });

    this.incognitoBtn = this.makeBtn('Incognito', 'Open new Incognito window', () => {
      this.store.openWindow({incognito: true});
    });

    this.keyboardBtn = this.makeBtn('Keyboard', 'Toggle 3D virtual keyboard', () => {
      this.store.toggleKeyboard();
    });

    const gpuBtn = this.makeBtn('GPU', 'Open WebGPU diagnostics', () => {
      this.store.navigate(this.store.getActiveWindow().id, INTERNAL_URLS.GPU);
    });

    const bookmarksBtn = this.makeBtn('Bookmarks', 'Open bookmarks manager', () => {
      this.store.navigate(this.store.getActiveWindow().id, INTERNAL_URLS.BOOKMARKS);
    });

    const historyBtn = this.makeBtn('History', 'Open browsing history', () => {
      this.store.navigate(this.store.getActiveWindow().id, INTERNAL_URLS.HISTORY);
    });

    this.envBtn = this.makeBtn('AR Space', 'Toggle VR studio or AR passthrough', () => {
      const current = this.store.getSnapshot().settings.environmentMode;
      this.store.setEnvironmentMode(current === 'studio' ? 'passthrough' : 'studio');
    });

    const snapBtn = this.makeBtn('Snap Arc', 'Snap spatial windows into curved arc', () => {
      this.actions.onSnapArc();
    });

    this.dockBar.append(
      this.backBtn,
      this.forwardBtn,
      this.urlForm,
      this.starBtn,
      this.newTabBtn,
      this.newWinBtn,
      this.incognitoBtn,
      this.keyboardBtn,
      bookmarksBtn,
      historyBtn,
      gpuBtn,
      this.envBtn,
      snapBtn,
    );

    this.dockWrap.append(this.dockBar);
    this.root.append(this.badge, this.dockWrap);
    document.body.appendChild(this.root);

    this.keyListener = (event: KeyboardEvent) => {
      if (
        document.activeElement === this.urlInput ||
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA'
      ) {
        return;
      }
      if (event.key === 'h' || event.key === 'H') {
        this.toggleCollapsed();
      }
    };
    window.addEventListener('keydown', this.keyListener);

    this.unsubscribe = this.store.subscribe((snapshot) => this.sync(snapshot));
    this.sync(this.store.getSnapshot());
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.hidden = !visible;
    document.body.dataset.state = visible ? 'browsing' : 'launch';
  }

  toggleCollapsed(): void {
    this.collapsed = !this.collapsed;
    this.dockBar.hidden = this.collapsed;
    this.dockWrap.classList.toggle('is-collapsed', this.collapsed);
    this.collapseBtn.setAttribute('aria-expanded', String(!this.collapsed));
    this.collapseBtn.textContent = this.collapsed ? 'Show Dock' : 'Hide Dock';
    document.body.dataset.hudCollapsed = String(this.collapsed);
  }

  private sync(snapshot: BrowserSnapshot): void {
    const win =
      snapshot.windows.find((w) => w.id === snapshot.activeWindowId) ??
      snapshot.windows[0];
    const tab = win.tabs.find((t) => t.id === win.activeTabId) ?? win.tabs[0];

    this.backBtn.disabled = tab.historyIndex <= 0;
    this.forwardBtn.disabled = tab.historyIndex >= tab.historyStack.length - 1;

    if (document.activeElement !== this.urlInput) {
      this.urlInput.value = formatDisplayUrl(tab.url);
    }

    const bookmarked = this.store.isBookmarked(tab.url);
    this.starBtn.disabled = !isValidBookmarkableUrl(tab.url);
    this.starBtn.textContent = bookmarked ? '★' : '☆';
    this.starBtn.classList.toggle('is-starred', bookmarked);

    this.newWinBtn.disabled = snapshot.windows.length >= 3;
    this.incognitoBtn.disabled = snapshot.windows.length >= 3;
    this.keyboardBtn.classList.toggle('is-active', snapshot.keyboardVisible);

    this.envBtn.textContent =
      snapshot.settings.environmentMode === 'studio' ? 'AR Space' : 'VR Studio';

    this.backendBadge.textContent =
      snapshot.diagnostics.activeBackend === 'WebGPU'
        ? 'WebGPU 3D · Quest 3S'
        : 'WebXR Chromium 3D · Quest 3S';

    const winWord = snapshot.windows.length === 1 ? 'window' : 'windows';
    const tabWord = win.tabs.length === 1 ? 'tab' : 'tabs';
    this.tabMeta.textContent = `${snapshot.windows.length} ${winWord} · ${win.tabs.length} ${tabWord}${win.incognito ? ' · Incognito' : ''}`;

    // Expose verifiable DOM state attributes for inspection
    document.body.dataset.activeUrl = tab.url;
    document.body.dataset.activeTitle = tab.title;
    document.body.dataset.windowCount = String(snapshot.windows.length);
    document.body.dataset.tabCount = String(win.tabs.length);
    document.body.dataset.bookmarkCount = String(snapshot.bookmarks.length);
    document.body.dataset.historyCount = String(snapshot.history.length);
    document.body.dataset.incognito = String(win.incognito);
    document.body.dataset.keyboardOpen = String(snapshot.keyboardVisible);
    document.body.dataset.backend = snapshot.diagnostics.activeBackend;
    if (this.visible) {
      document.body.dataset.state = 'browsing';
    }
  }

  private makeBtn(
    label: string,
    ariaLabel: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'prism-btn';
    btn.textContent = label;
    btn.setAttribute('aria-label', ariaLabel);
    btn.addEventListener('click', onClick);
    return btn;
  }

  dispose(): void {
    this.unsubscribe?.();
    window.removeEventListener('keydown', this.keyListener);
    this.root.remove();
  }
}

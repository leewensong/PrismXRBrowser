import fs from 'node:fs';
import path from 'node:path';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Page,
} from 'playwright-core';
import {
  assertPublicHostname,
  clampCoord,
  clampDelta,
  validatePublicUrl,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
} from './urlSecurity.ts';

const MAX_ACTIVE_SESSIONS = 6;
const SESSION_IDLE_MS = 10 * 60 * 1000;
const DETACH_GRACE_MS = 35 * 1000;

const ALLOWED_KEYS = new Set([
  'Enter',
  'Backspace',
  'Tab',
  'Escape',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Space',
]);

export interface RemotePageState {
  type: 'state';
  tabId: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  viewportWidth: number;
  viewportHeight: number;
  error?: string;
}

export interface SessionListener {
  onFrame: (jpegBuffer: Buffer) => void;
  onState: (state: RemotePageState) => void;
}

interface RemoteTabSession {
  tabId: string;
  incognito: boolean;
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  listeners: Set<SessionListener>;
  lastUsedAt: number;
  detachTimer: NodeJS.Timeout | null;
  lastFrame: Buffer | null;
  lastState: RemotePageState;
  screencastActive: boolean;
  disposed: boolean;
  navVersion: number;
}

function resolveChromiumExecutable(): string | undefined {
  const candidates: string[] = [];
  if (process.env.CHROMIUM_EXECUTABLE_PATH) {
    candidates.push(process.env.CHROMIUM_EXECUTABLE_PATH);
  }
  candidates.push(
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  );

  // Scan /ms-playwright for any installed chromium or headless_shell binary
  try {
    if (fs.existsSync('/ms-playwright')) {
      for (const entry of fs.readdirSync('/ms-playwright')) {
        if (entry.startsWith('chromium')) {
          const base = path.join('/ms-playwright', entry);
          candidates.push(
            path.join(base, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
            path.join(base, 'chrome-linux', 'chrome'),
            path.join(base, 'chrome-linux64', 'chrome'),
          );
        }
      }
    }
  } catch {
    // Ignore scan errors and fall back to Playwright default
  }

  candidates.push(
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  );

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Continue checking
    }
  }

  return undefined;
}

/**
 * Manages real headless Chromium pages and streams live CDP screencast JPEG
 * frames directly to WebXR clients so real websites render natively on 3D
 * WebGL/WebGPU textures inside immersive VR/AR sessions (e.g. Meta Quest 3S).
 */
export class RemoteChromiumEngine {
  private browserPromise: Promise<Browser> | null = null;
  private sharedNormalContext: BrowserContext | null = null;
  private sessions = new Map<string, RemoteTabSession>();
  private dnsCache = new Map<string, {ok: boolean; expiresAt: number}>();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    this.cleanupInterval = setInterval(() => {
      void this.evictIdleSessions();
    }, 30_000);
    this.cleanupInterval.unref();
  }

  private async getBrowser(): Promise<Browser> {
    if (!this.browserPromise) {
      const executablePath = resolveChromiumExecutable();
      this.browserPromise = chromium
        .launch({
          headless: true,
          executablePath,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-blink-features=AutomationControlled',
            '--autoplay-policy=no-user-gesture-required',
          ],
        })
        .catch((err) => {
          this.browserPromise = null;
          throw err;
        });
    }
    return this.browserPromise;
  }

  private async createSafeContext(incognito: boolean): Promise<BrowserContext> {
    const browser = await this.getBrowser();
    if (!incognito && this.sharedNormalContext) {
      return this.sharedNormalContext;
    }

    const context = await browser.newContext({
      viewport: {width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT},
      deviceScaleFactor: 1,
      locale: 'en-US',
      colorScheme: 'dark',
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    });

    // Enforce SSRF & private-network isolation on every outbound request/redirect
    await context.route('**/*', async (route) => {
      const req = route.request();
      const url = req.url();
      if (url.startsWith('data:') || url.startsWith('blob:') || url === 'about:blank') {
        await route.continue();
        return;
      }
      const structural = validatePublicUrl(url);
      if (!structural.ok) {
        await route.abort('blockedbyclient');
        return;
      }

      const cached = this.dnsCache.get(structural.hostname);
      const now = Date.now();
      if (cached && cached.expiresAt > now) {
        if (cached.ok) {
          await route.continue();
        } else {
          await route.abort('blockedbyclient');
        }
        return;
      }

      const checked = await assertPublicHostname(url);
      this.dnsCache.set(structural.hostname, {
        ok: checked.ok,
        expiresAt: now + 60_000,
      });
      if (!checked.ok) {
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });

    if (!incognito) {
      this.sharedNormalContext = context;
    }
    return context;
  }

  async attachListener(
    tabId: string,
    incognito: boolean,
    listener: SessionListener,
  ): Promise<RemoteTabSession> {
    let session = this.sessions.get(tabId);
    if (!session || session.disposed) {
      session = await this.createSession(tabId, incognito);
    }
    if (session.detachTimer) {
      clearTimeout(session.detachTimer);
      session.detachTimer = null;
    }
    session.lastUsedAt = Date.now();
    session.listeners.add(listener);

    // Send latest known state + frame immediately to new subscriber
    listener.onState(session.lastState);
    if (session.lastFrame) {
      listener.onFrame(session.lastFrame);
    }

    await this.ensureScreencast(session, true);
    return session;
  }

  detachListener(tabId: string, listener: SessionListener): void {
    const session = this.sessions.get(tabId);
    if (!session) return;
    session.listeners.delete(listener);
    if (session.listeners.size === 0) {
      void this.ensureScreencast(session, false);
      if (session.detachTimer) clearTimeout(session.detachTimer);
      session.detachTimer = setTimeout(() => {
        if (session.listeners.size === 0) {
          void this.closeSession(tabId);
        }
      }, DETACH_GRACE_MS);
    }
  }

  private async createSession(
    tabId: string,
    incognito: boolean,
  ): Promise<RemoteTabSession> {
    // Evict oldest session if at capacity
    if (this.sessions.size >= MAX_ACTIVE_SESSIONS) {
      let oldestId: string | null = null;
      let oldestTime = Infinity;
      for (const [id, sess] of this.sessions.entries()) {
        if (sess.lastUsedAt < oldestTime) {
          oldestTime = sess.lastUsedAt;
          oldestId = id;
        }
      }
      if (oldestId) {
        await this.closeSession(oldestId);
      }
    }

    const context = await this.createSafeContext(incognito);
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(18_000);
    page.setDefaultTimeout(10_000);

    // Keep popups (target="_blank") inside the same spatial tab so links never vanish
    await page.addInitScript(() => {
      window.open = ((url?: string | URL) => {
        if (url) {
          window.location.href = String(url);
        }
        return window;
      }) as typeof window.open;
    });

    const cdp = await context.newCDPSession(page);

    const session: RemoteTabSession = {
      tabId,
      incognito,
      context,
      page,
      cdp,
      listeners: new Set(),
      lastUsedAt: Date.now(),
      detachTimer: null,
      lastFrame: null,
      lastState: {
        type: 'state',
        tabId,
        url: 'about:blank',
        title: 'Loading...',
        loading: false,
        canGoBack: false,
        canGoForward: false,
        viewportWidth: VIEWPORT_WIDTH,
        viewportHeight: VIEWPORT_HEIGHT,
      },
      screencastActive: false,
      disposed: false,
      navVersion: 0,
    };

    let lastScreencastEmitAt = 0;
    cdp.on('Page.screencastFrame', (payload: {data: string; sessionId: number}) => {
      if (session.disposed) return;
      void cdp
        .send('Page.screencastFrameAck', {sessionId: payload.sessionId})
        .catch(() => {});
      if (session.lastState.url === 'about:blank' && session.page.url() === 'about:blank') {
        return;
      }
      const now = Date.now();
      if (now - lastScreencastEmitAt < 75) {
        return;
      }
      lastScreencastEmitAt = now;
      const buf = Buffer.from(payload.data, 'base64');
      if (session.lastFrame && buf.equals(session.lastFrame)) {
        return;
      }
      session.lastFrame = buf;
      for (const l of session.listeners) {
        l.onFrame(buf);
      }
    });

    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        void this.broadcastState(session);
      }
    });

    page.on('domcontentloaded', () => {
      void this.broadcastState(session, {error: undefined});
      void this.captureStillFrame(session);
    });

    page.on('load', () => {
      session.lastState.loading = false;
      void this.broadcastState(session, {loading: false, error: undefined});
      void this.captureStillFrame(session);
    });

    page.on('popup', async (popup) => {
      try {
        const popupUrl = popup.url();
        await popup.close();
        if (popupUrl && popupUrl !== 'about:blank') {
          await this.navigate(tabId, popupUrl);
        }
      } catch {
        // Ignore transient popup errors
      }
    });

    this.sessions.set(tabId, session);
    return session;
  }

  private async ensureScreencast(
    session: RemoteTabSession,
    active: boolean,
  ): Promise<void> {
    if (session.disposed || session.screencastActive === active) return;
    session.screencastActive = active;
    try {
      if (active) {
        await session.cdp.send('Page.startScreencast', {
          format: 'jpeg',
          quality: 74,
          maxWidth: VIEWPORT_WIDTH,
          maxHeight: VIEWPORT_HEIGHT,
          everyNthFrame: 2,
        });
      } else {
        await session.cdp.send('Page.stopScreencast');
      }
    } catch {
      session.screencastActive = false;
    }
  }

  private async captureStillFrame(session: RemoteTabSession): Promise<void> {
    if (session.disposed || session.listeners.size === 0) return;
    try {
      const buf = await session.page.screenshot({
        type: 'jpeg',
        quality: 78,
      });
      if (session.disposed) return;
      session.lastFrame = buf;
      for (const l of session.listeners) {
        l.onFrame(buf);
      }
    } catch {
      // Ignore transient capture errors while navigating
    }
  }

  private async broadcastState(
    session: RemoteTabSession,
    override?: Partial<RemotePageState>,
  ): Promise<void> {
    if (session.disposed) return;
    let url = session.lastState.url;
    let title = session.lastState.title;
    let canGoBack = session.lastState.canGoBack;
    let canGoForward = session.lastState.canGoForward;

    try {
      const currentUrl = session.page.url();
      if (currentUrl && currentUrl !== 'about:blank') {
        url = currentUrl;
      }
      const pageTitle = await session.page.title();
      if (pageTitle) {
        title = pageTitle;
      }
      const history = (await session.cdp.send('Page.getNavigationHistory')) as {
        currentIndex: number;
        entries: unknown[];
      };
      canGoBack = history.currentIndex > 0;
      canGoForward = history.currentIndex < history.entries.length - 1;
    } catch {
      // Ignore transient CDP queries during navigation
    }

    session.lastState = {
      ...session.lastState,
      url,
      title,
      canGoBack,
      canGoForward,
      ...override,
      type: 'state',
      tabId: session.tabId,
      viewportWidth: VIEWPORT_WIDTH,
      viewportHeight: VIEWPORT_HEIGHT,
    };

    for (const l of session.listeners) {
      l.onState(session.lastState);
    }
  }

  async navigate(tabId: string, rawUrl: string): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed) return;
    session.lastUsedAt = Date.now();

    const check = await assertPublicHostname(rawUrl);
    if (!check.ok) {
      await this.broadcastState(session, {
        loading: false,
        error: check.reason,
      });
      return;
    }

    const navVersion = ++session.navVersion;
    await this.broadcastState(session, {
      url: check.url,
      loading: true,
      error: undefined,
    });

    try {
      await session.page.goto(check.url, {
        waitUntil: 'domcontentloaded',
        timeout: 18_000,
      });
      if (session.disposed || session.navVersion !== navVersion) return;
      await this.broadcastState(session, {loading: false, error: undefined});
      await this.captureStillFrame(session);
      // Capture a second frame shortly after hydration/images settle
      setTimeout(() => {
        if (!session.disposed && session.navVersion === navVersion) {
          void this.captureStillFrame(session);
        }
      }, 650);
    } catch (err) {
      if (session.disposed || session.navVersion !== navVersion) return;
      const msg = err instanceof Error ? err.message.split('\n')[0] : 'Navigation failed';
      // Benign ERR_ABORTED happens when a page redirects itself or a second nav supersedes it
      if (/ERR_ABORTED/i.test(msg)) {
        await this.broadcastState(session, {loading: false, error: undefined});
        await this.captureStillFrame(session);
        return;
      }
      await this.broadcastState(session, {loading: false, error: msg});
      await this.captureStillFrame(session);
    }
  }

  async goBack(tabId: string): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed) return;
    session.lastUsedAt = Date.now();
    try {
      await session.page.goBack({waitUntil: 'domcontentloaded', timeout: 10_000});
    } catch {
      // No history entry
    }
    await this.broadcastState(session, {loading: false});
    await this.captureStillFrame(session);
  }

  async goForward(tabId: string): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed) return;
    session.lastUsedAt = Date.now();
    try {
      await session.page.goForward({waitUntil: 'domcontentloaded', timeout: 10_000});
    } catch {
      // No forward entry
    }
    await this.broadcastState(session, {loading: false});
    await this.captureStillFrame(session);
  }

  async reload(tabId: string): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed) return;
    session.lastUsedAt = Date.now();
    await this.broadcastState(session, {loading: true, error: undefined});
    try {
      await session.page.reload({waitUntil: 'domcontentloaded', timeout: 15_000});
    } catch {
      // Ignore reload interruption
    }
    await this.broadcastState(session, {loading: false});
    await this.captureStillFrame(session);
  }

  async pointerMove(tabId: string, x: unknown, y: unknown): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed) return;
    session.lastUsedAt = Date.now();
    const px = clampCoord(x, VIEWPORT_WIDTH);
    const py = clampCoord(y, VIEWPORT_HEIGHT);
    try {
      await session.page.mouse.move(px, py);
    } catch {
      // Ignore while navigating
    }
  }

  async click(tabId: string, x: unknown, y: unknown): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed) return;
    session.lastUsedAt = Date.now();
    const px = clampCoord(x, VIEWPORT_WIDTH);
    const py = clampCoord(y, VIEWPORT_HEIGHT);
    try {
      await session.page.mouse.click(px, py, {delay: 25});
      setTimeout(() => {
        if (!session.disposed) {
          void this.broadcastState(session);
          void this.captureStillFrame(session);
        }
      }, 220);
    } catch {
      // Ignore transient click errors
    }
  }

  async wheel(tabId: string, x: unknown, y: unknown, deltaX: unknown, deltaY: unknown): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed) return;
    session.lastUsedAt = Date.now();
    const px = clampCoord(x, VIEWPORT_WIDTH);
    const py = clampCoord(y, VIEWPORT_HEIGHT);
    const dx = clampDelta(deltaX);
    const dy = clampDelta(deltaY);
    try {
      await session.page.mouse.move(px, py);
      await session.page.mouse.wheel(dx, dy);
      setTimeout(() => {
        if (!session.disposed) {
          void this.captureStillFrame(session);
        }
      }, 120);
    } catch {
      // Ignore
    }
  }

  async typeText(tabId: string, text: unknown): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed || typeof text !== 'string') return;
    session.lastUsedAt = Date.now();
    const clean = text.slice(0, 200);
    if (!clean) return;
    try {
      await session.page.keyboard.insertText(clean);
      setTimeout(() => {
        if (!session.disposed) void this.captureStillFrame(session);
      }, 120);
    } catch {
      // Ignore
    }
  }

  async pressKey(tabId: string, key: unknown): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session || session.disposed || typeof key !== 'string') return;
    if (!ALLOWED_KEYS.has(key)) return;
    session.lastUsedAt = Date.now();
    try {
      await session.page.keyboard.press(key);
      setTimeout(() => {
        if (!session.disposed) {
          void this.broadcastState(session);
          void this.captureStillFrame(session);
        }
      }, 220);
    } catch {
      // Ignore
    }
  }

  async closeSession(tabId: string): Promise<void> {
    const session = this.sessions.get(tabId);
    if (!session) return;
    session.disposed = true;
    this.sessions.delete(tabId);
    if (session.detachTimer) {
      clearTimeout(session.detachTimer);
      session.detachTimer = null;
    }
    try {
      await session.cdp.detach();
    } catch {
      // Ignore
    }
    try {
      await session.page.close();
    } catch {
      // Ignore
    }
    if (session.incognito) {
      try {
        await session.context.close();
      } catch {
        // Ignore
      }
    }
  }

  private async evictIdleSessions(): Promise<void> {
    const now = Date.now();
    for (const [id, sess] of this.sessions.entries()) {
      if (sess.listeners.size === 0 && now - sess.lastUsedAt > SESSION_IDLE_MS) {
        await this.closeSession(id);
      }
    }
  }

  async shutdown(): Promise<void> {
    clearInterval(this.cleanupInterval);
    const ids = Array.from(this.sessions.keys());
    for (const id of ids) {
      await this.closeSession(id);
    }
    if (this.sharedNormalContext) {
      try {
        await this.sharedNormalContext.close();
      } catch {
        // Ignore
      }
      this.sharedNormalContext = null;
    }
    if (this.browserPromise) {
      try {
        const browser = await this.browserPromise;
        await browser.close();
      } catch {
        // Ignore
      }
      this.browserPromise = null;
    }
  }
}

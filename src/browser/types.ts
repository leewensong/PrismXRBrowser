export type SearchEngineId = 'google' | 'duckduckgo' | 'bing';

export type SpatialThemeId = 'chromeDark' | 'chromeLight' | 'questMidnight' | 'colorful';

export type EnvironmentMode = 'studio' | 'passthrough';

export type SecurityLevel = 'secure' | 'internal' | 'search' | 'insecure';

export interface TabHistoryEntry {
  url: string;
  title: string;
  visitedAt: number;
}

export interface BrowserTab {
  id: string;
  url: string;
  title: string;
  faviconIcon: string;
  loading: boolean;
  historyStack: string[];
  historyIndex: number;
  scrollTop: number;
}

export interface BrowserWindowState {
  id: string;
  incognito: boolean;
  tabs: BrowserTab[];
  activeTabId: string;
  zoom: number; // percentage: 80..150
  showBookmarksBar: boolean;
  slotIndex: number; // 0 = center, -1 = left, 1 = right
  menuOpen: boolean;
}

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  icon: string;
  folder: string;
  createdAt: number;
}

export interface HistoryRecord {
  id: string;
  title: string;
  url: string;
  icon: string;
  visitedAt: number;
}

export interface ClosedTabRecord {
  url: string;
  title: string;
  closedAt: number;
}

export interface BrowserSettings {
  searchEngine: SearchEngineId;
  theme: SpatialThemeId;
  environmentMode: EnvironmentMode;
  defaultZoom: number;
  arcRadius: number; // meters (1.05..1.65)
  showBookmarksBarByDefault: boolean;
}

export interface RendererDiagnostics {
  requestedBackend: 'webgpu' | 'webgl';
  activeBackend: 'WebGPU' | 'WebGL2 Multiview' | 'WebGL2 (WebGPURenderer fallback)' | 'WebGL2';
  hasNavigatorGpu: boolean;
  hasWebXr: boolean;
  adapterInfo: string;
  isSoftwareGl: boolean;
  questOptimized: boolean;
  targetFps: number;
  framebufferScale: number;
}

export interface PageBlock {
  kind: 'hero' | 'heading' | 'paragraph' | 'callout' | 'code' | 'list' | 'links' | 'metrics' | 'divider';
  title?: string;
  subtitle?: string;
  text?: string;
  bannerId?: string;
  accent?: string;
  items?: string[];
  links?: Array<{label: string; description: string; url: string; icon?: string}>;
  metrics?: Array<{label: string; value: string; accent?: string}>;
}

export interface SiteDocument {
  url: string;
  title: string;
  domain: string;
  icon: string;
  category: string;
  summary: string;
  accentColor: string;
  keywords: string[];
  blocks: PageBlock[];
  isLiveFetched?: boolean;
}

export interface BrowserSnapshot {
  windows: BrowserWindowState[];
  activeWindowId: string;
  bookmarks: BookmarkItem[];
  history: HistoryRecord[];
  closedTabs: ClosedTabRecord[];
  settings: BrowserSettings;
  keyboardVisible: boolean;
  diagnostics: RendererDiagnostics;
}

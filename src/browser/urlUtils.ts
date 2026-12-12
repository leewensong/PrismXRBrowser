import type {SearchEngineId, SecurityLevel} from './types';

export const INTERNAL_URLS = {
  NEW_TAB: 'chrome://newtab',
  BOOKMARKS: 'chrome://bookmarks',
  HISTORY: 'chrome://history',
  SETTINGS: 'chrome://settings',
  GPU: 'chrome://gpu',
  SEARCH_PREFIX: 'chrome://search?q=',
} as const;

const BLOCKED_SCHEMES = /^(javascript|vbscript|data|file|blob):/i;
const DOMAIN_LIKE_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:\/[^\s]*)?$/i;
const LOCALHOST_RE = /^localhost(?::\d{1,5})?(?:\/[^\s]*)?$/i;

const SHORTCUT_DOMAINS: Record<string, string> = {
  google: 'https://www.google.com',
  youtube: 'https://www.youtube.com',
  yt: 'https://www.youtube.com',
  github: 'https://github.com',
  wiki: 'https://en.wikipedia.org/wiki/Meta_Quest_3S',
  wikipedia: 'https://en.wikipedia.org/wiki/Meta_Quest_3S',
  bilibili: 'https://www.bilibili.com',
  bing: 'https://www.bing.com',
  hn: 'https://news.ycombinator.com',
  mdn: 'https://developer.mozilla.org',
};

export function isRemoteWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/**
 * Normalizes raw omnibox input into a safe, canonical URL.
 */
export function normalizeOmniboxInput(
  rawInput: string,
  searchEngine: SearchEngineId = 'bing',
): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return INTERNAL_URLS.NEW_TAB;
  }

  if (BLOCKED_SCHEMES.test(trimmed)) {
    return buildRealSearchUrl(trimmed, searchEngine);
  }

  const shortcut = SHORTCUT_DOMAINS[trimmed.toLowerCase()];
  if (shortcut) {
    return shortcut;
  }

  if (/^chrome:\/\//i.test(trimmed)) {
    const normalized = trimmed.toLowerCase();
    if (normalized.startsWith('chrome://search')) {
      const q = parseSearchQuery(trimmed);
      return q ? buildRealSearchUrl(q, searchEngine) : INTERNAL_URLS.NEW_TAB;
    }
    const known = [
      INTERNAL_URLS.NEW_TAB,
      INTERNAL_URLS.BOOKMARKS,
      INTERNAL_URLS.HISTORY,
      INTERNAL_URLS.SETTINGS,
      INTERNAL_URLS.GPU,
    ];
    const matched = known.find((u) => u === normalized);
    return matched ?? INTERNAL_URLS.NEW_TAB;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return stripTrailingRootSlash(parsed.toString());
      }
    } catch {
      return buildRealSearchUrl(trimmed, searchEngine);
    }
  }

  if (
    !trimmed.includes(' ') &&
    (DOMAIN_LIKE_RE.test(trimmed) || LOCALHOST_RE.test(trimmed))
  ) {
    const prefix = LOCALHOST_RE.test(trimmed) ? 'http://' : 'https://';
    try {
      const parsed = new URL(`${prefix}${trimmed}`);
      return stripTrailingRootSlash(parsed.toString());
    } catch {
      return buildRealSearchUrl(trimmed, searchEngine);
    }
  }

  return buildRealSearchUrl(trimmed, searchEngine);
}

export function buildRealSearchUrl(
  query: string,
  searchEngine: SearchEngineId = 'bing',
): string {
  const encoded = encodeURIComponent(query.trim());
  if (searchEngine === 'google') {
    return `https://www.google.com/search?q=${encoded}`;
  }
  if (searchEngine === 'duckduckgo') {
    return `https://duckduckgo.com/?q=${encoded}`;
  }
  return `https://www.bing.com/search?q=${encoded}`;
}

export function buildSearchUrl(query: string): string {
  return `${INTERNAL_URLS.SEARCH_PREFIX}${encodeURIComponent(query.trim())}`;
}

export function parseSearchQuery(url: string): string | null {
  if (!url.toLowerCase().startsWith(INTERNAL_URLS.SEARCH_PREFIX)) {
    return null;
  }
  const raw = url.slice(INTERNAL_URLS.SEARCH_PREFIX.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function stripTrailingRootSlash(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.pathname === '/' && !parsed.search && !parsed.hash) {
      return `${parsed.protocol}//${parsed.host}`;
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

export function extractDomain(url: string): string {
  if (url.startsWith('chrome://')) {
    return 'PrismXR';
  }
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function getSecurityLevel(url: string): SecurityLevel {
  if (url.startsWith(INTERNAL_URLS.SEARCH_PREFIX)) return 'search';
  if (url.startsWith('chrome://')) return 'internal';
  if (url.startsWith('https://')) return 'secure';
  return 'insecure';
}

export function formatDisplayUrl(url: string): string {
  const searchQuery = parseSearchQuery(url);
  if (searchQuery !== null) {
    return searchQuery;
  }
  if (url === INTERNAL_URLS.NEW_TAB) {
    return '';
  }
  return url;
}

export function isValidBookmarkableUrl(url: string): boolean {
  return (
    url !== INTERNAL_URLS.NEW_TAB &&
    !url.startsWith(INTERNAL_URLS.SEARCH_PREFIX) &&
    (url.startsWith('https://') ||
      url.startsWith('http://') ||
      url.startsWith('chrome://'))
  );
}

/**
 * Extracts a YouTube video ID from watch, embed, shorts, or youtu.be URLs.
 */
export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{6,15}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{6,15}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{6,15}$/.test(parts[1]) ? parts[1] : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extracts owner/repo from a github.com repository URL.
 */
export function extractGitHubRepo(url: string): {owner: string; repo: string} | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host !== 'github.com') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const reserved = new Set(['search', 'explore', 'trending', 'topics', 'settings', 'login']);
    if (reserved.has(parts[0].toLowerCase())) return null;
    return {owner: parts[0], repo: parts[1].replace(/\.git$/, '')};
  } catch {
    return null;
  }
}

/**
 * Extracts Wikipedia language & article title from en.wikipedia.org / zh.wikipedia.org URLs.
 */
export function extractWikipediaTopic(url: string): {lang: string; title: string} | null {
  try {
    const parsed = new URL(url);
    const match = parsed.hostname.match(/^([a-z]{2,3})\.wikipedia\.org$/i);
    if (!match) return null;
    if (!parsed.pathname.startsWith('/wiki/')) return null;
    const rawTitle = parsed.pathname.slice('/wiki/'.length);
    if (!rawTitle) return null;
    return {
      lang: match[1].toLowerCase(),
      title: decodeURIComponent(rawTitle).replace(/_/g, ' '),
    };
  } catch {
    return null;
  }
}

/**
 * Resolves the best iframe-compatible URL for the Live Web Frame viewer.
 * Converts YouTube watch links to embeddable youtube-nocookie.com players and
 * Google URLs to iframe-friendly Google WebHP / Bing search.
 */
export function resolveLiveEmbedUrl(url: string): {
  embedUrl: string;
  externalUrl: string;
  isVideo: boolean;
  frameNote?: string;
} {
  const ytId = extractYouTubeVideoId(url);
  if (ytId) {
    return {
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0`,
      externalUrl: `https://www.youtube.com/watch?v=${ytId}`,
      isVideo: true,
    };
  }

  const searchQuery = parseSearchQuery(url);
  if (searchQuery !== null) {
    const encoded = encodeURIComponent(searchQuery);
    return {
      embedUrl: `https://www.bing.com/search?q=${encoded}`,
      externalUrl: `https://www.google.com/search?q=${encoded}`,
      isVideo: false,
      frameNote: 'Google blocks iframe embedding on third-party origins; Bing live web frame is shown below.',
    };
  }

  const domain = extractDomain(url).toLowerCase();
  if (domain === 'google.com' || domain.endsWith('.google.com')) {
    return {
      embedUrl: 'https://www.google.com/webhp?igu=1',
      externalUrl: url,
      isVideo: false,
      frameNote: 'Using Google iframe-compatible endpoint (webhp?igu=1).',
    };
  }

  if (domain === 'youtube.com' || domain === 'm.youtube.com') {
    return {
      embedUrl: 'https://www.youtube-nocookie.com/embed/videoseries?list=PLbpi6ZahtOH6Blw3RGYpWkSByi_T7Rxzv',
      externalUrl: url,
      isVideo: true,
      frameNote: 'YouTube homepage blocks iframe embedding; playing YouTube VR/360 playlist or pick any video card.',
    };
  }

  return {
    embedUrl: url,
    externalUrl: url,
    isVideo: false,
  };
}

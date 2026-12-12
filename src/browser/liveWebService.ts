export interface LiveSearchHit {
  title: string;
  description: string;
  url: string;
  source: 'Wikipedia' | 'GitHub' | 'Hacker News';
  icon: string;
}

export interface LiveWikiArticle {
  title: string;
  description: string;
  extract: string;
  pageUrl: string;
  lang: string;
}

export interface LiveGitHubRepo {
  fullName: string;
  description: string;
  stars: number;
  forks: number;
  language: string;
  url: string;
  homepage: string;
  topics: string[];
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  channel: string;
  duration: string;
  category: string;
  description: string;
  url: string;
}

export const CURATED_YOUTUBE_VIDEOS: YouTubeVideoItem[] = [
  {
    id: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K - Blender Foundation Short Film',
    channel: 'Blender Foundation',
    duration: '10:34',
    category: '4K 60fps Cinema',
    description: 'Open-source 4K 60fps animated feature ideal for testing high-bitrate spatial cinema playback.',
    url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  },
  {
    id: 'M7lc1UVf-VE',
    title: 'YouTube Developers Live - Embedded Web Player Showcase',
    channel: 'Google Developers',
    duration: '22:15',
    category: 'Web Dev',
    description: 'Official YouTube Developers live session covering modern embedded player APIs and playback controls.',
    url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
  },
  {
    id: 'jfKfPfyJRdk',
    title: 'lofi hip hop radio - beats to relax/study to (Live)',
    channel: 'Lofi Girl',
    duration: 'LIVE',
    category: 'Focus Audio',
    description: '24/7 ambient lo-fi live stream ideal for multi-window spatial reading and coding in Quest 3S.',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
  },
  {
    id: 'jNQXAC9IVRw',
    title: 'Me at the zoo - Classic YouTube First Video',
    channel: 'jawed',
    duration: '00:19',
    category: 'Classic',
    description: 'The historic first video ever uploaded to YouTube, verified for instant embedded playback.',
    url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  },
];

function hasCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 3500): Promise<T | null> {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {Accept: 'application/json'},
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executes real CORS-enabled live web search across Wikipedia (EN/ZH),
 * Hacker News Algolia, and GitHub repositories — works in browsers with zero API keys.
 */
export async function searchLiveWeb(query: string): Promise<LiveSearchHit[]> {
  const clean = query.trim();
  if (!clean) return [];

  const wikiLang = hasCjk(clean) ? 'zh' : 'en';
  const encoded = encodeURIComponent(clean);

  const [wikiData, hnData, ghData] = await Promise.all([
    fetchJsonWithTimeout<[string, string[], string[], string[]]>(
      `https://${wikiLang}.wikipedia.org/w/api.php?action=opensearch&origin=*&limit=4&namespace=0&format=json&search=${encoded}`,
    ),
    fetchJsonWithTimeout<{
      hits?: Array<{title?: string; url?: string; objectID?: string; points?: number; author?: string}>;
    }>(`https://hn.algolia.com/api/v1/search?query=${encoded}&hitsPerPage=4`),
    fetchJsonWithTimeout<{
      items?: Array<{full_name: string; description: string | null; html_url: string; stargazers_count: number}>;
    }>(`https://api.github.com/search/repositories?q=${encoded}&sort=stars&per_page=3`),
  ]);

  const hits: LiveSearchHit[] = [];

  if (Array.isArray(wikiData) && Array.isArray(wikiData[1])) {
    const titles = wikiData[1];
    const descs = wikiData[2] ?? [];
    const urls = wikiData[3] ?? [];
    for (let i = 0; i < titles.length; i += 1) {
      if (!titles[i] || !urls[i]) continue;
      hits.push({
        title: `${titles[i]} - Wikipedia`,
        description: descs[i] || `Open live Wikipedia encyclopedia article for ${titles[i]}.`,
        url: urls[i],
        source: 'Wikipedia',
        icon: 'menu_book',
      });
    }
  }

  if (ghData?.items) {
    for (const repo of ghData.items) {
      hits.push({
        title: `${repo.full_name} (${repo.stargazers_count.toLocaleString()} stars)`,
        description: repo.description || 'Open repository overview on GitHub.',
        url: repo.html_url,
        source: 'GitHub',
        icon: 'code',
      });
    }
  }

  if (hnData?.hits) {
    for (const story of hnData.hits) {
      if (!story.title) continue;
      const targetUrl =
        story.url || `https://news.ycombinator.com/item?id=${story.objectID ?? ''}`;
      hits.push({
        title: story.title,
        description: `Hacker News · ${story.points ?? 0} points by ${story.author ?? 'community'}`,
        url: targetUrl,
        source: 'Hacker News',
        icon: 'newspaper',
      });
    }
  }

  return hits;
}

/**
 * Fetches a live Wikipedia article summary via the official CORS-enabled REST v1 API.
 */
export async function fetchLiveWikipediaArticle(
  topic: string,
  lang = 'en',
): Promise<LiveWikiArticle | null> {
  const clean = topic.trim();
  if (!clean) return null;
  const slug = encodeURIComponent(clean.replace(/\s+/g, '_'));
  const data = await fetchJsonWithTimeout<{
    title?: string;
    description?: string;
    extract?: string;
    content_urls?: {desktop?: {page?: string}};
  }>(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${slug}`);

  if (!data?.title || !data.extract) return null;
  return {
    title: data.title,
    description: data.description || `${lang.toUpperCase()} Wikipedia Article`,
    extract: data.extract,
    pageUrl:
      data.content_urls?.desktop?.page ??
      `https://${lang}.wikipedia.org/wiki/${slug}`,
    lang,
  };
}

/**
 * Fetches live repository metadata from the public CORS-enabled GitHub REST API.
 */
export async function fetchLiveGitHubRepo(
  owner: string,
  repo: string,
): Promise<LiveGitHubRepo | null> {
  const data = await fetchJsonWithTimeout<{
    full_name?: string;
    description?: string | null;
    stargazers_count?: number;
    forks_count?: number;
    language?: string | null;
    html_url?: string;
    homepage?: string | null;
    topics?: string[];
  }>(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);

  if (!data?.full_name) return null;
  return {
    fullName: data.full_name,
    description: data.description || 'No repository description provided.',
    stars: data.stargazers_count ?? 0,
    forks: data.forks_count ?? 0,
    language: data.language || 'Mixed',
    url: data.html_url || `https://github.com/${owner}/${repo}`,
    homepage: data.homepage || '',
    topics: Array.isArray(data.topics) ? data.topics.slice(0, 6) : [],
  };
}

/**
 * Fetches live YouTube video metadata via YouTube's CORS-friendly oEmbed endpoint.
 */
export async function fetchYouTubeVideoInfo(
  videoId: string,
): Promise<{title: string; author: string} | null> {
  const watchUrl = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
  const data = await fetchJsonWithTimeout<{title?: string; author_name?: string}>(
    `https://www.youtube.com/oembed?url=${watchUrl}&format=json`,
  );
  if (!data?.title) return null;
  return {
    title: data.title,
    author: data.author_name || 'YouTube Creator',
  };
}

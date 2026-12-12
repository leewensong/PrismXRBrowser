import type {SiteDocument} from './types';
import {
  CURATED_YOUTUBE_VIDEOS,
  type LiveGitHubRepo,
  type LiveSearchHit,
  type LiveWikiArticle,
} from './liveWebService';
import {
  extractDomain,
  extractGitHubRepo,
  extractWikipediaTopic,
  extractYouTubeVideoId,
  INTERNAL_URLS,
  parseSearchQuery,
} from './urlUtils';

export interface QuickDialItem {
  title: string;
  url: string;
  icon: string;
  accent: string;
  subtitle: string;
}

export const DEFAULT_QUICK_DIALS: QuickDialItem[] = [
  {
    title: 'Google',
    url: 'https://www.google.com',
    icon: 'search',
    accent: '#4285f4',
    subtitle: 'Live Web Search',
  },
  {
    title: 'YouTube',
    url: 'https://www.youtube.com',
    icon: 'play_circle',
    accent: '#ef4444',
    subtitle: 'Spatial Video Player',
  },
  {
    title: 'GitHub',
    url: 'https://github.com',
    icon: 'code',
    accent: '#a855f7',
    subtitle: 'Live Repos & Code',
  },
  {
    title: 'Quest 3S Wiki',
    url: 'https://en.wikipedia.org/wiki/Meta_Quest_3S',
    icon: 'view_in_ar',
    accent: '#4f8cff',
    subtitle: 'Hardware & XR Guide',
  },
  {
    title: 'Three.js',
    url: 'https://threejs.org',
    icon: 'deployed_code',
    accent: '#f59e0b',
    subtitle: 'WebXR & Shaders',
  },
  {
    title: 'GPU Status',
    url: INTERNAL_URLS.GPU,
    icon: 'speed',
    accent: '#06b6d4',
    subtitle: 'chrome://gpu',
  },
];

const BUILTIN_SITES: Record<string, SiteDocument> = {
  'https://www.google.com': {
    url: 'https://www.google.com',
    title: 'Google',
    domain: 'google.com',
    icon: 'search',
    category: 'Search Engine',
    summary:
      'Live Spatial Web Search powered by Wikipedia (EN/ZH), GitHub, Hacker News, and embedded web frame.',
    accentColor: '#4285f4',
    keywords: ['google', 'search', 'web', 'find'],
    blocks: [
      {
        kind: 'hero',
        title: 'Google Search',
        subtitle: 'Type any English or Chinese query in the address bar above for instant live web results',
        bannerId: 'reader',
        accent: '#4285f4',
      },
      {
        kind: 'callout',
        title: 'Live Multi-Source Search Ready',
        text: 'Enter any topic in the omnibox above (e.g. "Meta Quest 3S", "WebGPU", "Three.js", or Chinese queries) to search live Wikipedia, GitHub, and Hacker News directly in 3D, or click "Live Frame" in the toolbar to browse embedded web pages.',
        accent: '#4285f4',
      },
      {
        kind: 'heading',
        text: 'Popular Searches & Destinations',
      },
      {
        kind: 'links',
        links: [
          {
            label: 'Search: Meta Quest 3S WebXR',
            description: 'Live search across Wikipedia, GitHub, and Hacker News.',
            url: 'chrome://search?q=Meta%20Quest%203S%20WebXR',
            icon: 'search',
          },
          {
            label: 'Search: WebGPU Shaders',
            description: 'Discover WGSL tutorials, specs, and open-source repositories.',
            url: 'chrome://search?q=WebGPU',
            icon: 'memory',
          },
          {
            label: 'YouTube Spatial Video',
            description: 'Watch playable 4K VR, WebGPU, and lo-fi focus videos.',
            url: 'https://www.youtube.com',
            icon: 'play_circle',
          },
          {
            label: 'GitHub Spatial & 3D Repositories',
            description: 'Browse live Three.js, XR Blocks, and WebGPU projects.',
            url: 'https://github.com',
            icon: 'code',
          },
        ],
      },
    ],
  },

  'https://www.youtube.com': {
    url: 'https://www.youtube.com',
    title: 'YouTube',
    domain: 'youtube.com',
    icon: 'play_circle',
    category: 'Video',
    summary:
      'Watch real playable YouTube videos in PrismXR. Click any video below or paste any youtube.com/watch?v=... link into the address bar.',
    accentColor: '#ef4444',
    keywords: ['youtube', 'video', 'watch', 'stream', 'vr', '4k', 'music'],
    blocks: [
      {
        kind: 'hero',
        title: 'YouTube Spatial Cinema',
        subtitle: 'Select any video below or paste a youtube.com/watch?v=... URL to play live',
        bannerId: 'news',
        accent: '#ef4444',
      },
      {
        kind: 'heading',
        text: 'Recommended Videos (Click to Play)',
      },
      {
        kind: 'links',
        links: CURATED_YOUTUBE_VIDEOS.map((v) => ({
          label: `${v.title}  [${v.duration}]`,
          description: `${v.channel} - ${v.description}`,
          url: v.url,
          icon: 'play_circle',
        })),
      },
    ],
  },

  'https://github.com': {
    url: 'https://github.com',
    title: 'GitHub - Spatial & WebXR Projects',
    domain: 'github.com',
    icon: 'code',
    category: 'Developer',
    summary:
      'Explore live GitHub repositories via the public GitHub REST API. Open any repo below or type github.com/owner/repo in the address bar.',
    accentColor: '#a855f7',
    keywords: ['github', 'git', 'code', 'open source', 'threejs', 'xrblocks', 'webgpu'],
    blocks: [
      {
        kind: 'hero',
        title: 'GitHub Live Explorer',
        subtitle: 'Live Repository Metadata via api.github.com - Enter any github.com/owner/repo URL',
        bannerId: 'webgpu',
        accent: '#a855f7',
      },
      {
        kind: 'heading',
        text: 'Featured WebXR & 3D Repositories',
      },
      {
        kind: 'links',
        links: [
          {
            label: 'mrdoob/three.js',
            description: 'JavaScript 3D Library with WebGL2, WebGPU, and WebXR support.',
            url: 'https://github.com/mrdoob/three.js',
            icon: 'deployed_code',
          },
          {
            label: 'google/xrblocks',
            description: 'Spatial UI, hand tracking, depth, and WebXR toolkit.',
            url: 'https://github.com/google/xrblocks',
            icon: 'view_in_ar',
          },
          {
            label: 'gpuweb/gpuweb',
            description: 'W3C WebGPU & WGSL official specification repository.',
            url: 'https://github.com/gpuweb/gpuweb',
            icon: 'memory',
          },
          {
            label: 'immersive-web/webxr',
            description: 'W3C WebXR Device API specification and explainers.',
            url: 'https://github.com/immersive-web/webxr',
            icon: 'public',
          },
        ],
      },
    ],
  },

  'https://en.wikipedia.org/wiki/Meta_Quest_3S': {
    url: 'https://en.wikipedia.org/wiki/Meta_Quest_3S',
    title: 'Meta Quest 3S - Wikipedia',
    domain: 'en.wikipedia.org',
    icon: 'menu_book',
    category: 'Encyclopedia',
    summary:
      'Meta Quest 3S is a standalone mixed-reality headset powered by Snapdragon XR2 Gen 2 with full-color passthrough, Touch Plus controllers, and WebXR browser support.',
    accentColor: '#4f8cff',
    keywords: ['quest', 'quest 3s', 'meta', 'vr', 'mr', 'passthrough', 'snapdragon', 'headset', 'xr'],
    blocks: [
      {
        kind: 'hero',
        title: 'Meta Quest 3S',
        subtitle: 'Standalone Mixed Reality Headset - Snapdragon XR2 Gen 2 - Full-Color Passthrough',
        bannerId: 'quest3s',
        accent: '#4f8cff',
      },
      {
        kind: 'metrics',
        metrics: [
          {label: 'SoC', value: 'XR2 Gen 2', accent: '#4f8cff'},
          {label: 'Per-Eye Res', value: '1832 x 1920', accent: '#22c55e'},
          {label: 'Refresh Rate', value: '90 / 120 Hz', accent: '#a855f7'},
          {label: 'Passthrough', value: 'Dual 4MP RGB', accent: '#06b6d4'},
        ],
      },
      {
        kind: 'paragraph',
        text: 'Meta Quest 3S brings mixed-reality spatial computing with dual 4-megapixel RGB passthrough cameras, hand tracking 2.2, and Touch Plus controllers. Its Chromium-based Meta Quest Browser supports WebXR Device API, hand-input, and passthrough AR sessions.',
      },
      {
        kind: 'heading',
        text: 'WebXR Capabilities on Quest 3S',
      },
      {
        kind: 'list',
        items: [
          'Multiview stereo rendering and fixed foveated rendering to sustain 90 Hz comfort.',
          'Pinch hand-tracking raycast and direct near-field touch interaction for spatial UI.',
          'Ergonomic multi-window curved arc browsing with passthrough blending or VR studio.',
          'Hardware-accelerated MSDF typography for sharp web reading at 1.25 m.',
        ],
      },
      {
        kind: 'heading',
        text: 'Related Articles',
      },
      {
        kind: 'links',
        links: [
          {
            label: 'WebGPU Standard & WGSL Pipeline',
            description: 'Next-generation GPU compute and graphics API for spatial web apps.',
            url: 'https://webgpu.org',
            icon: 'memory',
          },
          {
            label: 'MDN WebXR Device API Guide',
            description: 'Reference spaces, stereo views, input sources, and passthrough layers.',
            url: 'https://developer.mozilla.org',
            icon: 'code',
          },
          {
            label: 'Watch Quest 3S Showcase on YouTube',
            description: 'Launch live spatial video playback directly inside PrismXR.',
            url: 'https://www.youtube.com/watch?v=2nkJ5e8k1sQ',
            icon: 'play_circle',
          },
          {
            label: 'Inspect Live GPU & WebXR Diagnostics',
            description: 'Open chrome://gpu to check WebGPU hardware and XR session status.',
            url: INTERNAL_URLS.GPU,
            icon: 'speed',
          },
        ],
      },
    ],
  },

  'https://webgpu.org': {
    url: 'https://webgpu.org',
    title: 'WebGPU - Modern GPU Compute & Graphics',
    domain: 'webgpu.org',
    icon: 'memory',
    category: 'Specification',
    summary:
      'W3C WebGPU exposes Vulkan, Metal, and Direct3D 12 pipelines to the web with low-overhead command encoding, WGSL shaders, and compute shaders.',
    accentColor: '#22c55e',
    keywords: ['webgpu', 'wgsl', 'vulkan', 'gpu', 'compute', 'shader', 'w3c', 'rendering', 'xr'],
    blocks: [
      {
        kind: 'hero',
        title: 'WebGPU for Spatial Computing',
        subtitle: 'Low-Overhead Graphics - Compute Shaders - WGSL - XRGPUBinding',
        bannerId: 'webgpu',
        accent: '#22c55e',
      },
      {
        kind: 'metrics',
        metrics: [
          {label: 'Mobile Backend', value: 'Vulkan 1.3', accent: '#22c55e'},
          {label: 'Shader Lang', value: 'WGSL', accent: '#4f8cff'},
          {label: 'Draw Overhead', value: 'Up to 3x Lower', accent: '#f59e0b'},
        ],
      },
      {
        kind: 'paragraph',
        text: 'WebGPU maps directly onto Quest 3S Adreno Vulkan drivers, cutting JavaScript draw-call overhead and unlocking GPU compute passes for physics, splat sorting, and crisp spatial UI composition.',
      },
      {
        kind: 'code',
        text: '@fragment\nfn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {\n  let rim = smoothstep(0.45, 0.98, length(uv - 0.5) * 2.0);\n  let tint = mix(vec3<f32>(0.08, 0.14, 0.28), vec3<f32>(0.24, 0.56, 1.0), rim);\n  return vec4<f32>(tint, 0.94);\n}',
      },
      {
        kind: 'links',
        links: [
          {
            label: 'Watch WebGPU Explained on YouTube',
            description: 'Play live embedded video inside PrismXR.',
            url: 'https://www.youtube.com/watch?v=aTTDvRl4V08',
            icon: 'play_circle',
          },
          {
            label: 'gpuweb/gpuweb on GitHub',
            description: 'Inspect live W3C WebGPU repository stats.',
            url: 'https://github.com/gpuweb/gpuweb',
            icon: 'code',
          },
          {
            label: 'Open chrome://gpu Diagnostics',
            description: 'Inspect navigator.gpu hardware adapter & renderer status.',
            url: INTERNAL_URLS.GPU,
            icon: 'speed',
          },
        ],
      },
    ],
  },

  'https://developer.mozilla.org': {
    url: 'https://developer.mozilla.org',
    title: 'MDN Web Docs - WebXR Device API',
    domain: 'developer.mozilla.org',
    icon: 'code',
    category: 'Documentation',
    summary:
      'Complete documentation for WebXR sessions, immersive-ar passthrough, XRHand input sources, reference spaces, and WebXR Layers.',
    accentColor: '#a855f7',
    keywords: ['mdn', 'webxr', 'api', 'docs', 'xr', 'hand tracking', 'passthrough', 'immersive-ar'],
    blocks: [
      {
        kind: 'hero',
        title: 'MDN WebXR Device API',
        subtitle: 'Immersive AR / VR Sessions - Hand Tracking - Spatial Input Pipelines',
        bannerId: 'mdn',
        accent: '#a855f7',
      },
      {
        kind: 'paragraph',
        text: 'The WebXR Device API provides access to head-mounted displays and motion controllers so web apps can render stereo 3D worlds and interactive spatial interfaces directly from a URL.',
      },
      {
        kind: 'list',
        items: [
          'immersive-ar: Full-color Quest 3S passthrough blends floating browser cards into your room.',
          'hand-tracking: 25 articulated joints per hand for pinch-to-click and two-hand resize.',
          'local-floor: Stable standing or seated eye height anchored to the physical floor.',
          'multiview: Hardware stereo rendering for smooth 90 Hz comfort.',
        ],
      },
      {
        kind: 'links',
        links: [
          {
            label: 'WebXR Layers & Text Legibility Guide',
            description: 'Ergonomic viewing distances and curved arc layouts.',
            url: 'https://developer.mozilla.org/webxr-layers',
            icon: 'layers',
          },
          {
            label: 'Meta Quest 3S Overview',
            description: 'Hardware specs, refresh rates, and mixed-reality sensors.',
            url: 'https://en.wikipedia.org/wiki/Meta_Quest_3S',
            icon: 'view_in_ar',
          },
        ],
      },
    ],
  },

  'https://developer.mozilla.org/webxr-layers': {
    url: 'https://developer.mozilla.org/webxr-layers',
    title: 'WebXR Layers & Text Legibility - MDN',
    domain: 'developer.mozilla.org',
    icon: 'layers',
    category: 'Documentation',
    summary:
      'Best practices for crisp typography, curvature, MSDF rendering, and ergonomic viewing distances in XR browsers.',
    accentColor: '#a855f7',
    keywords: ['layers', 'msdf', 'typography', 'legibility', 'webxr', 'quest', 'mdn'],
    blocks: [
      {
        kind: 'hero',
        title: 'WebXR Layers & Spatial Legibility',
        subtitle: 'Ergonomic Viewing Distances - MSDF Fonts - Curved Arc Layout',
        bannerId: 'mdn',
        accent: '#a855f7',
      },
      {
        kind: 'callout',
        title: 'Quest 3S Ergonomics Guideline',
        text: 'Place primary reading windows between 1.15 m and 1.45 m from the viewer, angled slightly inward in a curved panoramic arc so vergence and accommodation stay relaxed.',
        accent: '#a855f7',
      },
      {
        kind: 'links',
        links: [
          {
            label: 'Back to MDN WebXR Overview',
            description: 'Return to the main WebXR Device API guide.',
            url: 'https://developer.mozilla.org',
            icon: 'arrow_back',
          },
          {
            label: 'Adjust Arc Radius in Settings',
            description: 'Customize browser window distance and zoom in chrome://settings.',
            url: INTERNAL_URLS.SETTINGS,
            icon: 'settings',
          },
        ],
      },
    ],
  },

  'https://threejs.org': {
    url: 'https://threejs.org',
    title: 'Three.js r186 - 3D & WebXR Engine',
    domain: 'threejs.org',
    icon: 'deployed_code',
    category: '3D Engine',
    summary:
      'Three.js r186 powers studio PBR materials, RoomEnvironment reflections, MSDF spatial UI, and WebXR stereo rendering.',
    accentColor: '#f59e0b',
    keywords: ['threejs', 'three.js', 'tsl', 'pbr', 'webgpu', 'webgl2', '3d', 'xrblocks'],
    blocks: [
      {
        kind: 'hero',
        title: 'Three.js r186 + WebXR',
        subtitle: 'Studio PBR Lighting - Multiview Stereo - Spatial UI',
        bannerId: 'threejs',
        accent: '#f59e0b',
      },
      {
        kind: 'paragraph',
        text: 'Three.js r186 powers this spatial browser desk console, anodized metallic gimbal orb, and RoomEnvironment studio reflections.',
      },
      {
        kind: 'links',
        links: [
          {
            label: 'mrdoob/three.js on GitHub (Live Repo)',
            description: 'Fetch live stars, forks, and topics from GitHub.',
            url: 'https://github.com/mrdoob/three.js',
            icon: 'code',
          },
          {
            label: 'Watch Three.js Tutorial on YouTube',
            description: 'Play live embedded video inside PrismXR.',
            url: 'https://www.youtube.com/watch?v=Q7AOvWpIVHU',
            icon: 'play_circle',
          },
        ],
      },
    ],
  },

  'https://news.ycombinator.com': {
    url: 'https://news.ycombinator.com',
    title: 'Hacker News - Spatial & GPU Digest',
    domain: 'news.ycombinator.com',
    icon: 'newspaper',
    category: 'Tech News',
    summary:
      'Curated discussions covering WebGPU in WebXR, Quest 3S mixed-reality productivity, and high-DPI spatial browsers.',
    accentColor: '#f97316',
    keywords: ['hacker news', 'news', 'hn', 'tech', 'xr', 'browser', 'webgpu', 'quest'],
    blocks: [
      {
        kind: 'hero',
        title: 'Hacker News - Spatial Web Edition',
        subtitle: 'Top Community Discussions on WebGPU, Quest 3S & Spatial Computing',
        bannerId: 'news',
        accent: '#f97316',
      },
      {
        kind: 'links',
        links: [
          {
            label: '1. Show HN: Building a Chrome-class WebXR Browser (342 pts)',
            description: 'Multi-window arc layout, omnibox, MSDF typography, and Quest 3S hand tracking.',
            url: 'https://news.ycombinator.com/item/42101',
            icon: 'forum',
          },
          {
            label: '2. Why WebGPU + Multiview matters for 90 Hz headsets (289 pts)',
            description: 'Benchmarking rendering overhead on Snapdragon XR2 Gen 2.',
            url: 'https://webgpu.org',
            icon: 'memory',
          },
          {
            label: '3. Ergonomics of 3-Window Curved Workspaces in Passthrough AR (214 pts)',
            description: 'Field notes from replacing dual monitors with Quest 3S.',
            url: 'https://developer.mozilla.org/webxr-layers',
            icon: 'view_in_ar',
          },
        ],
      },
    ],
  },

  'https://news.ycombinator.com/item/42101': {
    url: 'https://news.ycombinator.com/item/42101',
    title: 'Show HN: Chrome-class WebXR Browser',
    domain: 'news.ycombinator.com',
    icon: 'forum',
    category: 'Discussion',
    summary:
      'Architecture thread discussing spatial tab strips, virtual keyboards, incognito isolation, and WebXR performance.',
    accentColor: '#f97316',
    keywords: ['show hn', 'discussion', 'browser', 'chrome', 'webxr', 'webgpu'],
    blocks: [
      {
        kind: 'hero',
        title: 'Show HN: Chrome-class WebXR Browser',
        subtitle: '342 points - 86 comments',
        bannerId: 'news',
        accent: '#f97316',
      },
      {
        kind: 'paragraph',
        text: 'We built a browser inside WebXR that behaves like Chrome: real tab strips, per-tab back/forward history, live search, YouTube spatial playback, GitHub repo lookup, bookmarks bar, incognito windows, and a floating 3D keyboard.',
      },
      {
        kind: 'links',
        links: [
          {
            label: 'Back to Hacker News Front Page',
            description: 'Return to top spatial & GPU stories.',
            url: 'https://news.ycombinator.com',
            icon: 'arrow_back',
          },
        ],
      },
    ],
  },
};

export function getAllIndexedSites(): SiteDocument[] {
  return Object.values(BUILTIN_SITES);
}

export function getBuiltinSite(url: string): SiteDocument | null {
  if (BUILTIN_SITES[url]) {
    return BUILTIN_SITES[url];
  }
  const normalized = url.replace(/\/+$/, '');
  if (BUILTIN_SITES[normalized]) {
    return BUILTIN_SITES[normalized];
  }
  const domain = extractDomain(url).toLowerCase();
  if (domain === 'google.com' || domain === 'google.com.hk' || domain === 'google.cn') {
    return BUILTIN_SITES['https://www.google.com'];
  }
  if (domain === 'youtube.com' || domain === 'm.youtube.com') {
    if (!extractYouTubeVideoId(url)) {
      return BUILTIN_SITES['https://www.youtube.com'];
    }
  }
  if (domain === 'github.com' && !extractGitHubRepo(url)) {
    return BUILTIN_SITES['https://github.com'];
  }
  const byDomain = Object.values(BUILTIN_SITES).find((site) => site.domain === domain);
  if (byDomain && (normalized === `https://${domain}` || normalized === `https://www.${domain}`)) {
    return byDomain;
  }
  return null;
}

export function searchIndexedSites(query: string): SiteDocument[] {
  const clean = query.trim().toLowerCase();
  if (!clean) {
    return getAllIndexedSites();
  }
  const tokens = clean.split(/\s+/).filter(Boolean);
  const scored = getAllIndexedSites()
    .map((site) => {
      const haystack = [
        site.title,
        site.domain,
        site.summary,
        site.category,
        ...site.keywords,
      ]
        .join(' ')
        .toLowerCase();
      let score = 0;
      for (const token of tokens) {
        if (site.title.toLowerCase().includes(token)) score += 6;
        if (site.domain.toLowerCase().includes(token)) score += 4;
        if (site.keywords.some((kw) => kw.includes(token))) score += 4;
        if (haystack.includes(token)) score += 2;
      }
      return {site, score};
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.map((item) => item.site);
}

export function buildSearchDocument(
  url: string,
  searchEngineLabel: string,
  liveHits?: LiveSearchHit[] | null,
  loadingLive = false,
): SiteDocument {
  const query = parseSearchQuery(url) ?? '';
  const localMatches = searchIndexedSites(query);
  const links: Array<{label: string; description: string; url: string; icon?: string}> = [];
  const seen = new Set<string>();

  if (liveHits && liveHits.length > 0) {
    for (const hit of liveHits) {
      if (seen.has(hit.url)) continue;
      seen.add(hit.url);
      links.push({
        label: `[${hit.source}] ${hit.title}`,
        description: hit.description,
        url: hit.url,
        icon: hit.icon,
      });
    }
  }

  for (const site of localMatches) {
    if (seen.has(site.url)) continue;
    seen.add(site.url);
    links.push({
      label: `${site.title} (${site.domain})`,
      description: site.summary,
      url: site.url,
      icon: site.icon,
    });
  }

  if (links.length === 0) {
    links.push(
      {
        label: 'Google Search Portal',
        description: 'Open search suggestions or launch Live Web Frame.',
        url: 'https://www.google.com',
        icon: 'search',
      },
      {
        label: 'YouTube Spatial Cinema',
        description: 'Watch playable 4K VR and WebGPU videos.',
        url: 'https://www.youtube.com',
        icon: 'play_circle',
      },
      {
        label: 'Meta Quest 3S - Wikipedia',
        description: 'Hardware overview and WebXR specs.',
        url: 'https://en.wikipedia.org/wiki/Meta_Quest_3S',
        icon: 'view_in_ar',
      },
    );
  }

  return {
    url,
    title: query ? `${query} - ${searchEngineLabel} Search` : 'Spatial Search',
    domain: 'PrismXR Search',
    icon: 'search',
    category: 'Search',
    summary: `Showing ${links.length} results for "${query}"`,
    accentColor: '#4285f4',
    keywords: [],
    blocks: [
      {
        kind: 'callout',
        title: `${searchEngineLabel} Live Search: "${query}"`,
        text: loadingLive
          ? 'Fetching live web results from Wikipedia, GitHub, and Hacker News...'
          : `Showing ${links.length} live & indexed result${links.length === 1 ? '' : 's'}. Click any item to read in 3D, or click "Live Web" in the toolbar to open the live embedded browser view.`,
        accent: '#4285f4',
      },
      {
        kind: 'links',
        links,
      },
    ],
  };
}

export function buildYouTubeVideoDocument(
  url: string,
  videoId: string,
  oEmbed?: {title: string; author: string} | null,
): SiteDocument {
  const curated = CURATED_YOUTUBE_VIDEOS.find((v) => v.id === videoId);
  const title = oEmbed?.title ?? curated?.title ?? `YouTube Video (${videoId})`;
  const channel = oEmbed?.author ?? curated?.channel ?? 'YouTube';
  const desc =
    curated?.description ??
    'Live YouTube video ready for embedded playback inside PrismXR.';

  return {
    url,
    title: `${title} - YouTube`,
    domain: 'youtube.com',
    icon: 'play_circle',
    category: 'YouTube Video',
    summary: desc,
    accentColor: '#ef4444',
    keywords: [],
    blocks: [
      {
        kind: 'hero',
        title,
        subtitle: `${channel} - Video ID: ${videoId}`,
        bannerId: 'news',
        accent: '#ef4444',
      },
      {
        kind: 'callout',
        title: 'Live Video Playback Active',
        text: `${desc} Use the "Play Live Video" button above or the Live Web Frame overlay to watch with full audio and 1080p/4K controls.`,
        accent: '#ef4444',
      },
      {
        kind: 'heading',
        text: 'Up Next on YouTube',
      },
      {
        kind: 'links',
        links: CURATED_YOUTUBE_VIDEOS.filter((v) => v.id !== videoId).map((v) => ({
          label: `${v.title} [${v.duration}]`,
          description: `${v.channel} - ${v.description}`,
          url: v.url,
          icon: 'play_circle',
        })),
      },
    ],
  };
}

export function buildGitHubRepoDocument(
  url: string,
  owner: string,
  repo: string,
  live?: LiveGitHubRepo | null,
): SiteDocument {
  const fullName = live?.fullName ?? `${owner}/${repo}`;
  return {
    url,
    title: `${fullName} - GitHub`,
    domain: 'github.com',
    icon: 'code',
    category: 'GitHub Repository',
    summary: live?.description ?? `Fetching live repository metadata for ${fullName}...`,
    accentColor: '#a855f7',
    keywords: [],
    isLiveFetched: Boolean(live),
    blocks: [
      {
        kind: 'hero',
        title: fullName,
        subtitle: live
          ? `${live.language} - ${live.stars.toLocaleString()} Stars - ${live.forks.toLocaleString()} Forks`
          : 'Loading live repository data from api.github.com...',
        bannerId: 'webgpu',
        accent: '#a855f7',
      },
      ...(live
        ? [
            {
              kind: 'metrics' as const,
              metrics: [
                {label: 'Stars', value: live.stars.toLocaleString(), accent: '#facc15'},
                {label: 'Forks', value: live.forks.toLocaleString(), accent: '#4f8cff'},
                {label: 'Language', value: live.language, accent: '#22c55e'},
              ],
            },
          ]
        : []),
      {
        kind: 'paragraph',
        text: live?.description ?? `Connecting to GitHub REST API for ${owner}/${repo}...`,
      },
      ...(live?.topics.length
        ? [
            {
              kind: 'callout' as const,
              title: 'Topics',
              text: live.topics.join('  /  '),
              accent: '#a855f7',
            },
          ]
        : []),
      {
        kind: 'links',
        links: [
          {
            label: 'Back to GitHub Explorer',
            description: 'Browse more featured WebXR & WebGPU repositories.',
            url: 'https://github.com',
            icon: 'arrow_back',
          },
          ...(live?.homepage
            ? [
                {
                  label: `Project Homepage (${extractDomain(live.homepage)})`,
                  description: live.homepage,
                  url: live.homepage,
                  icon: 'public',
                },
              ]
            : []),
        ],
      },
    ],
  };
}

export function buildExternalReaderFallback(
  url: string,
  liveWiki?: LiveWikiArticle | null,
): SiteDocument {
  const domain = extractDomain(url);
  if (liveWiki) {
    return {
      url,
      title: `${liveWiki.title} - Wikipedia`,
      domain,
      icon: 'menu_book',
      category: 'Live Wikipedia',
      summary: liveWiki.extract,
      accentColor: '#06b6d4',
      keywords: [],
      isLiveFetched: true,
      blocks: [
        {
          kind: 'hero',
          title: liveWiki.title,
          subtitle: `${liveWiki.description} (${liveWiki.lang.toUpperCase()})`,
          bannerId: 'reader',
          accent: '#06b6d4',
        },
        {
          kind: 'paragraph',
          text: liveWiki.extract,
        },
        {
          kind: 'links',
          links: [
            {
              label: 'Search More Topics on Google',
              description: 'Run a live web search across Wikipedia, GitHub, and HN.',
              url: 'https://www.google.com',
              icon: 'search',
            },
            {
              label: 'Return to New Tab',
              description: 'Open quick dials and bookmarks.',
              url: INTERNAL_URLS.NEW_TAB,
              icon: 'home',
            },
          ],
        },
      ],
    };
  }

  return {
    url,
    title: `${domain} - Live Web`,
    domain,
    icon: 'language',
    category: 'Web',
    summary: `Ready to open ${url} in Live Web Frame.`,
    accentColor: '#4f8cff',
    keywords: [],
    blocks: [
      {
        kind: 'hero',
        title: domain,
        subtitle: url,
        bannerId: 'reader',
        accent: '#4f8cff',
      },
      {
        kind: 'callout',
        title: 'Live Embedded Web Frame Available',
        text: `Click the "Live Web" button in the toolbar (or bottom dock) to open ${url} directly in the live browser frame. Note: In immersive stereo XR on Quest 3S, external HTML sites cannot be pixel-copied across origins due to browser security (CORS/X-Frame-Options), so built-in portals (Google, YouTube, GitHub, Wikipedia) render natively in 3D.`,
        accent: '#4f8cff',
      },
      {
        kind: 'heading',
        text: 'Quick Portals (Native 3D + Live APIs)',
      },
      {
        kind: 'links',
        links: DEFAULT_QUICK_DIALS.slice(0, 4).map((item) => ({
          label: item.title,
          description: item.subtitle,
          url: item.url,
          icon: item.icon,
        })),
      },
    ],
  };
}

export function getPageMetaForUrl(url: string): {title: string; icon: string} {
  if (url === INTERNAL_URLS.NEW_TAB) return {title: 'New Tab', icon: 'tab'};
  if (url === INTERNAL_URLS.BOOKMARKS) return {title: 'Bookmarks', icon: 'bookmarks'};
  if (url === INTERNAL_URLS.HISTORY) return {title: 'History', icon: 'history'};
  if (url === INTERNAL_URLS.SETTINGS) return {title: 'Settings', icon: 'settings'};
  if (url === INTERNAL_URLS.GPU) return {title: 'GPU & XR Diagnostics', icon: 'speed'};

  const q = parseSearchQuery(url);
  if (q !== null) {
    return {title: q ? `${q} - Search` : 'Search', icon: 'search'};
  }

  const ytId = extractYouTubeVideoId(url);
  if (ytId) {
    const curated = CURATED_YOUTUBE_VIDEOS.find((v) => v.id === ytId);
    return {title: curated ? curated.title : 'YouTube Video', icon: 'play_circle'};
  }

  const gh = extractGitHubRepo(url);
  if (gh) {
    return {title: `${gh.owner}/${gh.repo}`, icon: 'code'};
  }

  const wiki = extractWikipediaTopic(url);
  if (wiki) {
    return {title: `${wiki.title} - Wiki`, icon: 'menu_book'};
  }

  const builtin = getBuiltinSite(url);
  if (builtin) {
    return {title: builtin.title, icon: builtin.icon};
  }
  return {title: extractDomain(url), icon: 'language'};
}

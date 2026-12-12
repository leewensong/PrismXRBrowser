import dns from 'node:dns/promises';
import net from 'node:net';

export const VIEWPORT_WIDTH = 1280;
export const VIEWPORT_HEIGHT = 720;

export type UrlValidationResult =
  | {ok: true; url: string; hostname: string}
  | {ok: false; reason: string};

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

/**
 * Checks whether an IPv4 or IPv6 literal belongs to a loopback, private,
 * link-local, metadata, CGNAT, multicast, or unspecified network range.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) {
      return isPrivateIpv4(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0], 16);
      const lo = Number.parseInt(hexParts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateIpv4(ipv4);
      }
    }
    return true;
  }

  if (net.isIPv4(ip)) {
    return isPrivateIpv4(ip);
  }

  if (net.isIPv6(ip)) {
    return isPrivateIpv6(ip);
  }

  return false;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && parts[2] === 0) return true; // IETF protocol
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const clean = ip.split('%')[0];
  if (clean === '::' || clean === '::1') return true;
  const firstSegment = clean.split(':')[0] || '0';
  const firstWord = Number.parseInt(firstSegment, 16);
  if (!Number.isFinite(firstWord)) return true;
  // fc00::/7 (Unique Local Address)
  if ((firstWord & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-Local)
  if ((firstWord & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (Multicast)
  if ((firstWord & 0xff00) === 0xff00) return true;
  // 0000::/8 (Loopback/unspecified/deprecated)
  if (firstWord === 0) return true;
  return false;
}

/**
 * Synchronous structural validation for user-supplied public HTTP(S) URLs.
 */
export function validatePublicUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return {ok: false, reason: 'URL is empty or exceeds maximum length.'};
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {ok: false, reason: 'Malformed URL.'};
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {ok: false, reason: `Unsupported protocol: ${parsed.protocol}`};
  }

  if (parsed.username || parsed.password) {
    return {ok: false, reason: 'Embedded URL credentials are not permitted.'};
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) {
    return {ok: false, reason: 'Missing hostname.'};
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return {ok: false, reason: 'Internal or local hostnames are not permitted.'};
  }

  const bareHost = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bareHost) !== 0 && isPrivateOrReservedIp(bareHost)) {
    return {ok: false, reason: 'Private or loopback IP addresses are not permitted.'};
  }

  return {ok: true, url: parsed.toString(), hostname: bareHost};
}

/**
 * Full async validation including DNS resolution checks to prevent DNS rebinding
 * or redirect-based access to private/metadata networks.
 */
export async function assertPublicHostname(rawUrl: string): Promise<UrlValidationResult> {
  const structural = validatePublicUrl(rawUrl);
  if (!structural.ok) return structural;

  if (net.isIP(structural.hostname) !== 0) {
    return structural;
  }

  try {
    const records = await dns.lookup(structural.hostname, {all: true});
    if (!records || records.length === 0) {
      return {ok: false, reason: 'Hostname could not be resolved.'};
    }
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        return {ok: false, reason: 'Hostname resolves to a restricted private network.'};
      }
    }
    return structural;
  } catch {
    return {ok: false, reason: `DNS lookup failed for ${structural.hostname}.`};
  }
}

export function clampCoord(value: unknown, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(max, Math.round(num)));
}

export function clampDelta(value: unknown, limit = 1600): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-limit, Math.min(limit, Math.round(num)));
}

export function sanitizeTabId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  const cleaned = s.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return cleaned || 'tab-default';
}

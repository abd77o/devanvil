import { createHash, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isDangerousKey(key: string): boolean {
  return DANGEROUS_KEYS.has(key);
}

/**
 * Checks strictly for `__proto__`, the property that triggers JS prototype mutation.
 * Used by data-conversion parsers so legitimate user data keys named `constructor`
 * or `prototype` are preserved safely as own properties via `Object.defineProperty`.
 */
export function isProtoKey(key: string): boolean {
  return key === '__proto__';
}

export const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
export const DEFAULT_MAX_DECOMPRESS_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Recursively clones plain data structures while stripping prototype-pollution keys.
 */
export function sanitizeObject<T>(value: T, maxDepth = 64, depth = 0): T {
  if (depth > maxDepth) {
    throw new Error(`Maximum nesting depth (${maxDepth}) exceeded`);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeObject(item, maxDepth, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = Object.create(null);
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = sanitizeObject(val, maxDepth, depth + 1);
  }
  return Object.assign({}, clean) as T;
}

/**
 * Fidelity-preserving sanitizer for data converters (JSON/YAML/TOML/CSV/XML/Query):
 * strips `__proto__` to prevent prototype pollution, while preserving legitimate data
 * keys like `constructor` and `prototype` safely as own data properties.
 */
export function sanitizeDataObject<T>(value: T, maxDepth = 64, depth = 0): T {
  if (depth > maxDepth) {
    throw new Error(`Maximum nesting depth (${maxDepth}) exceeded`);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDataObject(item, maxDepth, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (key === '__proto__') continue;
    Object.defineProperty(clean, key, {
      value: sanitizeDataObject(val, maxDepth, depth + 1),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return clean as T;
}

export function safeJsonParse<T = unknown>(input: string, maxBytes = DEFAULT_MAX_BODY_BYTES): T {
  if (Buffer.byteLength(input, 'utf8') > maxBytes) {
    throw new Error(`Input exceeds maximum allowed size (${maxBytes} bytes)`);
  }
  const parsed: unknown = JSON.parse(input);
  return sanitizeObject(parsed) as T;
}

export function safeDataJsonParse<T = unknown>(input: string, maxBytes = DEFAULT_MAX_BODY_BYTES): T {
  if (Buffer.byteLength(input, 'utf8') > maxBytes) {
    throw new Error(`Input exceeds maximum allowed size (${maxBytes} bytes)`);
  }
  const parsed: unknown = JSON.parse(input);
  return sanitizeDataObject(parsed) as T;
}

/**
 * Constant-time string comparison that hides both content and length differences.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf8').digest();
  const hashB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(hashA, hashB) && a.length === b.length;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function assertSafeChannelName(channel: string): string {
  const trimmed = channel.trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) {
    throw new Error('Channel name must be 1-64 characters using only letters, numbers, hyphens, or underscores');
  }
  return trimmed;
}

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = ((result << 8) | num) >>> 0;
  }
  return result;
}

function isPrivateIpv4Int(ipInt: number): boolean {
  const a = (ipInt >>> 24) & 0xff;
  const b = (ipInt >>> 16) & 0xff;
  // 0.0.0.0/8 (unspecified / current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT / Shared Address Space)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-local & Cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && ((ipInt >>> 8) & 0xff) === 0) return true;
  // 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 (TEST-NET-1/2/3)
  if (a === 192 && b === 0 && ((ipInt >>> 8) & 0xff) === 2) return true;
  if (a === 198 && b === 51 && ((ipInt >>> 8) & 0xff) === 100) return true;
  if (a === 203 && b === 0 && ((ipInt >>> 8) & 0xff) === 113) return true;
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Broadcast 255.255.255.255)
  if (a >= 224) return true;
  return false;
}

function expandIpv6(ip: string): number[] | null {
  const cleaned = ip.toLowerCase().split('%')[0] ?? '';
  // Check IPv4-embedded tail e.g. ::ffff:127.0.0.1
  let working = cleaned;
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const v4Part = working.slice(lastColon + 1);
    const v4Int = parseIpv4ToInt(v4Part);
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;

  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(parseInt(g, 16));
  }
  return nums;
}

/**
 * Checks whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, metadata, multicast, or reserved network range.
 */
export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '');
  const version = isIP(ip);
  if (version === 4) {
    const v4 = parseIpv4ToInt(ip);
    return v4 === null ? true : isPrivateIpv4Int(v4);
  }
  if (version === 6) {
    const groups = expandIpv6(ip);
    if (!groups) return true;
    const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
    // :: (unspecified) and ::1 (loopback)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) {
      return true;
    }
    // ::ffff:0:0/96 (IPv4-mapped IPv6) and ::/96 (IPv4-compatible)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) {
      const mappedV4 = (((g6 & 0xffff) << 16) | (g7 & 0xffff)) >>> 0;
      return isPrivateIpv4Int(mappedV4);
    }
    // 64:ff9b::/96 (NAT64 well-known) & 64:ff9b:1::/48 (RFC 8215 NAT64 local-use)
    if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      const mappedV4 = (((g6 & 0xffff) << 16) | (g7 & 0xffff)) >>> 0;
      return isPrivateIpv4Int(mappedV4);
    }
    if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) return true;
    // 2002::/16 (6to4 — embeds arbitrary IPv4 in g1:g2, e.g. 2002:7f00:0001::1 -> 127.0.0.1)
    if (g0 === 0x2002) {
      const embeddedV4 = (((g1 & 0xffff) << 16) | (g2 & 0xffff)) >>> 0;
      return isPrivateIpv4Int(embeddedV4);
    }
    // 100::/64 (RFC 6666 Discard-Only)
    if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
    // 2001::/32 (Teredo tunneling)
    if (g0 === 0x2001 && g1 === 0x0000) return true;
    // fc00::/7 (Unique Local Address)
    if ((g0 & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-local)
    if ((g0 & 0xffc0) === 0xfe80) return true;
    // fec0::/10 (Deprecated site-local)
    if ((g0 & 0xffc0) === 0xfec0) return true;
    // ff00::/8 (Multicast)
    if ((g0 & 0xff00) === 0xff00) return true;
    // 2001:db8::/32 (Documentation)
    if (g0 === 0x2001 && g1 === 0x0db8) return true;
    return false;
  }
  // Unparseable IP strings are treated as unsafe by default
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

export interface ValidatedProxyTarget {
  url: URL;
  resolvedAddress: string;
  family: 4 | 6;
  resolvedAddresses: Array<{ address: string; family: 4 | 6 }>;
}

/**
 * Validates an outbound proxy URL against SSRF, protocol smuggling, and DNS rebinding.
 * Returns all validated DNS records so callers can perform Happy Eyeballs / dual-stack fallback
 * without ever re-querying untrusted DNS.
 */
export async function validateProxyTargetUrl(
  rawUrl: string,
  options: { allowPrivate?: boolean } = {},
): Promise<ValidatedProxyTarget> {
  const allowPrivate = Boolean(options.allowPrivate);
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Blocked protocol "${url.protocol}". Only http: and https: are allowed`);
  }

  if (url.username || url.password) {
    throw new Error('Embedded URL credentials are not permitted; use the Authorization header instead');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!hostname) {
    throw new Error('URL hostname is required');
  }

  if (!allowPrivate) {
    if (
      BLOCKED_HOSTNAMES.has(hostname) ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      throw new Error(`SSRF Guard: blocked private/internal hostname "${hostname}" (start server with --allow-private-proxy to enable local network requests)`);
    }
  }

  const ipVer = isIP(hostname);
  if (ipVer === 4 || ipVer === 6) {
    if (!allowPrivate && isPrivateIp(hostname)) {
      throw new Error(`SSRF Guard: blocked private/loopback IP "${hostname}" (start server with --allow-private-proxy to allow)`);
    }
    return {
      url,
      resolvedAddress: hostname,
      family: ipVer,
      resolvedAddresses: [{ address: hostname, family: ipVer }],
    };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch (err) {
    throw new Error(`DNS resolution failed for "${hostname}": ${(err as Error).message}`);
  }

  if (!records.length) {
    throw new Error(`DNS resolution returned no addresses for "${hostname}"`);
  }

  if (!allowPrivate) {
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        throw new Error(
          `SSRF Guard: "${hostname}" resolved to blocked private/internal address "${rec.address}"`,
        );
      }
    }
  }

  // Deduplicate while preserving order so dual-stack callers can try all validated addresses
  const seen = new Set<string>();
  const resolvedAddresses: Array<{ address: string; family: 4 | 6 }> = [];
  for (const rec of records) {
    if (seen.has(rec.address)) continue;
    seen.add(rec.address);
    resolvedAddresses.push({
      address: rec.address,
      family: rec.family === 6 ? 6 : 4,
    });
  }

  const first = resolvedAddresses[0]!;
  return {
    url,
    resolvedAddress: first.address,
    family: first.family,
    resolvedAddresses,
  };
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function isLoopbackBindHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

/**
 * Extracts the normalized hostname (without port, keeping IPv6 brackets stripped) from a Host header.
 */
function extractHostHeaderHostname(hostHeader: string): string | null {
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed || /[\s/@\\]/.test(trimmed)) return null;
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return null;
    const rest = trimmed.slice(closeIdx + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return null;
    return trimmed.slice(1, closeIdx);
  }
  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx !== -1) {
    const portPart = trimmed.slice(colonIdx + 1);
    if (!/^\d{1,5}$/.test(portPart)) return null;
    return trimmed.slice(0, colonIdx);
  }
  return trimmed;
}

/**
 * DNS Rebinding defense: validates the HTTP `Host` header against an explicit allowlist.
 * - On loopback binds (default `127.0.0.1` / `localhost` / `::1`), only loopback hosts
 *   plus any explicitly configured `allowedHosts` are accepted.
 * - On wildcard binds (`0.0.0.0` / `::`), all valid hosts are permitted unless `allowedHosts`
 *   is explicitly provided.
 * - On specific LAN/interface IP binds, loopback + that IP + `allowedHosts` are permitted.
 */
export function isHostAllowed(
  hostHeader: string | undefined,
  bindHost: string,
  allowedHosts: string[] = [],
): boolean {
  if (!hostHeader) return false;
  const hostname = extractHostHeaderHostname(hostHeader);
  if (!hostname) return false;

  const normalizedBind = bindHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const customSet = new Set(
    allowedHosts
      .map((h) => h.trim().toLowerCase().replace(/^\[|\]$/g, ''))
      .filter(Boolean),
  );

  if (customSet.has('*') || customSet.has(hostname)) return true;

  if (normalizedBind === '0.0.0.0' || normalizedBind === '::') {
    return customSet.size === 0;
  }

  if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1') {
    return true;
  }
  return hostname === normalizedBind;
}

/**
 * Same-origin guard for API & MCP endpoints when browsers include an Origin header.
 */
export function isOriginAllowed(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (!origin) return true; // Non-browser clients (CLI/curl) omit Origin
  if (origin === 'null') return false;
  if (!hostHeader) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}

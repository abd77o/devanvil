export interface CidrInfo {
  cidr: string;
  ipAddress: string;
  prefix: number;
  subnetMask: string;
  wildcardMask: string;
  networkAddress: string;
  broadcastAddress: string;
  firstHost: string;
  lastHost: string;
  totalAddresses: number;
  usableHosts: number;
  ipClass: string;
  isPrivate: boolean;
  binaryIp: string;
  binaryMask: string;
}

function intToIpv4(n: number): string {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff].join('.');
}

function intToBinaryOctets(n: number): string {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
    .map((o) => o.toString(2).padStart(8, '0'))
    .join('.');
}

export function calculateCidr(cidrInput: string): CidrInfo {
  const trimmed = cidrInput.trim();
  const [ipStr, prefixStr] = trimmed.split('/');
  if (!ipStr) throw new Error('CIDR input is required (e.g. 192.168.1.0/24)');
  const octets = ipStr.split('.');
  if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) {
    throw new Error(`Invalid IPv4 address: "${ipStr}"`);
  }
  const prefix = prefixStr === undefined ? 32 : Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`Invalid CIDR prefix "/${prefixStr}" (must be 0-32)`);
  }

  const ipInt =
    (((Number(octets[0]) << 24) |
      (Number(octets[1]) << 16) |
      (Number(octets[2]) << 8) |
      Number(octets[3])) >>>
      0);
  const maskInt = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const wildcardInt = (~maskInt) >>> 0;
  const networkInt = (ipInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | wildcardInt) >>> 0;
  const totalAddresses = Math.pow(2, 32 - prefix);
  const usableHosts = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(totalAddresses - 2, 0);
  const firstHostInt = prefix >= 31 ? networkInt : (networkInt + 1) >>> 0;
  const lastHostInt = prefix >= 31 ? broadcastInt : (broadcastInt - 1) >>> 0;

  const firstOctet = (ipInt >>> 24) & 0xff;
  const secondOctet = (ipInt >>> 16) & 0xff;
  const ipClass =
    firstOctet < 128 ? 'A' : firstOctet < 192 ? 'B' : firstOctet < 224 ? 'C' : firstOctet < 240 ? 'D (Multicast)' : 'E (Reserved)';
  const isPrivate =
    firstOctet === 10 ||
    firstOctet === 127 ||
    (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) ||
    (firstOctet === 192 && secondOctet === 168) ||
    (firstOctet === 169 && secondOctet === 254);

  return {
    cidr: `${intToIpv4(networkInt)}/${prefix}`,
    ipAddress: ipStr,
    prefix,
    subnetMask: intToIpv4(maskInt),
    wildcardMask: intToIpv4(wildcardInt),
    networkAddress: intToIpv4(networkInt),
    broadcastAddress: intToIpv4(broadcastInt),
    firstHost: intToIpv4(firstHostInt),
    lastHost: intToIpv4(lastHostInt),
    totalAddresses,
    usableHosts,
    ipClass,
    isPrivate,
    binaryIp: intToBinaryOctets(ipInt),
    binaryMask: intToBinaryOctets(maskInt),
  };
}

export interface ChmodInfo {
  octal: string;
  symbolic: string;
  command: string;
  owner: { read: boolean; write: boolean; execute: boolean };
  group: { read: boolean; write: boolean; execute: boolean };
  others: { read: boolean; write: boolean; execute: boolean };
}

export function parseChmod(input: string): ChmodInfo {
  const s = input.trim();
  let digits: [number, number, number];
  if (/^[0-7]{3,4}$/.test(s)) {
    const tail = s.slice(-3);
    digits = [Number(tail[0]), Number(tail[1]), Number(tail[2])];
  } else if (/^[-r][-w][-x][-r][-w][-x][-r][-w][-x]$/.test(s)) {
    const tri = (chunk: string) => (chunk[0] === 'r' ? 4 : 0) + (chunk[1] === 'w' ? 2 : 0) + (chunk[2] === 'x' ? 1 : 0);
    digits = [tri(s.slice(0, 3)), tri(s.slice(3, 6)), tri(s.slice(6, 9))];
  } else {
    throw new Error('Provide a 3-digit octal mode (e.g. 755) or 9-char symbolic mode (e.g. rwxr-xr-x)');
  }

  const toFlags = (d: number) => ({ read: Boolean(d & 4), write: Boolean(d & 2), execute: Boolean(d & 1) });
  const toSym = (d: number) => `${d & 4 ? 'r' : '-'}${d & 2 ? 'w' : '-'}${d & 1 ? 'x' : '-'}`;
  const octal = digits.join('');
  const symbolic = digits.map(toSym).join('');

  return {
    octal,
    symbolic,
    command: `chmod ${octal} <path>`,
    owner: toFlags(digits[0]),
    group: toFlags(digits[1]),
    others: toFlags(digits[2]),
  };
}

export interface ColorInfo {
  hex: string;
  rgb: { r: number; g: number; b: number };
  rgbCss: string;
  hsl: { h: number; s: number; l: number };
  hslCss: string;
  luminance: number;
}

export function parseHexColor(hexInput: string): ColorInfo {
  let hex = hexInput.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
    throw new Error(`Invalid HEX color: "${hexInput}" (expected #RGB or #RRGGBB)`);
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  const linearize = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * linearize(rn) + 0.7152 * linearize(gn) + 0.0722 * linearize(bn);

  const hDeg = Math.round(h * 360);
  const sPct = Math.round(s * 100);
  const lPct = Math.round(l * 100);

  return {
    hex: `#${hex.toUpperCase()}`,
    rgb: { r, g, b },
    rgbCss: `rgb(${r}, ${g}, ${b})`,
    hsl: { h: hDeg, s: sPct, l: lPct },
    hslCss: `hsl(${hDeg}, ${sPct}%, ${lPct}%)`,
    luminance: Math.round(luminance * 10000) / 10000,
  };
}

export interface ContrastResult {
  foreground: ColorInfo;
  background: ColorInfo;
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  aaaLarge: boolean;
}

export function checkColorContrast(fgHex: string, bgHex: string): ContrastResult {
  const foreground = parseHexColor(fgHex);
  const background = parseHexColor(bgHex);
  const lighter = Math.max(foreground.luminance, background.luminance);
  const darker = Math.min(foreground.luminance, background.luminance);
  const ratio = Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
  return {
    foreground,
    background,
    ratio,
    aaNormal: ratio >= 4.5,
    aaLarge: ratio >= 3.0,
    aaaNormal: ratio >= 7.0,
    aaaLarge: ratio >= 4.5,
  };
}

export const HTTP_STATUS_CODES: Array<{ code: number; title: string; category: string; description: string }> = [
  { code: 100, title: 'Continue', category: '1xx Informational', description: 'Client should continue with request body.' },
  { code: 101, title: 'Switching Protocols', category: '1xx Informational', description: 'Server is switching protocols (e.g. HTTP -> WebSocket).' },
  { code: 200, title: 'OK', category: '2xx Success', description: 'Standard response for successful HTTP requests.' },
  { code: 201, title: 'Created', category: '2xx Success', description: 'Request fulfilled and a new resource was created.' },
  { code: 202, title: 'Accepted', category: '2xx Success', description: 'Request accepted for asynchronous processing.' },
  { code: 204, title: 'No Content', category: '2xx Success', description: 'Succeeded with intentionally empty response body.' },
  { code: 206, title: 'Partial Content', category: '2xx Success', description: 'Delivering part of resource due to Range header.' },
  { code: 301, title: 'Moved Permanently', category: '3xx Redirection', description: 'Resource permanently moved to Location URL.' },
  { code: 302, title: 'Found', category: '3xx Redirection', description: 'Temporary redirect to another URI.' },
  { code: 304, title: 'Not Modified', category: '3xx Redirection', description: 'Cached version is still valid (ETag/If-Modified-Since).' },
  { code: 307, title: 'Temporary Redirect', category: '3xx Redirection', description: 'Temporary redirect preserving HTTP method and body.' },
  { code: 308, title: 'Permanent Redirect', category: '3xx Redirection', description: 'Permanent redirect preserving HTTP method and body.' },
  { code: 400, title: 'Bad Request', category: '4xx Client Error', description: 'Malformed syntax, invalid parameters, or failed validation.' },
  { code: 401, title: 'Unauthorized', category: '4xx Client Error', description: 'Authentication required or credentials invalid.' },
  { code: 403, title: 'Forbidden', category: '4xx Client Error', description: 'Authenticated client lacks permission for this resource.' },
  { code: 404, title: 'Not Found', category: '4xx Client Error', description: 'Requested resource could not be found.' },
  { code: 405, title: 'Method Not Allowed', category: '4xx Client Error', description: 'HTTP method not supported on this endpoint.' },
  { code: 408, title: 'Request Timeout', category: '4xx Client Error', description: 'Server timed out waiting for client request.' },
  { code: 409, title: 'Conflict', category: '4xx Client Error', description: 'Request conflicts with current resource state (e.g. duplicate key).' },
  { code: 413, title: 'Payload Too Large', category: '4xx Client Error', description: 'Request entity exceeds server size limits.' },
  { code: 415, title: 'Unsupported Media Type', category: '4xx Client Error', description: 'Request Content-Type is not supported.' },
  { code: 418, title: "I'm a Teapot", category: '4xx Client Error', description: 'RFC 2324 Hyper Text Coffee Pot Control Protocol.' },
  { code: 422, title: 'Unprocessable Content', category: '4xx Client Error', description: 'Well-formed syntax but semantic validation errors.' },
  { code: 429, title: 'Too Many Requests', category: '4xx Client Error', description: 'Rate limit exceeded; check Retry-After header.' },
  { code: 500, title: 'Internal Server Error', category: '5xx Server Error', description: 'Unexpected server-side exception.' },
  { code: 502, title: 'Bad Gateway', category: '5xx Server Error', description: 'Upstream server returned an invalid response.' },
  { code: 503, title: 'Service Unavailable', category: '5xx Server Error', description: 'Server overloaded or down for maintenance.' },
  { code: 504, title: 'Gateway Timeout', category: '5xx Server Error', description: 'Upstream service did not respond in time.' },
];

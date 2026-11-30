import { isDangerousKey, safeJsonParse } from './security.js';
import type { MockRouteInput } from '../server/mock-store.js';

export interface RequestAssertion {
  type: 'status' | 'maxLatencyMs' | 'headerContains' | 'bodyContains' | 'jsonPathEquals';
  expected?: string | number | boolean;
  target?: string; // header name or JSONPath expression
}

export interface RequestExtraction {
  variable: string;
  source: 'jsonPath' | 'header';
  expression: string;
}

export interface SavedApiRequest {
  id: string;
  name: string;
  folder?: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  notes?: string;
  assertions?: RequestAssertion[];
  extract?: RequestExtraction[];
}

export interface ImportCollectionResult {
  format: 'postman-v2.1' | 'har-1.2' | 'http-file';
  collectionName: string;
  requests: SavedApiRequest[];
  mockRoutes: MockRouteInput[];
  warnings: string[];
}

function makeReqId(idx: number, name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'req';
  return `req_${idx + 1}_${slug}`;
}

function safeHeaderMap(entries: Array<{ key?: unknown; name?: unknown; value?: unknown; disabled?: unknown }>): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const item of entries) {
    if (!item || item.disabled === true) continue;
    const rawKey = typeof item.key === 'string' ? item.key : typeof item.name === 'string' ? item.name : '';
    const key = rawKey.trim();
    if (!key || isDangerousKey(key) || key.startsWith(':')) continue;
    if (/[\r\n]/.test(key)) continue;
    const val = typeof item.value === 'string' ? item.value : String(item.value ?? '');
    if (/[\r\n]/.test(val)) continue;
    out[key] = val;
  }
  return out;
}

/**
 * Resolves `{{VAR_NAME}}` and `{{env.SYSTEM_VAR}}` placeholders across request URL, headers,
 * and body. System `{{env.*}}` variables are only resolved when `options.processEnv` is provided
 * so secrets never need to be stored in plaintext inside `devanvil.json`.
 */
export function interpolateEnvString(
  input: string,
  variables: Record<string, string>,
  options?: { processEnv?: Record<string, string | undefined> },
): string {
  if (!input || !input.includes('{{')) return input;
  return input.replace(/\{\{\s*([A-Za-z0-9_.-]{1,64})\s*\}\}/g, (match, key: string) => {
    if (isDangerousKey(key)) return match;
    if (key.startsWith('env.')) {
      const envKey = key.slice(4);
      if (!envKey || isDangerousKey(envKey) || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(envKey)) {
        return match;
      }
      const envMap = options?.processEnv;
      if (envMap && Object.prototype.hasOwnProperty.call(envMap, envKey) && envMap[envKey] !== undefined) {
        return envMap[envKey]!;
      }
      return match;
    }
    if (Object.prototype.hasOwnProperty.call(variables, key)) {
      return variables[key]!;
    }
    return match;
  });
}

export function interpolateRequestWithEnv(
  req: { method: string; url: string; headers?: Record<string, string>; body?: string },
  variables: Record<string, string>,
  options?: { processEnv?: Record<string, string | undefined> },
): { method: string; url: string; headers: Record<string, string>; body: string } {
  const headers: Record<string, string> = Object.create(null);
  for (const [k, v] of Object.entries(req.headers ?? {})) {
    if (isDangerousKey(k)) continue;
    headers[k] = interpolateEnvString(v, variables, options);
  }
  return {
    method: req.method,
    url: interpolateEnvString(req.url, variables, options),
    headers,
    body: interpolateEnvString(req.body ?? '', variables, options),
  };
}

/**
 * Parses a Postman v2.0 / v2.1 Collection JSON into DevAnvil requests and optional Mock routes
 * (from saved Postman example responses).
 */
export function importPostmanCollection(rawJson: string): ImportCollectionResult {
  const parsed = safeJsonParse<Record<string, unknown>>(rawJson);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid Postman collection JSON');
  }
  const info = (parsed.info && typeof parsed.info === 'object' ? parsed.info : {}) as Record<string, unknown>;
  const collectionName = typeof info.name === 'string' && info.name.trim() ? info.name.trim() : 'Imported Postman Collection';
  const items = Array.isArray(parsed.item) ? parsed.item : null;
  if (!items) {
    throw new Error('Expected Postman Collection JSON with top-level "item" array');
  }

  const requests: SavedApiRequest[] = [];
  const mockRoutes: MockRouteInput[] = [];
  const warnings: string[] = [];

  function extractUrl(urlField: unknown): string {
    if (typeof urlField === 'string') return urlField;
    if (urlField && typeof urlField === 'object') {
      const u = urlField as Record<string, unknown>;
      if (typeof u.raw === 'string' && u.raw.trim()) return u.raw.trim();
      const proto = typeof u.protocol === 'string' ? u.protocol : 'https';
      const host = Array.isArray(u.host) ? u.host.join('.') : typeof u.host === 'string' ? u.host : 'example.com';
      const pth = Array.isArray(u.path) ? `/${u.path.join('/')}` : typeof u.path === 'string' ? u.path : '/';
      return `${proto}://${host}${pth}`;
    }
    return '';
  }

  function walk(list: unknown[], folderPrefix: string, depth: number): void {
    if (depth > 12 || requests.length >= 200) return;
    for (const rawItem of list) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const itemName = typeof item.name === 'string' ? item.name.trim() : 'Unnamed Request';

      // Folder containing nested items
      if (Array.isArray(item.item)) {
        const nextFolder = folderPrefix ? `${folderPrefix} / ${itemName}` : itemName;
        walk(item.item, nextFolder, depth + 1);
        continue;
      }

      if (!item.request || typeof item.request !== 'object') continue;
      const req = item.request as Record<string, unknown>;
      const method = typeof req.method === 'string' ? req.method.toUpperCase() : 'GET';
      const url = extractUrl(req.url);
      if (!url) {
        warnings.push(`Skipped "${itemName}": missing URL`);
        continue;
      }

      const headers = Array.isArray(req.header)
        ? safeHeaderMap(req.header as Array<{ key?: unknown; value?: unknown; disabled?: unknown }>)
        : Object.create(null);

      // Extract Postman Bearer / API Key / Basic Auth cleanly
      if (req.auth && typeof req.auth === 'object') {
        const auth = req.auth as Record<string, unknown>;
        if (auth.type === 'bearer' && Array.isArray(auth.bearer)) {
          const tok = (auth.bearer as Array<Record<string, unknown>>).find((b) => b.key === 'token');
          if (tok && typeof tok.value === 'string' && tok.value) {
            headers['Authorization'] = `Bearer ${tok.value}`;
          }
        } else if (auth.type === 'apikey' && Array.isArray(auth.apikey)) {
          const kEntry = (auth.apikey as Array<Record<string, unknown>>).find((b) => b.key === 'key');
          const vEntry = (auth.apikey as Array<Record<string, unknown>>).find((b) => b.key === 'value');
          if (kEntry && vEntry && typeof kEntry.value === 'string' && typeof vEntry.value === 'string' && !isDangerousKey(kEntry.value)) {
            headers[kEntry.value] = vEntry.value;
          }
        }
      }

      let body = '';
      if (req.body && typeof req.body === 'object') {
        const b = req.body as Record<string, unknown>;
        if (b.mode === 'raw' && typeof b.raw === 'string') {
          body = b.raw;
        } else if (b.mode === 'urlencoded' && Array.isArray(b.urlencoded)) {
          const params = new URLSearchParams();
          for (const kv of b.urlencoded as Array<Record<string, unknown>>) {
            if (kv.disabled === true || typeof kv.key !== 'string') continue;
            params.append(kv.key, typeof kv.value === 'string' ? kv.value : '');
          }
          body = params.toString();
          headers['Content-Type'] ??= 'application/x-www-form-urlencoded';
        }
      }

      requests.push({
        id: makeReqId(requests.length, itemName),
        name: itemName,
        folder: folderPrefix || undefined,
        method,
        url,
        headers,
        body: body || undefined,
        notes: typeof req.description === 'string' ? req.description : undefined,
      });

      // Extract first saved example response -> Live Mock route!
      if (Array.isArray(item.response) && item.response.length > 0 && mockRoutes.length < 100) {
        const sample = item.response[0] as Record<string, unknown>;
        if (sample && typeof sample === 'object') {
          let mockPath = '/imported';
          try {
            const parsedUrl = new URL(url.replace(/\{\{[^}]+\}\}/g, 'http://placeholder.local'));
            mockPath = parsedUrl.pathname || '/';
          } catch {
            const idx = url.indexOf('/');
            mockPath = idx >= 0 ? url.slice(idx).split('?')[0] || '/' : '/';
          }
          mockRoutes.push({
            method,
            path: mockPath.startsWith('/') ? mockPath : `/${mockPath}`,
            status: typeof sample.code === 'number' ? sample.code : 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: typeof sample.body === 'string' ? sample.body : JSON.stringify({ ok: true }),
          });
        }
      }
    }
  }

  walk(items, '', 0);
  return {
    format: 'postman-v2.1',
    collectionName,
    requests,
    mockRoutes,
    warnings,
  };
}

export const MAX_HAR_BYTES = 25 * 1024 * 1024; // 25 MB — real DevTools HAR captures regularly exceed 2 MB

/**
 * Parses a browser DevTools HAR 1.2 archive into replayable DevAnvil API requests
 * AND instant offline Mock routes capturing real status codes and JSON/text responses!
 */
export function importHarArchive(rawJson: string): ImportCollectionResult {
  const parsed = safeJsonParse<Record<string, unknown>>(rawJson, MAX_HAR_BYTES);
  const log = parsed?.log && typeof parsed.log === 'object' ? (parsed.log as Record<string, unknown>) : null;
  const entries = log && Array.isArray(log.entries) ? log.entries : null;
  if (!entries) {
    throw new Error('Expected HAR 1.2 JSON with top-level "log.entries" array');
  }

  const requests: SavedApiRequest[] = [];
  const mockRoutes: MockRouteInput[] = [];
  const seenMockKeys = new Set<string>();
  const warnings: string[] = [];

  for (const rawEntry of entries) {
    if (requests.length >= 200) {
      warnings.push('Truncated HAR import at 200 entries');
      break;
    }
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;
    const req = entry.request && typeof entry.request === 'object' ? (entry.request as Record<string, unknown>) : null;
    if (!req || typeof req.url !== 'string') continue;

    const method = typeof req.method === 'string' ? req.method.toUpperCase() : 'GET';
    const url = req.url;

    // Skip static assets (.png, .css, .js, .woff2) so API requests stay clean
    let pathname = '/';
    try {
      pathname = new URL(url).pathname;
      if (/\.(?:png|jpe?g|gif|webp|svg|ico|css|woff2?|ttf|map)$/i.test(pathname)) continue;
    } catch {
      continue;
    }

    const rawHeaders = Array.isArray(req.headers)
      ? (req.headers as Array<{ name?: unknown; value?: unknown }>)
      : [];
    const headers = safeHeaderMap(
      rawHeaders.filter((h) => {
        const n = typeof h?.name === 'string' ? h.name.toLowerCase() : '';
        return n !== 'host' && n !== 'content-length' && n !== 'accept-encoding' && n !== 'connection';
      }),
    );

    const postData = req.postData && typeof req.postData === 'object' ? (req.postData as Record<string, unknown>) : null;
    const body = postData && typeof postData.text === 'string' ? postData.text : undefined;

    requests.push({
      id: makeReqId(requests.length, `${method}_${pathname}`),
      name: `${method} ${pathname}`,
      method,
      url,
      headers,
      body,
    });

    // Capture real response -> Instant Record-and-Replay Mock Route!
    const resp = entry.response && typeof entry.response === 'object' ? (entry.response as Record<string, unknown>) : null;
    const mockKey = `${method} ${pathname}`;
    if (resp && !seenMockKeys.has(mockKey) && mockRoutes.length < 100) {
      const content = resp.content && typeof resp.content === 'object' ? (resp.content as Record<string, unknown>) : null;
      const mime = typeof content?.mimeType === 'string' ? content.mimeType : 'application/json; charset=utf-8';
      let respText = typeof content?.text === 'string' ? content.text : '';
      if (content?.encoding === 'base64' && respText) {
        try {
          respText = Buffer.from(respText, 'base64').toString('utf8');
        } catch {
          respText = '';
        }
      }
      if (respText.length <= 200_000) {
        seenMockKeys.add(mockKey);
        mockRoutes.push({
          method,
          path: pathname,
          status: typeof resp.status === 'number' && resp.status >= 100 && resp.status <= 599 ? resp.status : 200,
          headers: { 'Content-Type': mime.split(';')[0]!.trim() || 'application/json' },
          body: respText || JSON.stringify({ replayedFromHar: true, path: pathname }),
        });
      }
    }
  }

  return {
    format: 'har-1.2',
    collectionName: 'Imported HAR Capture',
    requests,
    mockRoutes,
    warnings,
  };
}

/**
 * Parses standard `.http` / `.rest` files (VS Code REST Client / JetBrains HTTP Client).
 */
export function importHttpFile(rawText: string): ImportCollectionResult {
  const blocks = rawText.split(/^###.*$/m);
  const requests: SavedApiRequest[] = [];
  const warnings: string[] = [];

  for (const rawBlock of blocks) {
    const lines = rawBlock.replace(/\r\n/g, '\n').split('\n');
    let name = '';
    let i = 0;

    // Leading comments or blank lines
    while (i < lines.length) {
      const t = lines[i]!.trim();
      if (!t) {
        i++;
        continue;
      }
      if (t.startsWith('#') || t.startsWith('//')) {
        if (!name) name = t.replace(/^(?:#+|\/\/)\s*/, '').trim();
        i++;
        continue;
      }
      break;
    }
    if (i >= lines.length) continue;

    const reqLine = lines[i]!.trim();
    const match = reqLine.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)(?:\s+HTTP\/[\d.]+)?$/i);
    if (!match) {
      warnings.push(`Skipped unrecognized request line: "${reqLine.slice(0, 60)}"`);
      continue;
    }
    const method = match[1]!.toUpperCase();
    const url = match[2]!;
    i++;

    const headers: Record<string, string> = Object.create(null);
    while (i < lines.length) {
      const line = lines[i]!;
      if (line.trim() === '') {
        i++;
        break;
      }
      const colon = line.indexOf(':');
      if (colon > 0) {
        const key = line.slice(0, colon).trim();
        const val = line.slice(colon + 1).trim();
        if (key && !isDangerousKey(key)) headers[key] = val;
      }
      i++;
    }

    const body = lines.slice(i).join('\n').trim();
    requests.push({
      id: makeReqId(requests.length, name || `${method}_${url}`),
      name: name || `${method} ${url}`,
      method,
      url,
      headers,
      body: body || undefined,
    });
  }

  return {
    format: 'http-file',
    collectionName: 'Imported .http File',
    requests,
    mockRoutes: [],
    warnings,
  };
}

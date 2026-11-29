import * as http from 'node:http';
import * as https from 'node:https';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { DEFAULT_MAX_BODY_BYTES, DEFAULT_MAX_DECOMPRESS_BYTES, validateProxyTargetUrl } from '../core/security.js';

export interface ProxyRequestInput {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  followRedirects?: boolean;
}

export interface ProxyResponseResult {
  status: number;
  statusText: string;
  finalUrl: string;
  redirects: number;
  headers: Record<string, string>;
  body: string;
  contentType: string;
  sizeBytes: number;
  truncated: boolean;
  timings: {
    dnsValidateMs: number;
    ttfbMs: number;
    totalMs: number;
  };
}

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_REDIRECTS = 5;

const STRIPPED_REQ_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
]);

function decompressBody(raw: Buffer, encodingHeader: string | undefined): Buffer {
  const enc = (encodingHeader ?? '').toLowerCase().trim();
  if (!enc || enc === 'identity') return raw;
  try {
    if (enc === 'gzip' || enc === 'x-gzip') {
      return gunzipSync(raw, { maxOutputLength: DEFAULT_MAX_DECOMPRESS_BYTES });
    }
    if (enc === 'deflate') {
      return inflateSync(raw, { maxOutputLength: DEFAULT_MAX_DECOMPRESS_BYTES });
    }
    if (enc === 'br') {
      return brotliDecompressSync(raw, { maxOutputLength: DEFAULT_MAX_DECOMPRESS_BYTES });
    }
  } catch {
    return raw;
  }
  return raw;
}

export async function executeProxyRequest(
  input: ProxyRequestInput,
  options: { allowPrivate?: boolean } = {},
): Promise<ProxyResponseResult> {
  const method = (input.method || 'GET').toUpperCase().trim();
  if (!ALLOWED_METHODS.has(method)) {
    throw new Error(`Unsupported HTTP method "${method}"`);
  }

  const bodyStr = input.body ?? '';
  if (Buffer.byteLength(bodyStr, 'utf8') > DEFAULT_MAX_BODY_BYTES) {
    throw new Error(`Request body exceeds ${DEFAULT_MAX_BODY_BYTES} byte limit`);
  }

  const timeoutMs = Math.min(Math.max(Number(input.timeoutMs ?? 15_000), 500), 30_000);
  const followRedirects = input.followRedirects !== false;

  let currentUrl = input.url.trim();
  let currentMethod = method;
  let currentBody = bodyStr;
  let activeHeaders: Record<string, string> =
    input.headers && typeof input.headers === 'object' && !Array.isArray(input.headers)
      ? { ...input.headers }
      : {};
  let redirects = 0;
  let totalDnsMs = 0;
  const startedAt = performance.now();

  while (true) {
    const dnsStart = performance.now();
    const target = await validateProxyTargetUrl(currentUrl, { allowPrivate: options.allowPrivate });
    totalDnsMs += performance.now() - dnsStart;

    const cleanHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(activeHeaders)) {
      const trimmedKey = k.trim();
      const lower = trimmedKey.toLowerCase();
      if (!lower || STRIPPED_REQ_HEADERS.has(lower)) continue;
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(trimmedKey) || /[\r\n\0]/.test(String(v))) {
        throw new Error(`Invalid CRLF or illegal characters in header "${k}"`);
      }
      cleanHeaders[trimmedKey] = String(v);
    }

    if (!Object.keys(cleanHeaders).some((k) => k.toLowerCase() === 'user-agent')) {
      cleanHeaders['User-Agent'] = 'DevAnvil/2.1.1 (Local-First Developer Studio)';
    }
    if (!Object.keys(cleanHeaders).some((k) => k.toLowerCase() === 'accept-encoding')) {
      cleanHeaders['Accept-Encoding'] = 'gzip, deflate, br';
    }

    const sendBody = currentMethod !== 'GET' && currentMethod !== 'HEAD' && currentBody.length > 0;
    const bodyBuf = sendBody ? Buffer.from(currentBody, 'utf8') : undefined;
    if (bodyBuf) {
      cleanHeaders['Content-Length'] = String(bodyBuf.length);
    }

    const hopResult = await new Promise<{
      status: number;
      statusText: string;
      headers: Record<string, string>;
      rawBody: Buffer;
      truncated: boolean;
      ttfbMs: number;
    }>((resolve, reject) => {
      const transport = target.url.protocol === 'https:' ? https : http;
      const reqStart = performance.now();

      const req = transport.request(
        {
          protocol: target.url.protocol,
          hostname: target.url.hostname,
          port: target.url.port || (target.url.protocol === 'https:' ? 443 : 80),
          path: `${target.url.pathname}${target.url.search}`,
          method: currentMethod,
          headers: cleanHeaders,
          timeout: timeoutMs,
          // Pin the already-validated IP address to eliminate DNS rebinding (TOCTOU)
          lookup: ((_hostname: string, lookupOpts: { all?: boolean } | ((err: NodeJS.ErrnoException | null, addr: string, fam: number) => void), cb?: (err: NodeJS.ErrnoException | null, addr: string | Array<{ address: string; family: number }>, fam?: number) => void) => {
            if (typeof lookupOpts === 'function') {
              lookupOpts(null, target.resolvedAddress, target.family);
              return;
            }
            if (lookupOpts && lookupOpts.all) {
              cb?.(null, [{ address: target.resolvedAddress, family: target.family }]);
              return;
            }
            cb?.(null, target.resolvedAddress, target.family);
          }) as http.RequestOptions['lookup'],
        },
        (res) => {
          const ttfbMs = performance.now() - reqStart;
          const chunks: Buffer[] = [];
          let received = 0;
          let truncated = false;

          res.on('data', (chunk: Buffer) => {
            if (received + chunk.length > MAX_RESPONSE_BYTES) {
              const remaining = Math.max(MAX_RESPONSE_BYTES - received, 0);
              if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
              truncated = true;
              res.destroy();
              return;
            }
            chunks.push(chunk);
            received += chunk.length;
          });

          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            const respHeaders: Record<string, string> = {};
            for (const [hk, hv] of Object.entries(res.headers)) {
              if (hv !== undefined) {
                respHeaders[hk] = Array.isArray(hv) ? hv.join(', ') : String(hv);
              }
            }
            resolve({
              status: res.statusCode ?? 0,
              statusText: res.statusMessage ?? '',
              headers: respHeaders,
              rawBody: Buffer.concat(chunks),
              truncated,
              ttfbMs,
            });
          };

          res.on('end', finish);
          res.on('close', () => {
            if (truncated) finish();
          });
          res.on('error', (err) => {
            if (truncated) finish();
            else reject(err);
          });
        },
      );

      req.on('timeout', () => {
        req.destroy(new Error(`Upstream request timed out after ${timeoutMs}ms`));
      });
      req.on('error', reject);
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });

    const isRedirect =
      followRedirects &&
      [301, 302, 303, 307, 308].includes(hopResult.status) &&
      typeof hopResult.headers['location'] === 'string' &&
      hopResult.headers['location'].length > 0;

    if (isRedirect) {
      redirects++;
      if (redirects > MAX_REDIRECTS) {
        throw new Error(`Exceeded maximum redirect hops (${MAX_REDIRECTS})`);
      }
      const nextUrlObj = new URL(hopResult.headers['location']!, target.url);
      // Strip sensitive credentials when redirected across origins
      if (nextUrlObj.origin !== target.url.origin) {
        const filtered: Record<string, string> = {};
        for (const [hk, hv] of Object.entries(activeHeaders)) {
          const lower = hk.toLowerCase();
          if (lower !== 'authorization' && lower !== 'cookie' && lower !== 'proxy-authorization') {
            filtered[hk] = hv;
          }
        }
        activeHeaders = filtered;
      }
      currentUrl = nextUrlObj.toString();
      if (hopResult.status === 303 || ((hopResult.status === 301 || hopResult.status === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET';
        currentBody = '';
      }
      continue;
    }

    const decodedBuf = hopResult.truncated
      ? hopResult.rawBody
      : decompressBody(hopResult.rawBody, hopResult.headers['content-encoding']);
    const totalMs = performance.now() - startedAt;

    return {
      status: hopResult.status,
      statusText: hopResult.statusText,
      finalUrl: target.url.toString(),
      redirects,
      headers: hopResult.headers,
      body: decodedBuf.toString('utf8'),
      contentType: hopResult.headers['content-type'] ?? 'text/plain',
      sizeBytes: decodedBuf.length,
      truncated: hopResult.truncated,
      timings: {
        dnsValidateMs: Math.round(totalDnsMs * 100) / 100,
        ttfbMs: Math.round(hopResult.ttfbMs * 100) / 100,
        totalMs: Math.round(totalMs * 100) / 100,
      },
    };
  }
}

export interface SseCapturedEvent {
  index: number;
  event: string;
  id?: string;
  data: string;
  deltaMs: number;
}

export interface SseStreamResult {
  status: number;
  contentType: string;
  finalUrl: string;
  ttfbMs: number;
  totalMs: number;
  eventCount: number;
  bytesReceived: number;
  stoppedReason: 'eof' | 'max-events' | 'timeout' | 'max-bytes';
  events: SseCapturedEvent[];
}

/**
 * Connects to an SSE (Server-Sent Events) stream (e.g. AI LLM streaming APIs or live hooks)
 * with the same SSRF + DNS-pinning guard, capturing events + Time-To-First-Token (TTFT).
 */
export async function executeSseStreamRequest(
  input: ProxyRequestInput & { maxEvents?: number; maxDurationMs?: number },
  options: { allowPrivate?: boolean } = {},
): Promise<SseStreamResult> {
  const method = (input.method || 'GET').toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    throw new Error(`Unsupported HTTP method: ${method}`);
  }
  const maxEvents = Math.min(Math.max(input.maxEvents ?? 40, 1), 200);
  const maxDurationMs = Math.min(Math.max(input.maxDurationMs ?? 8_000, 500), 25_000);
  const maxBytes = 2 * 1024 * 1024;

  const target = await validateProxyTargetUrl(input.url, { allowPrivate: options.allowPrivate });
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) {
    const trimmedKey = k.trim();
    const lower = trimmedKey.toLowerCase();
    if (!lower || STRIPPED_REQ_HEADERS.has(lower)) continue;
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(trimmedKey) || /[\r\n\0]/.test(String(v))) {
      throw new Error(`Invalid CRLF or illegal characters in header "${k}"`);
    }
    headers[trimmedKey] = String(v);
  }
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'accept')) {
    headers['Accept'] = 'text/event-stream';
  }
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'user-agent')) {
    headers['User-Agent'] = 'DevAnvil/2.1.1 (Local SSE Studio)';
  }

  let bodyBuf: Buffer | undefined;
  if (input.body && method !== 'GET' && method !== 'HEAD') {
    bodyBuf = Buffer.from(input.body, 'utf8');
    if (bodyBuf.byteLength > DEFAULT_MAX_BODY_BYTES) {
      throw new Error(`SSE request body exceeds ${DEFAULT_MAX_BODY_BYTES} byte limit`);
    }
    headers['Content-Length'] = String(bodyBuf.length);
  }

  const startedAt = performance.now();
  const transport = target.url.protocol === 'https:' ? https : http;
  const port = target.url.port ? Number(target.url.port) : target.url.protocol === 'https:' ? 443 : 80;

  return new Promise<SseStreamResult>((resolve, reject) => {
    let settled = false;
    let ttfbMs = 0;
    let bytesReceived = 0;
    let bufferText = '';
    const events: SseCapturedEvent[] = [];
    let stoppedReason: SseStreamResult['stoppedReason'] = 'eof';
    let status = 0;
    let contentType = 'text/event-stream';

    const finish = (reason: SseStreamResult['stoppedReason'], req: http.ClientRequest) => {
      if (settled) return;
      settled = true;
      stoppedReason = reason;
      clearTimeout(timer);
      req.destroy();
      resolve({
        status,
        contentType,
        finalUrl: target.url.toString(),
        ttfbMs: Math.round(ttfbMs * 100) / 100,
        totalMs: Math.round((performance.now() - startedAt) * 100) / 100,
        eventCount: events.length,
        bytesReceived,
        stoppedReason,
        events,
      });
    };

    const req = transport.request(
      {
        hostname: target.url.hostname,
        port,
        path: `${target.url.pathname}${target.url.search}`,
        method,
        headers,
        lookup: ((
          _hostname: string,
          lookupOpts: { all?: boolean } | ((err: NodeJS.ErrnoException | null, addr: string, fam: number) => void),
          cb?: (err: NodeJS.ErrnoException | null, addr: string | Array<{ address: string; family: number }>, fam?: number) => void,
        ) => {
          if (typeof lookupOpts === 'function') {
            lookupOpts(null, target.resolvedAddress, target.family);
            return;
          }
          if (lookupOpts && lookupOpts.all) {
            cb?.(null, [{ address: target.resolvedAddress, family: target.family }]);
            return;
          }
          cb?.(null, target.resolvedAddress, target.family);
        }) as http.RequestOptions['lookup'],
      },
      (res) => {
        status = res.statusCode ?? 0;
        contentType = String(res.headers['content-type'] ?? 'text/event-stream');
        ttfbMs = performance.now() - startedAt;

        res.on('data', (chunk: Buffer) => {
          if (settled) return;
          bytesReceived += chunk.length;
          if (bytesReceived > maxBytes) {
            finish('max-bytes', req);
            return;
          }
          bufferText += chunk.toString('utf8').replace(/\r\n/g, '\n');

          let sep = bufferText.indexOf('\n\n');
          while (sep !== -1) {
            const rawFrame = bufferText.slice(0, sep);
            bufferText = bufferText.slice(sep + 2);
            sep = bufferText.indexOf('\n\n');

            if (!rawFrame.trim()) continue;
            let evName = 'message';
            let evId: string | undefined;
            const dataLines: string[] = [];
            for (const line of rawFrame.split('\n')) {
              if (line.startsWith(':')) continue;
              if (line.startsWith('event:')) evName = line.slice(6).trim();
              else if (line.startsWith('id:')) evId = line.slice(3).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
            }
            if (dataLines.length > 0) {
              if (events.length === 0) ttfbMs = performance.now() - startedAt;
              events.push({
                index: events.length + 1,
                event: evName,
                id: evId,
                data: dataLines.join('\n'),
                deltaMs: Math.round((performance.now() - startedAt) * 100) / 100,
              });
              if (events.length >= maxEvents) {
                finish('max-events', req);
                return;
              }
            }
          }
        });

        res.on('end', () => finish('eof', req));
        res.on('error', (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        });
      },
    );

    const timer = setTimeout(() => finish('timeout', req), maxDurationMs);
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}


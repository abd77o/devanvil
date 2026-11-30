import * as http from 'node:http';
import * as https from 'node:https';
import { StringDecoder } from 'node:string_decoder';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import {
  DEFAULT_MAX_BODY_BYTES,
  DEFAULT_MAX_DECOMPRESS_BYTES,
  validateProxyTargetUrl,
  type ValidatedProxyTarget,
} from '../core/security.js';
import { DEVANVIL_VERSION } from '../core/version.js';

export interface ProxyRequestInput {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  followRedirects?: boolean;
  /** When true, response body bytes are counted for throughput metrics but discarded from memory (used by Load Tester). */
  discardBody?: boolean;
  /** Additional header names (case-insensitive) to strip on cross-origin redirects or HTTPS->HTTP downgrades. */
  sensitiveRedirectHeaders?: string[];
  /** Explicit opt-in to retain auth/credential headers across cross-origin redirects (default: false — fail-closed). */
  forwardAuthHeadersOnCrossOriginRedirect?: boolean;
}

export interface ProxyResponseResult {
  status: number;
  statusText: string;
  finalUrl: string;
  redirects: number;
  headers: Record<string, string>;
  /** Preserved individual Set-Cookie headers (never comma-joined per RFC 9110). */
  setCookies?: string[];
  body: string;
  contentType: string;
  sizeBytes: number;
  truncated: boolean;
  warnings?: string[];
  timings: {
    dnsValidateMs: number;
    ttfbMs: number;
    totalMs: number;
  };
}

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_REDIRECTS = 5;

const STANDARD_SENSITIVE_REDIRECT_HEADERS = new Set([
  'authorization',
  'cookie',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'apikey',
  'x-auth-token',
  'x-access-token',
  'x-secret-key',
  'x-session-token',
  'x-csrf-token',
  'x-xsrf-token',
  'x-devanvil-token',
  'x-functions-key',
  'ocp-apim-subscription-key',
  'private-token',
]);

const SENSITIVE_REDIRECT_HEADER_RE =
  /(?:^|[-_])(api[-_]?key|apikey|auth|token|secret|password|credential|session|cookie|signature)(?:$|[-_])/i;

function isSensitiveRedirectHeader(name: string, extraSensitive: Set<string>): boolean {
  const lower = name.toLowerCase();
  return (
    STANDARD_SENSITIVE_REDIRECT_HEADERS.has(lower) ||
    extraSensitive.has(lower) ||
    SENSITIVE_REDIRECT_HEADER_RE.test(lower)
  );
}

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

function isRetryableConnectError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code === 'ECONNREFUSED' || code === 'ENETUNREACH' || code === 'EHOSTUNREACH';
}

function getCandidateAddresses(target: ValidatedProxyTarget): Array<{ address: string; family: 4 | 6 }> {
  return target.resolvedAddresses && target.resolvedAddresses.length > 0
    ? target.resolvedAddresses
    : [{ address: target.resolvedAddress, family: target.family }];
}

function buildPinnedLookup(
  addr: { address: string; family: 4 | 6 },
): http.RequestOptions['lookup'] {
  return ((
    _hostname: string,
    lookupOpts: { all?: boolean } | ((err: NodeJS.ErrnoException | null, address: string, family: number) => void),
    cb?: (err: NodeJS.ErrnoException | null, address: string | Array<{ address: string; family: number }>, family?: number) => void,
  ) => {
    if (typeof lookupOpts === 'function') {
      lookupOpts(null, addr.address, addr.family);
      return;
    }
    if (lookupOpts && lookupOpts.all) {
      cb?.(null, [{ address: addr.address, family: addr.family }]);
      return;
    }
    cb?.(null, addr.address, addr.family);
  }) as http.RequestOptions['lookup'];
}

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
  const discardBody = Boolean(input.discardBody);

  let currentUrl = input.url.trim();
  let currentMethod = method;
  let currentBody = bodyStr;
  let activeHeaders: Record<string, string> =
    input.headers && typeof input.headers === 'object' && !Array.isArray(input.headers)
      ? { ...input.headers }
      : {};
  let redirects = 0;
  let totalDnsMs = 0;
  const warnings: string[] = [];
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
      cleanHeaders['User-Agent'] = `DevAnvil/${DEVANVIL_VERSION} (Local-First Developer Studio)`;
    }
    if (!Object.keys(cleanHeaders).some((k) => k.toLowerCase() === 'accept-encoding')) {
      cleanHeaders['Accept-Encoding'] = 'gzip, deflate, br';
    }

    const sendBody = currentMethod !== 'GET' && currentMethod !== 'HEAD' && currentBody.length > 0;
    const bodyBuf = sendBody ? Buffer.from(currentBody, 'utf8') : undefined;
    if (bodyBuf) {
      cleanHeaders['Content-Length'] = String(bodyBuf.length);
    }

    const attemptHop = (addr: { address: string; family: 4 | 6 }) =>
      new Promise<{
        status: number;
        statusText: string;
  headers: Record<string, string>;
  setCookies?: string[];
  rawBody: Buffer;
        receivedBytes: number;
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
            // Pin each already-validated IP address to eliminate DNS rebinding (TOCTOU)
            lookup: buildPinnedLookup(addr),
          },
          (res) => {
            const ttfbMs = performance.now() - reqStart;
            const chunks: Buffer[] = [];
            let received = 0;
            let truncated = false;

            res.on('data', (chunk: Buffer) => {
              if (discardBody) {
                received += chunk.length;
                if (received > MAX_RESPONSE_BYTES) {
                  truncated = true;
                  res.destroy();
                }
                return;
              }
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
              let setCookies: string[] | undefined;
              for (const [hk, hv] of Object.entries(res.headers)) {
                if (hv !== undefined) {
                  if (hk.toLowerCase() === 'set-cookie') {
                    setCookies = Array.isArray(hv) ? hv.map(String) : [String(hv)];
                    // RFC 9110: never comma-join Set-Cookie headers (Expires dates contain commas)
                    respHeaders[hk] = setCookies.join('\n');
                  } else {
                    respHeaders[hk] = Array.isArray(hv) ? hv.join(', ') : String(hv);
                  }
                }
              }
              resolve({
                status: res.statusCode ?? 0,
                statusText: res.statusMessage ?? '',
                headers: respHeaders,
                ...(setCookies && setCookies.length > 0 ? { setCookies } : {}),
                rawBody: discardBody ? Buffer.alloc(0) : Buffer.concat(chunks),
                receivedBytes: received,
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

    // Try every validated DNS record (dual-stack IPv6 -> IPv4 fallback) without re-querying DNS
    const candidates = getCandidateAddresses(target);
    let hopResult: Awaited<ReturnType<typeof attemptHop>> | undefined;
    for (let i = 0; i < candidates.length; i++) {
      try {
        hopResult = await attemptHop(candidates[i]!);
        break;
      } catch (err) {
        if (!isRetryableConnectError(err) || i === candidates.length - 1) {
          throw err;
        }
      }
    }
    if (!hopResult) {
      throw new Error('Upstream request failed without response');
    }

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
      const originChanged = nextUrlObj.origin !== target.url.origin;
      const protocolDowngrade = target.url.protocol === 'https:' && nextUrlObj.protocol === 'http:';
      // Strip standard & custom credential headers on cross-origin redirects or HTTPS->HTTP downgrades unless explicitly opted in
      if ((originChanged || protocolDowngrade) && !input.forwardAuthHeadersOnCrossOriginRedirect) {
        const extraSensitive = new Set(
          (input.sensitiveRedirectHeaders ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean),
        );
        const filtered: Record<string, string> = {};
        const strippedNames: string[] = [];
        for (const [hk, hv] of Object.entries(activeHeaders)) {
          if (isSensitiveRedirectHeader(hk, extraSensitive)) {
            strippedNames.push(hk);
          } else {
            filtered[hk] = hv;
          }
        }
        if (strippedNames.length > 0) {
          const reason = protocolDowngrade
            ? `HTTPS -> HTTP downgrade redirect (${target.url.origin} -> ${nextUrlObj.origin})`
            : `cross-origin redirect (${target.url.origin} -> ${nextUrlObj.origin})`;
          warnings.push(
            `Stripped ${strippedNames.join(', ')} header(s) on ${reason} per RFC 9110 credential protection rules.`,
          );
        }
        activeHeaders = filtered;
      } else if (protocolDowngrade) {
        warnings.push(
          `Warning: redirect downgraded transport from HTTPS to plaintext HTTP (${target.url.origin} -> ${nextUrlObj.origin}) with credential forwarding enabled.`,
        );
      }
      currentUrl = nextUrlObj.toString();
      if (hopResult.status === 303 || ((hopResult.status === 301 || hopResult.status === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET';
        currentBody = '';
      }
      continue;
    }

    const decodedBuf = discardBody
      ? Buffer.alloc(0)
      : hopResult.truncated
        ? hopResult.rawBody
        : decompressBody(hopResult.rawBody, hopResult.headers['content-encoding']);
    const totalMs = performance.now() - startedAt;

    return {
      status: hopResult.status,
      statusText: hopResult.statusText,
      finalUrl: target.url.toString(),
      redirects,
      headers: hopResult.headers,
      ...(hopResult.setCookies ? { setCookies: hopResult.setCookies } : {}),
      body: discardBody ? '' : decodedBuf.toString('utf8'),
      contentType: hopResult.headers['content-type'] ?? 'text/plain',
      sizeBytes: discardBody ? hopResult.receivedBytes : decodedBuf.length,
      truncated: hopResult.truncated,
      ...(warnings.length > 0 ? { warnings } : {}),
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
  stoppedReason: 'eof' | 'max-events' | 'timeout' | 'max-bytes' | 'http-error';
  warnings?: string[];
  errorBody?: string;
  events: SseCapturedEvent[];
}

/**
 * Connects to an SSE (Server-Sent Events) stream (e.g. AI LLM streaming APIs or live hooks)
 * with the same SSRF + DNS-pinning guard, redirect handling, UTF-8 multi-byte decoding,
 * and Time-To-First-Token (TTFT) capture.
 */
export async function executeSseStreamRequest(
  input: ProxyRequestInput & { maxEvents?: number; maxDurationMs?: number },
  options: { allowPrivate?: boolean } = {},
): Promise<SseStreamResult> {
  let currentMethod = (input.method || 'GET').toUpperCase();
  if (!ALLOWED_METHODS.has(currentMethod)) {
    throw new Error(`Unsupported HTTP method: ${currentMethod}`);
  }
  const maxEvents = Math.min(Math.max(input.maxEvents ?? 40, 1), 200);
  const maxDurationMs = Math.min(Math.max(input.maxDurationMs ?? 8_000, 500), 25_000);
  const maxBytes = 2 * 1024 * 1024;
  const followRedirects = input.followRedirects !== false;

  let activeHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) {
    const trimmedKey = k.trim();
    const lower = trimmedKey.toLowerCase();
    if (!lower || STRIPPED_REQ_HEADERS.has(lower)) continue;
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(trimmedKey) || /[\r\n\0]/.test(String(v))) {
      throw new Error(`Invalid CRLF or illegal characters in header "${k}"`);
    }
    activeHeaders[trimmedKey] = String(v);
  }
  if (!Object.keys(activeHeaders).some((k) => k.toLowerCase() === 'accept')) {
    activeHeaders['Accept'] = 'text/event-stream';
  }
  if (!Object.keys(activeHeaders).some((k) => k.toLowerCase() === 'user-agent')) {
    activeHeaders['User-Agent'] = `DevAnvil/${DEVANVIL_VERSION} (Local SSE Studio)`;
  }

  let currentBody = input.body ?? '';
  let currentUrl = input.url;
  let redirects = 0;
  const warnings: string[] = [];
  const startedAt = performance.now();

  while (true) {
    const target = await validateProxyTargetUrl(currentUrl, { allowPrivate: options.allowPrivate });
    const reqHeaders: Record<string, string> = { ...activeHeaders };
    let bodyBuf: Buffer | undefined;
    if (currentBody && currentMethod !== 'GET' && currentMethod !== 'HEAD') {
      bodyBuf = Buffer.from(currentBody, 'utf8');
      if (bodyBuf.byteLength > DEFAULT_MAX_BODY_BYTES) {
        throw new Error(`SSE request body exceeds ${DEFAULT_MAX_BODY_BYTES} byte limit`);
      }
      reqHeaders['Content-Length'] = String(bodyBuf.length);
    }

    const transport = target.url.protocol === 'https:' ? https : http;
    const port = target.url.port ? Number(target.url.port) : target.url.protocol === 'https:' ? 443 : 80;
    const candidates = getCandidateAddresses(target);

    type SseAttemptOutcome =
      | { kind: 'redirect'; status: number; location: string }
      | { kind: 'result'; result: SseStreamResult };

    const attemptSse = (addr: { address: string; family: 4 | 6 }) =>
      new Promise<SseAttemptOutcome>((resolve, reject) => {
        let settled = false;
        let ttfbMs = 0;
        let bytesReceived = 0;
        let bufferText = '';
        const decoder = new StringDecoder('utf8');
        const events: SseCapturedEvent[] = [];
        let status = 0;
        let contentType = 'text/event-stream';
        let errorChunks: Buffer[] = [];

        const processFrames = (flushFinal = false) => {
          if (flushFinal) {
            bufferText += decoder.end().replace(/\r\n/g, '\n');
          }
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
              if (events.length >= maxEvents) return true;
            }
          }
          return false;
        };

        const finish = (reason: SseStreamResult['stoppedReason'], req: http.ClientRequest) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (reason === 'eof') processFrames(true);
          req.destroy();
          const errorBody =
            reason === 'http-error' && errorChunks.length > 0
              ? Buffer.concat(errorChunks).toString('utf8').slice(0, 8192)
              : undefined;
          resolve({
            kind: 'result',
            result: {
              status,
              contentType,
              finalUrl: target.url.toString(),
              ttfbMs: Math.round(ttfbMs * 100) / 100,
              totalMs: Math.round((performance.now() - startedAt) * 100) / 100,
              eventCount: events.length,
              bytesReceived,
              stoppedReason: reason,
              ...(warnings.length > 0 ? { warnings } : {}),
              ...(errorBody ? { errorBody } : {}),
              events,
            },
          });
        };

        const req = transport.request(
          {
            hostname: target.url.hostname,
            port,
            path: `${target.url.pathname}${target.url.search}`,
            method: currentMethod,
            headers: reqHeaders,
            lookup: buildPinnedLookup(addr),
          },
          (res) => {
            status = res.statusCode ?? 0;
            contentType = String(res.headers['content-type'] ?? '');
            ttfbMs = performance.now() - startedAt;

            const loc = typeof res.headers['location'] === 'string' ? res.headers['location'] : undefined;
            if (followRedirects && [301, 302, 303, 307, 308].includes(status) && loc) {
              settled = true;
              clearTimeout(timer);
              res.resume();
              req.destroy();
              resolve({ kind: 'redirect', status, location: loc });
              return;
            }

            if (status >= 400) {
              warnings.push(`SSE endpoint returned HTTP error status ${status}`);
              res.on('data', (chunk: Buffer) => {
                if (bytesReceived < 8192) errorChunks.push(chunk);
                bytesReceived += chunk.length;
              });
              res.on('end', () => finish('http-error', req));
              res.on('error', () => finish('http-error', req));
              return;
            }

            if (contentType && !contentType.toLowerCase().includes('text/event-stream')) {
              warnings.push(`Unexpected SSE Content-Type "${contentType}" (expected text/event-stream)`);
            }

            res.on('data', (chunk: Buffer) => {
              if (settled) return;
              bytesReceived += chunk.length;
              if (bytesReceived > maxBytes) {
                finish('max-bytes', req);
                return;
              }
              bufferText += decoder.write(chunk).replace(/\r\n/g, '\n');
              if (processFrames(false)) {
                finish('max-events', req);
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

        const remainingMs = Math.max(100, maxDurationMs - (performance.now() - startedAt));
        const timer = setTimeout(() => finish('timeout', req), remainingMs);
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

    let outcome: SseAttemptOutcome | undefined;
    let lastErr: unknown;
    for (let i = 0; i < candidates.length; i++) {
      try {
        outcome = await attemptSse(candidates[i]!);
        break;
      } catch (err) {
        lastErr = err;
        if (!isRetryableConnectError(err) || i === candidates.length - 1) throw err;
      }
    }
    if (!outcome) {
      throw lastErr instanceof Error ? lastErr : new Error('SSE stream request failed');
    }

    if (outcome.kind === 'result') {
      return outcome.result;
    }

    redirects++;
    if (redirects > MAX_REDIRECTS) {
      throw new Error(`Exceeded maximum SSE redirect hops (${MAX_REDIRECTS})`);
    }
    const nextUrlObj = new URL(outcome.location, target.url);
    const originChanged = nextUrlObj.origin !== target.url.origin;
    const protocolDowngrade = target.url.protocol === 'https:' && nextUrlObj.protocol === 'http:';
    if ((originChanged || protocolDowngrade) && !input.forwardAuthHeadersOnCrossOriginRedirect) {
      const extraSensitive = new Set(
        (input.sensitiveRedirectHeaders ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean),
      );
      const filtered: Record<string, string> = {};
      const strippedNames: string[] = [];
      for (const [hk, hv] of Object.entries(activeHeaders)) {
        if (isSensitiveRedirectHeader(hk, extraSensitive)) strippedNames.push(hk);
        else filtered[hk] = hv;
      }
      if (strippedNames.length > 0) {
        warnings.push(
          `Stripped ${strippedNames.join(', ')} header(s) on SSE cross-origin redirect (${target.url.origin} -> ${nextUrlObj.origin}).`,
        );
      }
      activeHeaders = filtered;
    }
    currentUrl = nextUrlObj.toString();
    if (outcome.status === 303 || ((outcome.status === 301 || outcome.status === 302) && currentMethod === 'POST')) {
      currentMethod = 'GET';
      currentBody = '';
    }
  }
}

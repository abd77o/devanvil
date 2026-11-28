import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import * as http from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertData, formatSql, queryJsonPath, type DataFormat } from '../core/converters.js';
import { describeCron, getNextCronRuns, parseTimestamp } from '../core/cron.js';
import {
  decryptAesGcm,
  deriveKey,
  encryptAesGcm,
  generateApiKey,
  generateAsymmetricKeyPair,
  generateNanoId,
  generatePassword,
  generateUlid,
  generateUuidV4,
  generateUuidV7,
  hashText,
  hmacText,
  type HashAlgorithm,
} from '../core/crypto.js';
import { generateCodeSnippets, parseCurlCommand } from '../core/curl.js';
import { diffJsonSemantic, diffText } from '../core/diff.js';
import { decodeText, encodeText, type EncodingCodec } from '../core/encoding.js';
import { decodeJwt, signJwt, verifyJwt, type JwtAlgorithm } from '../core/jwt.js';
import {
  calculateCidr,
  checkColorContrast,
  HTTP_STATUS_CODES,
  parseChmod,
  parseHexColor,
} from '../core/network.js';
import { PIPELINE_OPERATIONS, runPipeline, type PipelineStep } from '../core/pipeline.js';
import { REGEX_PRESETS, testRegex } from '../core/regex.js';
import {
  assertSafeChannelName,
  DEFAULT_MAX_BODY_BYTES,
  isOriginAllowed,
  safeJsonParse,
} from '../core/security.js';
import { executeProxyRequest } from './http-proxy.js';
import { MockStore } from './mock-store.js';
import { WebhookStore } from './webhook-store.js';

export interface DevAnvilServerOptions {
  host?: string;
  port?: number;
  allowPrivateProxy?: boolean;
  denyIframe?: boolean;
  uiDir?: string;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function applySecurityHeaders(res: ServerResponse, denyIframe: boolean): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', denyIframe ? `${CSP_POLICY}; frame-ancestors 'none'` : CSP_POLICY);
  if (denyIframe) {
    res.setHeader('X-Frame-Options', 'DENY');
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown, denyIframe: boolean): void {
  applySecurityHeaders(res, denyIframe);
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
  });
  res.end(body);
}

async function readBody(req: IncomingMessage, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        rejectBody(Object.assign(new Error(`Payload exceeds maximum limit (${maxBytes} bytes)`), { statusCode: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!aborted) resolveBody(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (!aborted) rejectBody(err);
    });
  });
}

async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  const raw = await readBody(req);
  if (!raw.trim()) return {} as T;
  return safeJsonParse<T>(raw);
}

function resolveUiDir(customDir?: string): string {
  if (customDir) return resolve(customDir);
  const here = dirname(fileURLToPath(import.meta.url));
  const candidateDist = resolve(here, '..', 'ui');
  if (existsSync(join(candidateDist, 'index.html'))) return candidateDist;
  const candidateSrc = resolve(process.cwd(), 'src', 'ui');
  if (existsSync(join(candidateSrc, 'index.html'))) return candidateSrc;
  return candidateDist;
}

export interface DevAnvilInstance {
  server: Server;
  mockStore: MockStore;
  webhookStore: WebhookStore;
  start: () => Promise<{ host: string; port: number; url: string }>;
  stop: () => Promise<void>;
}

export function createDevAnvilServer(options: DevAnvilServerOptions = {}): DevAnvilInstance {
  const bindHost = options.host ?? '127.0.0.1';
  const bindPort = options.port ?? 4321;
  const allowPrivateProxy = Boolean(options.allowPrivateProxy);
  const denyIframe = Boolean(options.denyIframe);
  const uiRoot = resolveUiDir(options.uiDir);
  const startedAt = Date.now();

  const mockStore = new MockStore(true);
  const webhookStore = new WebhookStore();

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err: Error & { statusCode?: number }) => {
      if (!res.headersSent) {
        const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 400;
        sendJson(res, status, { error: err.message || 'Internal server error' }, denyIframe);
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.url ?? '/';
    const urlObj = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    // 1. Live Mock API Server: /mock/*
    if (pathname === '/mock' || pathname.startsWith('/mock/')) {
      const relativePath = pathname.slice(5) || '/';
      const query: Record<string, string> = {};
      urlObj.searchParams.forEach((v, k) => {
        query[k] = v;
      });
      // Drain incoming body safely so keep-alive sockets stay clean
      await readBody(req, 512 * 1024);
      const matched = mockStore.match(method, relativePath, query);
      if (!matched) {
        sendJson(
          res,
          404,
          {
            error: 'No matching DevAnvil mock route',
            method,
            path: relativePath,
            hint: 'Create or enable a route in DevAnvil -> Mock & Webhooks',
          },
          denyIframe,
        );
        return;
      }
      if (matched.route.delayMs > 0) {
        await new Promise((r) => setTimeout(r, matched.route.delayMs));
      }
      applySecurityHeaders(res, denyIframe);
      const outHeaders: Record<string, string> = {
        'Content-Type': 'application/json; charset=utf-8',
        ...matched.route.headers,
      };
      res.writeHead(matched.route.status, outHeaders);
      res.end(matched.renderedBody);
      return;
    }

    // 2. Live Webhook Catcher: /hook/:channel(/*)?
    if (pathname.startsWith('/hook/')) {
      const rest = pathname.slice(6);
      const slashIdx = rest.indexOf('/');
      const rawChannel = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
      const channel = assertSafeChannelName(rawChannel);
      const subPath = slashIdx === -1 ? '/' : rest.slice(slashIdx);
      const rawBody = await readBody(req, 512 * 1024);

      const query: Record<string, string> = {};
      urlObj.searchParams.forEach((v, k) => {
        query[k] = v;
      });
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(', ') : v;
      }

      const event = webhookStore.capture({
        channel,
        method,
        path: subPath,
        query,
        headers,
        body: rawBody,
        contentType: headers['content-type'] ?? 'text/plain',
        sizeBytes: Buffer.byteLength(rawBody, 'utf8'),
        remoteAddress: req.socket.remoteAddress ?? 'unknown',
      });

      sendJson(res, 200, { captured: true, id: event.id, channel, receivedAt: event.receivedAt }, denyIframe);
      return;
    }

    // 3. Internal Workbench API: /api/*
    if (pathname.startsWith('/api/')) {
      // Cross-site request forgery protection for mutating browser calls
      if (method !== 'GET' && method !== 'HEAD') {
        const origin = req.headers.origin;
        if (!isOriginAllowed(origin, req.headers.host)) {
          sendJson(res, 403, { error: 'Forbidden: cross-origin API mutation blocked by DevAnvil Origin Guard' }, denyIframe);
          return;
        }
      }

      await handleApiRoute(method, pathname, urlObj, req, res);
      return;
    }

    // 4. Static Web Studio UI
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method Not Allowed' }, denyIframe);
      return;
    }

    await serveStaticUi(rawUrl, pathname, req, res);
  }

  async function handleApiRoute(
    method: string,
    pathname: string,
    urlObj: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    if (method === 'GET' && pathname === '/api/health') {
      sendJson(
        res,
        200,
        {
          name: 'DevAnvil',
          version: '1.0.0',
          status: 'ok',
          uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          nodeVersion: process.version,
          runtimeDependencies: 0,
          security: {
            ssrfGuard: allowPrivateProxy ? 'permissive (private IPs enabled)' : 'strict (private/metadata IPs blocked)',
            originGuard: 'active',
            csp: 'strict-self',
            bindHost,
          },
        },
        denyIframe,
      );
      return;
    }

    // API Studio Proxy
    if (method === 'POST' && pathname === '/api/proxy') {
      const body = await readJsonBody<{
        method?: string;
        url?: string;
        headers?: Record<string, string>;
        body?: string;
        timeoutMs?: number;
        followRedirects?: boolean;
      }>(req);
      if (!body.url) {
        sendJson(res, 400, { error: 'Target URL is required' }, denyIframe);
        return;
      }
      const result = await executeProxyRequest(
        {
          method: body.method ?? 'GET',
          url: body.url,
          headers: body.headers,
          body: body.body,
          timeoutMs: body.timeoutMs,
          followRedirects: body.followRedirects,
        },
        { allowPrivate: allowPrivateProxy },
      );
      sendJson(res, 200, result, denyIframe);
      return;
    }

    if (method === 'POST' && pathname === '/api/curl/parse') {
      const body = await readJsonBody<{ command?: string }>(req);
      sendJson(res, 200, parseCurlCommand(body.command ?? ''), denyIframe);
      return;
    }

    if (method === 'POST' && pathname === '/api/curl/generate') {
      const body = await readJsonBody<{ method?: string; url?: string; headers?: Record<string, string>; body?: string }>(req);
      sendJson(
        res,
        200,
        generateCodeSnippets({
          method: body.method ?? 'GET',
          url: body.url ?? '',
          headers: body.headers ?? {},
          body: body.body ?? '',
        }),
        denyIframe,
      );
      return;
    }

    // Mock API CRUD
    if (method === 'GET' && pathname === '/api/mocks') {
      sendJson(res, 200, { routes: mockStore.list() }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/mocks') {
      const body = await readJsonBody<{
        method?: string;
        path?: string;
        status?: number;
        headers?: Record<string, string>;
        body?: string;
        delayMs?: number;
        enabled?: boolean;
      }>(req);
      const created = mockStore.create({ ...body, path: body.path ?? '' });
      sendJson(res, 201, created, denyIframe);
      return;
    }
    if (pathname.startsWith('/api/mocks/')) {
      const id = pathname.slice('/api/mocks/'.length);
      if (method === 'PATCH' || method === 'PUT') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        sendJson(res, 200, mockStore.update(id, body), denyIframe);
        return;
      }
      if (method === 'DELETE') {
        const deleted = mockStore.delete(id);
        sendJson(res, deleted ? 200 : 404, { deleted }, denyIframe);
        return;
      }
    }

    // Webhook Inspector & Live SSE Stream
    if (method === 'GET' && pathname === '/api/webhooks') {
      sendJson(res, 200, { channels: webhookStore.listChannels() }, denyIframe);
      return;
    }
    const webhookEventsMatch = /^\/api\/webhooks\/([^/]+)$/.exec(pathname);
    if (webhookEventsMatch) {
      const channel = assertSafeChannelName(decodeURIComponent(webhookEventsMatch[1]!));
      if (method === 'GET') {
        sendJson(res, 200, { channel, events: webhookStore.list(channel) }, denyIframe);
        return;
      }
      if (method === 'DELETE') {
        webhookStore.clear(channel);
        sendJson(res, 200, { cleared: true, channel }, denyIframe);
        return;
      }
    }
    const webhookStreamMatch = /^\/api\/webhooks\/([^/]+)\/stream$/.exec(pathname);
    if (method === 'GET' && webhookStreamMatch) {
      const channel = assertSafeChannelName(decodeURIComponent(webhookStreamMatch[1]!));
      applySecurityHeaders(res, denyIframe);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ channel, count: webhookStore.list(channel).length })}\n\n`);
      const unsubscribe = webhookStore.subscribe(channel, res);
      req.on('close', unsubscribe);
      return;
    }

    // JWT Studio
    if (method === 'POST' && pathname === '/api/jwt/decode') {
      const body = await readJsonBody<{ token?: string }>(req);
      sendJson(res, 200, decodeJwt(body.token ?? ''), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/jwt/sign') {
      const body = await readJsonBody<{
        payload?: Record<string, unknown>;
        secret?: string;
        alg?: JwtAlgorithm;
        expiresInSeconds?: number;
        headerExtra?: Record<string, unknown>;
      }>(req);
      const token = signJwt(body.payload ?? {}, body.secret ?? '', {
        alg: body.alg,
        expiresInSeconds: body.expiresInSeconds,
        headerExtra: body.headerExtra,
      });
      sendJson(res, 200, { token, decoded: decodeJwt(token) }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/jwt/verify') {
      const body = await readJsonBody<{
        token?: string;
        secret?: string;
        allowedAlgorithms?: JwtAlgorithm[];
        clockToleranceSec?: number;
      }>(req);
      sendJson(
        res,
        200,
        verifyJwt(body.token ?? '', body.secret ?? '', {
          allowedAlgorithms: body.allowedAlgorithms,
          clockToleranceSec: body.clockToleranceSec,
        }),
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/jwt/keypair') {
      const body = await readJsonBody<{ type?: 'rsa' | 'ec' }>(req);
      sendJson(res, 200, generateAsymmetricKeyPair(body.type === 'rsa' ? 'rsa' : 'ec'), denyIframe);
      return;
    }

    // Data Converters, JSONPath, SQL, Diff
    if (method === 'POST' && pathname === '/api/convert') {
      const body = await readJsonBody<{
        input?: string;
        from?: Exclude<DataFormat, 'typescript' | 'jsonschema'>;
        to?: DataFormat;
        indent?: number;
        sortKeys?: boolean;
        minify?: boolean;
      }>(req);
      const output = convertData(body.input ?? '', body.from ?? 'json', body.to ?? 'yaml', {
        indent: body.indent,
        sortKeys: body.sortKeys,
        minify: body.minify,
      });
      sendJson(res, 200, { output }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/jsonpath') {
      const body = await readJsonBody<{ input?: string; expression?: string }>(req);
      const parsed = safeJsonParse(body.input ?? '{}');
      const matches = queryJsonPath(parsed, body.expression ?? '$');
      sendJson(res, 200, { count: matches.length, matches }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/sql/format') {
      const body = await readJsonBody<{ sql?: string }>(req);
      sendJson(res, 200, { formatted: formatSql(body.sql ?? '') }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/diff') {
      const body = await readJsonBody<{ left?: string; right?: string; mode?: 'text' | 'json' }>(req);
      if (body.mode === 'json') {
        sendJson(res, 200, diffJsonSemantic(body.left ?? '{}', body.right ?? '{}'), denyIframe);
      } else {
        sendJson(res, 200, diffText(body.left ?? '', body.right ?? ''), denyIframe);
      }
      return;
    }

    // Regex Lab
    if (method === 'GET' && pathname === '/api/regex/presets') {
      sendJson(res, 200, { presets: REGEX_PRESETS }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/regex/test') {
      const body = await readJsonBody<{ pattern?: string; flags?: string; text?: string; replacement?: string }>(req);
      sendJson(
        res,
        200,
        testRegex(body.pattern ?? '', body.flags ?? 'g', body.text ?? '', { replacement: body.replacement }),
        denyIframe,
      );
      return;
    }

    // Crypto, Hashing, Encoding & IDs
    if (method === 'POST' && pathname === '/api/crypto/hash') {
      const body = await readJsonBody<{ input?: string; algorithm?: HashAlgorithm; hmacSecret?: string }>(req);
      const algo = body.algorithm ?? 'sha256';
      const result = body.hmacSecret ? hmacText(body.input ?? '', body.hmacSecret, algo) : hashText(body.input ?? '', algo);
      sendJson(res, 200, result, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/aes') {
      const body = await readJsonBody<{ mode?: 'encrypt' | 'decrypt'; input?: string; passphrase?: string }>(req);
      const output =
        body.mode === 'decrypt'
          ? decryptAesGcm(body.input ?? '', body.passphrase ?? '')
          : encryptAesGcm(body.input ?? '', body.passphrase ?? '');
      sendJson(res, 200, { output }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/kdf') {
      const body = await readJsonBody<{ password?: string; kdf?: 'scrypt' | 'pbkdf2'; saltHex?: string; iterations?: number }>(req);
      sendJson(res, 200, deriveKey(body.password ?? '', body), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/password') {
      const body = await readJsonBody<{
        length?: number;
        uppercase?: boolean;
        lowercase?: boolean;
        numbers?: boolean;
        symbols?: boolean;
        excludeAmbiguous?: boolean;
        count?: number;
      }>(req);
      const count = Math.min(Math.max(Math.floor(body.count ?? 1), 1), 20);
      const items = Array.from({ length: count }, () => generatePassword(body));
      sendJson(res, 200, { items }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/ids') {
      const body = await readJsonBody<{ kind?: 'uuidv4' | 'uuidv7' | 'ulid' | 'nanoid' | 'apikey'; count?: number; prefix?: string; size?: number }>(req);
      const count = Math.min(Math.max(Math.floor(body.count ?? 5), 1), 50);
      const kind = body.kind ?? 'uuidv7';
      const ids = Array.from({ length: count }, () => {
        if (kind === 'uuidv4') return generateUuidV4();
        if (kind === 'ulid') return generateUlid();
        if (kind === 'nanoid') return generateNanoId(body.size ?? 21);
        if (kind === 'apikey') return generateApiKey(body.prefix ?? 'da_live');
        return generateUuidV7();
      });
      sendJson(res, 200, { kind, ids }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/encode') {
      const body = await readJsonBody<{ mode?: 'encode' | 'decode'; codec?: EncodingCodec; input?: string }>(req);
      const codec = body.codec ?? 'base64';
      const output = body.mode === 'decode' ? decodeText(body.input ?? '', codec) : encodeText(body.input ?? '', codec);
      sendJson(res, 200, { output }, denyIframe);
      return;
    }

    // Pipeline / Recipes
    if (method === 'GET' && pathname === '/api/pipeline/ops') {
      sendJson(res, 200, { operations: PIPELINE_OPERATIONS }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/pipeline/run') {
      const body = await readJsonBody<{ input?: string; steps?: PipelineStep[] }>(req);
      sendJson(res, 200, runPipeline(body.input ?? '', body.steps ?? []), denyIframe);
      return;
    }

    // Cron & Timestamp
    if (method === 'POST' && pathname === '/api/cron') {
      const body = await readJsonBody<{ expression?: string; count?: number }>(req);
      const expr = body.expression ?? '*/15 * * * *';
      sendJson(res, 200, { ...getNextCronRuns(expr, body.count ?? 10), description: describeCron(expr) }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/timestamp') {
      const body = await readJsonBody<{ input?: string }>(req);
      sendJson(res, 200, parseTimestamp(body.input ?? 'now'), denyIframe);
      return;
    }

    // Network, Chmod, Color, HTTP Status
    if (method === 'POST' && pathname === '/api/utils/cidr') {
      const body = await readJsonBody<{ cidr?: string }>(req);
      sendJson(res, 200, calculateCidr(body.cidr ?? '192.168.1.0/24'), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/utils/chmod') {
      const body = await readJsonBody<{ mode?: string }>(req);
      sendJson(res, 200, parseChmod(body.mode ?? '755'), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/utils/color') {
      const body = await readJsonBody<{ foreground?: string; background?: string }>(req);
      if (body.background) {
        sendJson(res, 200, checkColorContrast(body.foreground ?? '#FFFFFF', body.background), denyIframe);
      } else {
        sendJson(res, 200, parseHexColor(body.foreground ?? '#F59E0B'), denyIframe);
      }
      return;
    }
    if (method === 'GET' && pathname === '/api/utils/http-statuses') {
      const q = (urlObj.searchParams.get('q') ?? '').trim().toLowerCase();
      const filtered = q
        ? HTTP_STATUS_CODES.filter(
            (s) =>
              String(s.code).includes(q) ||
              s.title.toLowerCase().includes(q) ||
              s.description.toLowerCase().includes(q),
          )
        : HTTP_STATUS_CODES;
      sendJson(res, 200, { statuses: filtered }, denyIframe);
      return;
    }

    sendJson(res, 404, { error: `Unknown API endpoint: ${method} ${pathname}` }, denyIframe);
  }

  async function serveStaticUi(rawUrl: string, pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rawPathPart = rawUrl.split('?')[0] ?? '/';
    if (rawPathPart.includes('\0') || pathname.includes('\0')) {
      sendJson(res, 400, { error: 'Invalid path' }, denyIframe);
      return;
    }
    if (/(^|[\\/])\.\.([\\/]|$)/i.test(rawPathPart) || /%2e%2e/i.test(rawPathPart) || /%5c/i.test(rawPathPart)) {
      sendJson(res, 403, { error: 'Path traversal denied' }, denyIframe);
      return;
    }
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(pathname);
    } catch {
      sendJson(res, 400, { error: 'Malformed URI encoding' }, denyIframe);
      return;
    }

    if (decodedPath.includes('..') || decodedPath.includes('\\')) {
      sendJson(res, 403, { error: 'Path traversal denied' }, denyIframe);
      return;
    }

    const relPath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const fullPath = resolve(uiRoot, relPath);
    if (fullPath !== uiRoot && !fullPath.startsWith(uiRoot + sep)) {
      sendJson(res, 403, { error: 'Path traversal denied' }, denyIframe);
      return;
    }

    if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
      sendJson(res, 404, { error: 'Not Found' }, denyIframe);
      return;
    }

    const realUiRoot = realpathSync(uiRoot);
    const realFile = realpathSync(fullPath);
    if (realFile !== realUiRoot && !realFile.startsWith(realUiRoot + sep)) {
      sendJson(res, 403, { error: 'Path traversal denied' }, denyIframe);
      return;
    }

    const mime = MIME_TYPES[extname(realFile).toLowerCase()] ?? 'application/octet-stream';
    applySecurityHeaders(res, denyIframe);
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': extname(fullPath) === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(fullPath).pipe(res);
  }

  return {
    server,
    mockStore,
    webhookStore,
    start: () =>
      new Promise((resolveStart, rejectStart) => {
        server.once('error', rejectStart);
        server.listen(bindPort, bindHost, () => {
          server.off('error', rejectStart);
          const addr = server.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : bindPort;
          const displayHost = bindHost === '0.0.0.0' ? 'localhost' : bindHost;
          resolveStart({ host: bindHost, port: actualPort, url: `http://${displayHost}:${actualPort}` });
        });
      }),
    stop: () =>
      new Promise((resolveStop, rejectStop) => {
        server.close((err) => (err ? rejectStop(err) : resolveStop()));
      }),
  };
}

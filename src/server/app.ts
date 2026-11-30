import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import * as http from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const gzipAsync = promisify(gzip);

/**
 * RFC 9110 §12.5.3 Accept-Encoding quality-value parser for gzip/x-gzip.
 * Explicitly respects q=0 rejections (e.g. `gzip;q=0` or `gzip;q=0, *;q=1`).
 */
export function acceptsGzipEncoding(header: string | undefined): boolean {
  if (!header) return false;
  let gzipQ: number | undefined;
  let wildcardQ: number | undefined;

  for (const part of header.split(',')) {
    const segments = part.trim().split(';').map((s) => s.trim()).filter(Boolean);
    if (segments.length === 0) continue;
    const coding = segments[0]!.toLowerCase();
    let q = 1;
    let validQ = true;
    for (let i = 1; i < segments.length; i++) {
      const m = /^q\s*=\s*(.+)$/i.exec(segments[i]!);
      if (!m) continue;
      const rawQ = m[1]!.trim();
      if (!/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(rawQ)) {
        validQ = false;
        break;
      }
      q = Number(rawQ);
    }
    if (!validQ) continue;
    if (coding === 'gzip' || coding === 'x-gzip') {
      gzipQ = gzipQ === undefined ? q : Math.max(gzipQ, q);
    } else if (coding === '*') {
      wildcardQ = wildcardQ === undefined ? q : Math.max(wildcardQ, q);
    }
  }

  if (gzipQ !== undefined) return gzipQ > 0;
  if (wildcardQ !== undefined) return wildcardQ > 0;
  return false;
}
import {
  assertSafeChannelName,
  isHostAllowed,
  isLoopbackBindHost,
  isOriginAllowed,
  safeJsonParse,
} from '../core/security.js';
import { applySecurityHeaders, readBody, sendJson, type RouteContext } from './http-utils.js';
import {
  handleMcpMessage,
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
  type JsonRpcRequest,
  type McpExecutionContext,
} from './mcp.js';
import { MockStore } from './mock-store.js';
import { PluginLoader } from './plugin-loader.js';
import { RecorderStore } from './recorder-store.js';
import { handleNetworkRoutes } from './routes/network-routes.js';
import { handleToolRoutes } from './routes/tools-routes.js';
import { handleWorkspaceAndPluginRoutes } from './routes/workspace-routes.js';
import { MAX_WEBHOOK_BODY_BYTES, WebhookStore } from './webhook-store.js';
import { WorkspaceStore } from './workspace-store.js';
import { DEVANVIL_VERSION } from '../core/version.js';

export { DEVANVIL_VERSION };

const INTERNAL_FS_ERROR_CODES = new Set([
  'EACCES',
  'EPERM',
  'EROFS',
  'ENOSPC',
  'EMFILE',
  'ENFILE',
  'EIO',
  'EISDIR',
  'ENOTDIR',
  'EEXIST',
]);

function classifyHttpError(err: Error & { statusCode?: number; code?: string }): { status: number; message: string; isInternal: boolean } {
  if (err.statusCode && err.statusCode >= 400 && err.statusCode < 600) {
    return { status: err.statusCode, message: err.message || 'Request failed', isInternal: err.statusCode >= 500 };
  }
  if (err.code && INTERNAL_FS_ERROR_CODES.has(err.code)) {
    return {
      status: 500,
      message: `Internal storage error (${err.code}). Check filesystem permissions or container volume mounts.`,
      isInternal: true,
    };
  }
  if (err.code === 'ENOENT' && /open|stat|scandir|rename|mkdir/i.test(err.message)) {
    return { status: 500, message: 'Internal storage error (ENOENT)', isInternal: true };
  }
  if (err instanceof TypeError || err instanceof ReferenceError) {
    return { status: 500, message: 'Internal server error', isInternal: true };
  }
  return { status: 400, message: err.message || 'Bad Request', isInternal: false };
}

export interface DevAnvilServerOptions {
  host?: string;
  port?: number;
  allowPrivateProxy?: boolean;
  allowProcessEnv?: boolean;
  allowedProcessEnvKeys?: string[];
  allowedHosts?: string[];
  authToken?: string;
  denyIframe?: boolean;
  verbose?: boolean;
  uiDir?: string;
  workspaceFile?: string;
  pluginsDir?: string;
}

function constantTimeTokenEquals(candidate: string, expected: string): boolean {
  const hashA = createHash('sha256').update(candidate, 'utf8').digest();
  const hashB = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

function extractRequestToken(req: IncomingMessage, urlObj: URL, allowQueryParam: boolean): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match && match[1]) return match[1].trim();
  }
  const headerToken = req.headers['x-devanvil-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  if (allowQueryParam) {
    const qp = urlObj.searchParams.get('token');
    if (qp && qp.trim()) return qp.trim();
  }
  return undefined;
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

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt']);

interface CachedAsset {
  mtimeMs: number;
  mime: string;
  etag: string;
  raw: Buffer;
  gzipped?: Buffer;
  isHtml: boolean;
}

interface SeaModule {
  isSea?: () => boolean;
  getRawAsset?: (key: string) => ArrayBuffer;
}

function getSeaModule(): SeaModule | null {
  try {
    const req = createRequire(import.meta.url);
    const sea = req('node:sea') as SeaModule;
    if (sea && typeof sea.isSea === 'function' && sea.isSea()) {
      return sea;
    }
  } catch {
    // Not running inside a Node SEA binary
  }
  return null;
}

function resolveUiDir(customDir?: string): string {
  if (customDir) return resolve(customDir);
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const candidateDist = resolve(here, '..', 'ui');
    if (existsSync(join(candidateDist, 'index.html'))) return candidateDist;
  } catch {
    // Fallback for bundled CJS/SEA environments
  }
  const candidateSrc = resolve(process.cwd(), 'src', 'ui');
  if (existsSync(join(candidateSrc, 'index.html'))) return candidateSrc;
  return resolve(process.cwd(), 'dist', 'ui');
}

export interface DevAnvilInstance {
  server: Server;
  mockStore: MockStore;
  webhookStore: WebhookStore;
  workspaceStore: WorkspaceStore;
  pluginLoader: PluginLoader;
  recorderStore: RecorderStore;
  start: () => Promise<{ host: string; port: number; url: string }>;
  stop: () => Promise<void>;
}

export function createDevAnvilServer(options: DevAnvilServerOptions = {}): DevAnvilInstance {
  const bindHost = options.host ?? '127.0.0.1';
  const bindPort = options.port ?? 4321;
  const allowPrivateProxy = Boolean(options.allowPrivateProxy);
  const allowProcessEnv = Boolean(options.allowProcessEnv);
  const allowedProcessEnvKeys = options.allowedProcessEnvKeys?.map((k) => k.trim()).filter(Boolean);
  const allowedHosts = options.allowedHosts?.map((h) => h.trim()).filter(Boolean) ?? [];
  const authToken = options.authToken?.trim() || undefined;
  const denyIframe = Boolean(options.denyIframe);
  const verbose = Boolean(options.verbose);
  const uiRoot = resolveUiDir(options.uiDir);
  const realUiRoot = existsSync(uiRoot) ? realpathSync(uiRoot) : uiRoot;
  const sea = getSeaModule();
  const startedAt = Date.now();
  const mcpHttpContext: McpExecutionContext = {
    transport: 'http',
    workspaceRoot: options.workspaceFile ? dirname(resolve(options.workspaceFile)) : process.cwd(),
    allowFilesystemTools: isLoopbackBindHost(bindHost) || Boolean(authToken),
  };

  const workspaceStore = new WorkspaceStore(options.workspaceFile, { deferPersist: true });
  const savedMocks = workspaceStore.getSnapshot().mockRoutes;
  const mockStore = new MockStore(savedMocks.length === 0);
  if (savedMocks.length > 0) {
    mockStore.importRoutes(savedMocks, true);
  }
  const webhookStore = new WebhookStore();
  const pluginLoader = new PluginLoader(options.pluginsDir);
  const recorderStore = new RecorderStore();
  const assetCache = new Map<string, CachedAsset>();

  const routeCtx: RouteContext = {
    version: DEVANVIL_VERSION,
    bindHost,
    startedAt,
    allowPrivateProxy,
    allowProcessEnv,
    allowedProcessEnvKeys,
    denyIframe,
    mockStore,
    webhookStore,
    workspaceStore,
    pluginLoader,
    recorderStore,
  };

  const sanitizeUrlForLog = (rawUrl: string | undefined): string => {
    const u = rawUrl ?? '/';
    const qIdx = u.indexOf('?');
    if (qIdx === -1) return u;
    try {
      const parsed = new URL(u, 'http://localhost');
      for (const key of Array.from(new Set(parsed.searchParams.keys()))) {
        if (/(?:token|api[_-]?key|key|secret|password|passwd|pwd|auth|sig|session|jwt|bearer)/i.test(key)) {
          parsed.searchParams.set(key, '[REDACTED]');
        }
      }
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return `${u.slice(0, qIdx)}?[REDACTED]`;
    }
  };

  const server = http.createServer((req, res) => {
    const reqStart = verbose ? performance.now() : 0;
    if (verbose) {
      res.once('finish', () => {
        const ms = Math.round((performance.now() - reqStart) * 10) / 10;
        console.error(`[devanvil] ${req.method ?? 'GET'} ${sanitizeUrlForLog(req.url)} -> ${res.statusCode} (${ms}ms)`);
      });
    }
    void handleRequest(req, res).catch((err: Error & { statusCode?: number; code?: string }) => {
      const classified = classifyHttpError(err);
      if (verbose || classified.isInternal) {
        console.error(
          `[devanvil:error] ${req.method ?? 'GET'} ${sanitizeUrlForLog(req.url)} (${classified.status}): ${err?.message || String(err)}`,
        );
      }
      if (!res.headersSent) {
        sendJson(res, classified.status, { error: classified.message }, denyIframe);
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });

  // Slowloris & connection exhaustion hardening
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 64;

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.url ?? '/';
    // Parse against a constant local origin and normalize leading slashes to prevent protocol-relative or malformed Host errors
    const normalizedRawUrl = rawUrl.startsWith('//') ? `/${rawUrl.replace(/^\/+/, '')}` : rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
    let urlObj: URL;
    try {
      urlObj = new URL(normalizedRawUrl, 'http://localhost');
    } catch {
      sendJson(res, 400, { error: 'Malformed request URL' }, denyIframe);
      return;
    }
    const pathname = urlObj.pathname;

    // 1. Live Mock API Server: /mock/*
    if (pathname === '/mock' || pathname.startsWith('/mock/')) {
      if (!isHostAllowed(req.headers.host, bindHost, allowedHosts)) {
        sendJson(
          res,
          403,
          { error: 'Forbidden: disallowed Host header on /mock/* (DNS rebinding guard; use --allow-host for custom domains)' },
          denyIframe,
        );
        return;
      }
      const relativePath = pathname.slice(5) || '/';
      const query: Record<string, string> = {};
      urlObj.searchParams.forEach((v, k) => {
        query[k] = Object.prototype.hasOwnProperty.call(query, k) ? `${query[k]},${v}` : v;
      });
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
            hint: 'Create a route in Mock & Webhooks or import an OpenAPI spec.',
          },
          denyIframe,
        );
        return;
      }
      if (matched.route.delayMs > 0) {
        await new Promise((r) => setTimeout(r, matched.route.delayMs));
      }
      // Set custom mock headers first, then re-apply security headers so mock routes can never weaken CSP/XFO/nosniff
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      for (const [hk, hv] of Object.entries(matched.route.headers)) {
        res.setHeader(hk, hv);
      }
      applySecurityHeaders(res, denyIframe);
      res.writeHead(matched.route.status);
      res.end(matched.renderedBody);
      return;
    }

    // 2. Live Webhook Catcher: /hook/:channel(/*)?
    if (pathname.startsWith('/hook/')) {
      if (!isHostAllowed(req.headers.host, bindHost, allowedHosts)) {
        sendJson(
          res,
          403,
          { error: 'Forbidden: disallowed Host header on /hook/* (DNS rebinding guard; pass --allow-host for tunnel domains)' },
          denyIframe,
        );
        return;
      }
      if (!isOriginAllowed(req.headers.origin, req.headers.host)) {
        sendJson(res, 403, { error: 'Forbidden: cross-origin browser request blocked on /hook/*' }, denyIframe);
        return;
      }
      const rest = pathname.slice(6);
      const slashIdx = rest.indexOf('/');
      const rawChannel = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
      const channel = assertSafeChannelName(rawChannel);
      const subPath = slashIdx === -1 ? '/' : rest.slice(slashIdx);
      const rawBody = await readBody(req, MAX_WEBHOOK_BODY_BYTES);

      const query: Record<string, string> = {};
      urlObj.searchParams.forEach((v, k) => {
        query[k] = Object.prototype.hasOwnProperty.call(query, k) ? `${query[k]},${v}` : v;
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

    // 3. MCP Streamable HTTP Transport: GET/POST /mcp (JSON-RPC 2.0)
    if (pathname === '/mcp') {
      if (!isHostAllowed(req.headers.host, bindHost, allowedHosts)) {
        sendJson(res, 403, { error: 'Forbidden: disallowed Host header (DNS rebinding guard)' }, denyIframe);
        return;
      }
      if (!isOriginAllowed(req.headers.origin, req.headers.host)) {
        sendJson(res, 403, { error: 'Forbidden: cross-origin MCP request blocked by DevAnvil Origin Guard' }, denyIframe);
        return;
      }
      if (method === 'GET') {
        sendJson(
          res,
          200,
          {
            name: 'devanvil',
            version: DEVANVIL_VERSION,
            protocolVersion: MCP_PROTOCOL_VERSION,
            transport: 'streamable-http',
            endpoint: '/mcp',
            toolsCount: MCP_TOOLS.length,
          },
          denyIframe,
        );
        return;
      }
      if (method === 'POST') {
        if (authToken) {
          const provided = extractRequestToken(req, urlObj, false);
          if (!provided || !constantTimeTokenEquals(provided, authToken)) {
            res.setHeader('WWW-Authenticate', 'Bearer realm="DevAnvil"');
            sendJson(res, 401, { error: 'Unauthorized: valid Bearer or X-DevAnvil-Token required' }, denyIframe);
            return;
          }
        }
        const raw = await readBody(req);
        if (!raw.trim()) {
          sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Empty JSON-RPC body' } }, denyIframe);
          return;
        }
        let parsed: unknown;
        try {
          parsed = safeJsonParse<unknown>(raw);
        } catch {
          sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' } }, denyIframe);
          return;
        }
        res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL_VERSION);
        if (Array.isArray(parsed)) {
          if (parsed.length === 0 || parsed.length > 20) {
            sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batch must contain 1..20 requests' } }, denyIframe);
            return;
          }
          const responses = parsed
            .map((item) =>
              item && typeof item === 'object' && !Array.isArray(item)
                ? handleMcpMessage(item as JsonRpcRequest, mcpHttpContext)
                : { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } },
            )
            .filter((r) => r !== null);
          if (responses.length === 0) {
            applySecurityHeaders(res, denyIframe);
            res.writeHead(202);
            res.end();
            return;
          }
          sendJson(res, 200, responses, denyIframe);
          return;
        }
        if (!parsed || typeof parsed !== 'object') {
          sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, denyIframe);
          return;
        }
        const response = handleMcpMessage(parsed as JsonRpcRequest, mcpHttpContext);
        if (!response) {
          applySecurityHeaders(res, denyIframe);
          res.writeHead(202);
          res.end();
          return;
        }
        sendJson(res, 200, response, denyIframe);
        return;
      }
      sendJson(res, 405, { error: 'Method Not Allowed (use GET or POST /mcp)' }, denyIframe);
      return;
    }

    // 4. Internal Workbench API: /api/*
    if (pathname.startsWith('/api/')) {
      if (!isHostAllowed(req.headers.host, bindHost, allowedHosts)) {
        sendJson(res, 403, { error: 'Forbidden: disallowed Host header (DNS rebinding guard)' }, denyIframe);
        return;
      }
      if (!isOriginAllowed(req.headers.origin, req.headers.host)) {
        sendJson(res, 403, { error: 'Forbidden: cross-origin API request blocked by DevAnvil Origin Guard' }, denyIframe);
        return;
      }
      if (authToken && !(method === 'GET' && pathname === '/api/health')) {
        const allowSseQuery = method === 'GET' && /^\/api\/webhooks\/[^/]+\/stream$/.test(pathname);
        const provided = extractRequestToken(req, urlObj, allowSseQuery);
        if (!provided || !constantTimeTokenEquals(provided, authToken)) {
          res.setHeader('WWW-Authenticate', 'Bearer realm="DevAnvil"');
          sendJson(res, 401, { error: 'Unauthorized: valid Bearer or X-DevAnvil-Token required' }, denyIframe);
          return;
        }
      }
      await handleApiRoute(method, pathname, urlObj, req, res);
      return;
    }

    // 4. Static Web Studio UI (Disk or embedded Node SEA assets + ETag + Gzip)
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
      const mem = process.memoryUsage();
      sendJson(
        res,
        200,
        {
          name: 'DevAnvil',
          version: DEVANVIL_VERSION,
          status: 'ok',
          uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          nodeVersion: process.version,
          runtimeDependencies: 0,
          metrics: {
            memoryRssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
            heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
            mockRoutesCount: mockStore.list().length,
            totalMockHits: mockStore.totalHits(),
            webhookChannelsCount: webhookStore.listChannels().length,
            webhookBytesStored: webhookStore.totalBytesStored(),
            activeSseClients: webhookStore.totalListeners(),
            workspacePersistent: workspaceStore.isPersistent(),
            collectionsCount: workspaceStore.getSnapshot().collections.length,
            recordedTrafficCount: recorderStore.list().length,
          },
          security: {
            ssrfGuard: allowPrivateProxy ? 'permissive (private IPs enabled)' : 'strict (private/metadata IPs blocked)',
            hostGuard: isLoopbackBindHost(bindHost)
              ? 'strict-loopback'
              : allowedHosts.length > 0
                ? 'allowlist'
                : 'wildcard-bind',
            originGuard: 'active (GET & mutations)',
            processEnvInterpolation: allowProcessEnv
              ? allowedProcessEnvKeys && allowedProcessEnvKeys.length > 0
                ? 'allowlist'
                : 'enabled'
              : 'disabled (HTTP-isolated)',
            authTokenRequired: Boolean(authToken),
            csp: 'strict-self',
            pluginSandbox: 'worker_threads+vm (no codegen, 48MB cap)',
            slowlorisTimeouts: 'active',
            bindHost,
          },
        },
        denyIframe,
      );
      return;
    }

    if (await handleNetworkRoutes(method, pathname, req, res, routeCtx)) return;
    if (await handleWorkspaceAndPluginRoutes(method, pathname, req, res, routeCtx)) return;
    if (await handleToolRoutes(method, pathname, urlObj, req, res, routeCtx)) return;

    sendJson(res, 404, { error: `Unknown API endpoint: ${method} ${pathname}` }, denyIframe);
  }

  async function buildAssetEntry(key: string, raw: Buffer, mtimeMs: number): Promise<CachedAsset> {
    const ext = extname(key).toLowerCase();
    const etag = `"${createHash('sha256').update(raw).digest('base64url').slice(0, 20)}"`;
    const gzipped = COMPRESSIBLE_EXTS.has(ext) && raw.length > 512 ? await gzipAsync(raw) : undefined;
    return {
      mtimeMs,
      mime: MIME_TYPES[ext] ?? 'application/octet-stream',
      etag,
      raw,
      isHtml: ext === '.html',
      ...(gzipped ? { gzipped } : {}),
    };
  }

  async function loadAsset(relPath: string): Promise<CachedAsset | null> {
    // Prefer embedded Node SEA assets when running as a standalone binary
    if (sea && typeof sea.getRawAsset === 'function') {
      const seaKey = `ui/${relPath}`;
      const cached = assetCache.get(seaKey);
      if (cached) return cached;
      try {
        const ab = sea.getRawAsset(seaKey);
        const entry = await buildAssetEntry(relPath, Buffer.from(ab), 0);
        assetCache.set(seaKey, entry);
        return entry;
      } catch {
        return null;
      }
    }

    const fullPath = resolve(uiRoot, relPath);
    if (fullPath !== uiRoot && !fullPath.startsWith(uiRoot + sep)) return null;
    let realFile: string;
    let st: Awaited<ReturnType<typeof stat>>;
    try {
      realFile = await realpath(fullPath);
      if (realFile !== realUiRoot && !realFile.startsWith(realUiRoot + sep)) return null;
      st = await stat(realFile);
      if (!st.isFile()) return null;
    } catch {
      return null;
    }

    const existing = assetCache.get(realFile);
    if (existing && existing.mtimeMs === st.mtimeMs) return existing;
    const raw = await readFile(realFile);
    const entry = await buildAssetEntry(realFile, raw, st.mtimeMs);
    assetCache.set(realFile, entry);
    return entry;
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
    const asset = await loadAsset(relPath);
    if (!asset) {
      sendJson(res, 404, { error: 'Not Found' }, denyIframe);
      return;
    }

    applySecurityHeaders(res, denyIframe);

    if (req.headers['if-none-match'] === asset.etag) {
      res.writeHead(304, { ETag: asset.etag, Vary: 'Accept-Encoding' });
      res.end();
      return;
    }

    const acceptsGzip = acceptsGzipEncoding(
      Array.isArray(req.headers['accept-encoding'])
        ? req.headers['accept-encoding'].join(', ')
        : req.headers['accept-encoding'],
    );
    const useGzip = Boolean(acceptsGzip && asset.gzipped);
    const body = useGzip ? asset.gzipped! : asset.raw;

    res.writeHead(200, {
      'Content-Type': asset.mime,
      'Content-Length': body.length,
      ETag: asset.etag,
      Vary: 'Accept-Encoding',
      'Cache-Control': asset.isHtml ? 'no-cache' : 'public, max-age=300',
      ...(useGzip ? { 'Content-Encoding': 'gzip' } : {}),
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(body);
  }

  return {
    server,
    mockStore,
    webhookStore,
    workspaceStore,
    pluginLoader,
    recorderStore,
    start: () =>
      new Promise((resolveStart, rejectStart) => {
        server.once('error', rejectStart);
        server.listen(bindPort, bindHost, () => {
          server.off('error', rejectStart);
          const addr = server.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : bindPort;
          const displayHost =
            bindHost === '0.0.0.0' || bindHost === '::'
              ? 'localhost'
              : bindHost.includes(':') && !bindHost.startsWith('[')
                ? `[${bindHost}]`
                : bindHost;
          resolveStart({ host: bindHost, port: actualPort, url: `http://${displayHost}:${actualPort}` });
        });
      }),
    stop: async () => {
      await workspaceStore.flushAsync().catch(() => {});
      await new Promise<void>((resolveStop, rejectStop) => {
        // Close all active SSE webhook streams first so server.close() never hangs on SIGINT/SIGTERM
        webhookStore.closeAllStreams();
        if (!server.listening) {
          resolveStop();
          return;
        }
        let settled = false;
        const done = (err?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(forceCloseTimer);
          if (err) rejectStop(err);
          else resolveStop();
        };
        const forceCloseTimer = setTimeout(() => {
          if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          done();
        }, 1000);
        forceCloseTimer.unref();

        server.close((err) => done(err ?? undefined));
        if (typeof server.closeIdleConnections === 'function') {
          server.closeIdleConnections();
        }
      });
    },
  };
}

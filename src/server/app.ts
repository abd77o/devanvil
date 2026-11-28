import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import * as http from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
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
import {
  importHarArchive,
  importHttpFile,
  importPostmanCollection,
  interpolateRequestWithEnv,
  type SavedApiRequest,
} from '../core/importers.js';
import { decodeJwt, signJwt, verifyJwt, type JwtAlgorithm } from '../core/jwt.js';
import { analyzeLlmText, compactContextText } from '../core/llm-tokens.js';
import {
  calculateCidr,
  checkColorContrast,
  HTTP_STATUS_CODES,
  parseChmod,
  parseHexColor,
} from '../core/network.js';
import { openApiToMockRoutes, parseOpenApiSpec } from '../core/openapi.js';
import { PIPELINE_OPERATIONS, runPipeline, type PipelineStep } from '../core/pipeline.js';
import { analyzeLogs } from '../core/log-analyzer.js';
import { REGEX_PRESETS, testRegex } from '../core/regex.js';
import { formatRunReportAsJunitXml, runCollection } from '../core/runner.js';
import { analyzeEnvFile, scanSecrets } from '../core/secrets.js';
import {
  assertSafeChannelName,
  DEFAULT_MAX_BODY_BYTES,
  isOriginAllowed,
  safeJsonParse,
} from '../core/security.js';
import { analyzeSqlExplain } from '../core/sql-explain.js';
import { inspectPemCertificates, inspectRemoteTls } from '../core/tls.js';
import { executeProxyRequest, executeSseStreamRequest } from './http-proxy.js';
import { executeLoadTest } from './load-tester.js';
import { MockStore, type MockRouteInput } from './mock-store.js';
import { PluginLoader } from './plugin-loader.js';
import { WebhookStore } from './webhook-store.js';
import { WorkspaceStore } from './workspace-store.js';
import { executeWebSocketProbe, GRAPHQL_INTROSPECTION_QUERY } from './ws-probe.js';

export const DEVANVIL_VERSION = '2.0.0';

export interface DevAnvilServerOptions {
  host?: string;
  port?: number;
  allowPrivateProxy?: boolean;
  denyIframe?: boolean;
  uiDir?: string;
  workspaceFile?: string;
  pluginsDir?: string;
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

const CSP_BASE = [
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

const CSP_STRICT_FRAME = `${CSP_BASE}; frame-ancestors 'none'`;

interface CachedAsset {
  mtimeMs: number;
  mime: string;
  etag: string;
  raw: Buffer;
  gzipped?: Buffer;
  isHtml: boolean;
}

function asString(val: unknown, fallback = ''): string {
  if (val === undefined || val === null) return fallback;
  if (typeof val !== 'string') {
    throw Object.assign(new Error('Expected string input parameter'), { statusCode: 400 });
  }
  return val;
}

function asOptionalString(val: unknown): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val !== 'string') {
    throw Object.assign(new Error('Expected string input parameter'), { statusCode: 400 });
  }
  return val;
}

function asOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) {
    throw Object.assign(new Error('Expected finite numeric parameter'), { statusCode: 400 });
  }
  return n;
}

function asStringMap(val: unknown): Record<string, string> | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'object' || Array.isArray(val)) {
    throw Object.assign(new Error('Expected key-value map object'), { statusCode: 400 });
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out[k] = String(v ?? '');
  }
  return out;
}

function applySecurityHeaders(res: ServerResponse, denyIframe: boolean): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', denyIframe ? CSP_STRICT_FRAME : CSP_BASE);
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
  const parsed = safeJsonParse<unknown>(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('JSON request body must be an object'), { statusCode: 400 });
  }
  return parsed as T;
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
  workspaceStore: WorkspaceStore;
  pluginLoader: PluginLoader;
  start: () => Promise<{ host: string; port: number; url: string }>;
  stop: () => Promise<void>;
}

export function createDevAnvilServer(options: DevAnvilServerOptions = {}): DevAnvilInstance {
  const bindHost = options.host ?? '127.0.0.1';
  const bindPort = options.port ?? 4321;
  const allowPrivateProxy = Boolean(options.allowPrivateProxy);
  const denyIframe = Boolean(options.denyIframe);
  const uiRoot = resolveUiDir(options.uiDir);
  const realUiRoot = existsSync(uiRoot) ? realpathSync(uiRoot) : uiRoot;
  const startedAt = Date.now();

  const workspaceStore = new WorkspaceStore(options.workspaceFile);
  const savedMocks = workspaceStore.getSnapshot().mockRoutes;
  const mockStore = new MockStore(savedMocks.length === 0);
  if (savedMocks.length > 0) {
    mockStore.importRoutes(savedMocks, true);
  }
  const webhookStore = new WebhookStore();
  const pluginLoader = new PluginLoader(options.pluginsDir);
  const assetCache = new Map<string, CachedAsset>();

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

  // Slowloris & connection exhaustion hardening
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 64;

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

    // 4. Static Web Studio UI (cached + ETag + Gzip)
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method Not Allowed' }, denyIframe);
      return;
    }
    serveStaticUi(rawUrl, pathname, req, res);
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
            activeSseClients: webhookStore.totalListeners(),
            workspacePersistent: workspaceStore.isPersistent(),
            collectionsCount: workspaceStore.getSnapshot().collections.length,
          },
          security: {
            ssrfGuard: allowPrivateProxy ? 'permissive (private IPs enabled)' : 'strict (private/metadata IPs blocked)',
            originGuard: 'active',
            csp: 'strict-self',
            slowlorisTimeouts: 'active',
            bindHost,
          },
        },
        denyIframe,
      );
      return;
    }

    // API Studio Proxy (with optional Environment Interpolation + Record-to-Mock!)
    if (method === 'POST' && pathname === '/api/proxy') {
      const body = await readJsonBody(req);
      let reqMethod = asString(body.method, 'GET');
      let targetUrl = asString(body.url);
      let reqHeaders = asStringMap(body.headers) ?? {};
      let reqBody = asString(body.body, '');

      if (body.useEnvironment !== false) {
        const activeEnv = workspaceStore.getActiveEnvironment();
        if (activeEnv) {
          const resolved = interpolateRequestWithEnv(
            { method: reqMethod, url: targetUrl, headers: reqHeaders, body: reqBody },
            activeEnv.variables,
            { processEnv: process.env },
          );
          reqMethod = resolved.method;
          targetUrl = resolved.url;
          reqHeaders = resolved.headers;
          reqBody = resolved.body;
        }
      }

      if (!targetUrl) {
        sendJson(res, 400, { error: 'Target URL is required' }, denyIframe);
        return;
      }

      const result = await executeProxyRequest(
        {
          method: reqMethod,
          url: targetUrl,
          headers: reqHeaders,
          body: reqBody,
          timeoutMs: asOptionalNumber(body.timeoutMs),
          followRedirects: body.followRedirects !== false,
        },
        { allowPrivate: allowPrivateProxy },
      );

      // Instant Record & Replay Mock Proxy mode!
      let recordedMockPath: string | undefined;
      if (body.recordAsMock === true) {
        const parsedFinal = new URL(result.finalUrl);
        const mockPath = parsedFinal.pathname || '/';
        mockStore.create({
          method: reqMethod,
          path: mockPath,
          status: result.status,
          headers: { 'Content-Type': result.contentType || 'application/json; charset=utf-8' },
          body: result.body,
        });
        workspaceStore.syncMocksAndPersist(mockStore.list());
        recordedMockPath = `/mock${mockPath}`;
      }

      sendJson(res, 200, { ...result, ...(recordedMockPath ? { recordedMockPath } : {}) }, denyIframe);
      return;
    }

    // Live SSE Stream Tester Proxy (with TTFT & SSRF guard)
    if (method === 'POST' && pathname === '/api/proxy/sse') {
      const body = await readJsonBody(req);
      let targetUrl = asString(body.url);
      let reqHeaders = asStringMap(body.headers) ?? {};
      let reqBody = asString(body.body, '');
      const reqMethod = asString(body.method, 'GET');

      if (body.useEnvironment !== false) {
        const activeEnv = workspaceStore.getActiveEnvironment();
        if (activeEnv) {
          const resolved = interpolateRequestWithEnv(
            { method: reqMethod, url: targetUrl, headers: reqHeaders, body: reqBody },
            activeEnv.variables,
            { processEnv: process.env },
          );
          targetUrl = resolved.url;
          reqHeaders = resolved.headers;
          reqBody = resolved.body;
        }
      }
      if (!targetUrl) {
        sendJson(res, 400, { error: 'Target SSE URL is required' }, denyIframe);
        return;
      }
      const result = await executeSseStreamRequest(
        {
          method: reqMethod,
          url: targetUrl,
          headers: reqHeaders,
          body: reqBody,
          maxEvents: asOptionalNumber(body.maxEvents),
          maxDurationMs: asOptionalNumber(body.maxDurationMs),
        },
        { allowPrivate: allowPrivateProxy },
      );
      sendJson(res, 200, result, denyIframe);
      return;
    }

    // Live RFC 6455 WebSocket Probe (SSRF & DNS-pinning guarded)
    if (method === 'POST' && pathname === '/api/proxy/ws') {
      const body = await readJsonBody(req);
      let targetUrl = asString(body.url);
      let reqHeaders = asStringMap(body.headers) ?? {};
      const activeEnv = body.useEnvironment !== false ? workspaceStore.getActiveEnvironment() : undefined;
      if (activeEnv) {
        const resolved = interpolateRequestWithEnv(
          { method: 'GET', url: targetUrl, headers: reqHeaders, body: '' },
          activeEnv.variables,
          { processEnv: process.env },
        );
        targetUrl = resolved.url;
        reqHeaders = resolved.headers;
      }
      const rawMessages = Array.isArray(body.messages)
        ? (body.messages as unknown[]).map((m) => String(m ?? ''))
        : asOptionalString(body.message)
          ? [asString(body.message)]
          : [];
      const result = await executeWebSocketProbe(
        {
          url: targetUrl,
          headers: reqHeaders,
          messages: rawMessages,
          maxMessages: asOptionalNumber(body.maxMessages),
          maxDurationMs: asOptionalNumber(body.maxDurationMs),
        },
        { allowPrivate: allowPrivateProxy },
      );
      sendJson(res, 200, result, denyIframe);
      return;
    }

    // GraphQL Studio Runner & Schema Introspection (SSRF guarded + env interpolation)
    if (method === 'POST' && pathname === '/api/graphql') {
      const body = await readJsonBody(req);
      let targetUrl = asString(body.url);
      let reqHeaders = asStringMap(body.headers) ?? {};
      const query = body.introspect === true ? GRAPHQL_INTROSPECTION_QUERY : asString(body.query);
      if (!query.trim()) {
        sendJson(res, 400, { error: 'GraphQL query is required' }, denyIframe);
        return;
      }
      let variables: unknown = undefined;
      if (typeof body.variables === 'string' && body.variables.trim()) {
        variables = safeJsonParse(body.variables);
      } else if (body.variables && typeof body.variables === 'object') {
        variables = body.variables;
      }
      const activeEnv = body.useEnvironment !== false ? workspaceStore.getActiveEnvironment() : undefined;
      if (activeEnv) {
        const resolved = interpolateRequestWithEnv(
          { method: 'POST', url: targetUrl, headers: reqHeaders, body: '' },
          activeEnv.variables,
          { processEnv: process.env },
        );
        targetUrl = resolved.url;
        reqHeaders = resolved.headers;
      }
      const payload = JSON.stringify({
        query,
        ...(variables !== undefined ? { variables } : {}),
        ...(asOptionalString(body.operationName) ? { operationName: asString(body.operationName) } : {}),
      });
      const result = await executeProxyRequest(
        {
          method: 'POST',
          url: targetUrl,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...reqHeaders },
          body: payload,
          timeoutMs: asOptionalNumber(body.timeoutMs),
        },
        { allowPrivate: allowPrivateProxy },
      );
      sendJson(res, 200, result, denyIframe);
      return;
    }

    // TLS / X.509 Certificate Inspector (Offline PEM + Live SSRF-guarded TLS Handshake)
    if (method === 'POST' && pathname === '/api/tls/inspect-pem') {
      const body = await readJsonBody(req);
      const certificates = inspectPemCertificates(asString(body.pem));
      sendJson(res, 200, { count: certificates.length, certificates }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/tls/inspect-remote') {
      const body = await readJsonBody(req);
      const report = await inspectRemoteTls(asString(body.target), {
        port: asOptionalNumber(body.port),
        allowPrivate: allowPrivateProxy,
        timeoutMs: asOptionalNumber(body.timeoutMs),
      });
      sendJson(res, 200, report, denyIframe);
      return;
    }

    // HTTP Load & Latency Benchmarker (k6/autocannon alternative, SSRF-guarded)
    if (method === 'POST' && pathname === '/api/load-test') {
      const body = await readJsonBody(req);
      let reqMethod = asString(body.method, 'GET');
      let targetUrl = asString(body.url);
      let reqHeaders = asStringMap(body.headers) ?? {};
      let reqBody = asString(body.body, '');
      if (body.useEnvironment !== false) {
        const activeEnv = workspaceStore.getActiveEnvironment();
        if (activeEnv) {
          const resolved = interpolateRequestWithEnv(
            { method: reqMethod, url: targetUrl, headers: reqHeaders, body: reqBody },
            activeEnv.variables,
            { processEnv: process.env },
          );
          reqMethod = resolved.method;
          targetUrl = resolved.url;
          reqHeaders = resolved.headers;
          reqBody = resolved.body;
        }
      }
      const report = await executeLoadTest(
        {
          method: reqMethod,
          url: targetUrl,
          headers: reqHeaders,
          body: reqBody,
          totalRequests: asOptionalNumber(body.totalRequests),
          concurrency: asOptionalNumber(body.concurrency),
          timeoutMs: asOptionalNumber(body.timeoutMs),
        },
        { allowPrivate: allowPrivateProxy },
      );
      sendJson(res, 200, report, denyIframe);
      return;
    }

    // SQL EXPLAIN ANALYZE Visualizer (PostgreSQL JSON + SQLite Query Plan)
    if (method === 'POST' && pathname === '/api/sql/explain') {
      const body = await readJsonBody(req);
      sendJson(res, 200, analyzeSqlExplain(asString(body.input)), denyIframe);
      return;
    }

    // Structured Log & Error Fingerprint Analyzer
    if (method === 'POST' && pathname === '/api/logs/analyze') {
      const body = await readJsonBody(req);
      sendJson(res, 200, analyzeLogs(asString(body.input)), denyIframe);
      return;
    }

    // Zero-Trust Sandboxed Local Plugins (~/.devanvil/plugins)
    if (method === 'GET' && pathname === '/api/plugins') {
      sendJson(
        res,
        200,
        {
          pluginsDir: pluginLoader.getPluginsDir(),
          plugins: pluginLoader.listPlugins(),
        },
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/plugins/scaffold') {
      const body = await readJsonBody(req);
      const created = pluginLoader.scaffoldPlugin(asString(body.id));
      sendJson(res, 201, { created, plugins: pluginLoader.listPlugins() }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname.startsWith('/api/plugins/') && pathname.endsWith('/run')) {
      const pluginId = pathname.slice('/api/plugins/'.length, -'/run'.length);
      const body = await readJsonBody(req);
      const opts =
        body.options && typeof body.options === 'object' && !Array.isArray(body.options)
          ? (body.options as Record<string, unknown>)
          : {};
      sendJson(res, 200, pluginLoader.runPlugin(pluginId, asString(body.input), opts), denyIframe);
      return;
    }

    // Git-Native Workspace, Environments, Collections & Importers (Postman / HAR / .http)
    if (method === 'GET' && pathname === '/api/workspace') {
      sendJson(
        res,
        200,
        {
          persistent: workspaceStore.isPersistent(),
          filePath: workspaceStore.getFilePath() ?? null,
          localOverridesPath: workspaceStore.getLocalOverridesPath() ?? null,
          secretWarnings: workspaceStore.auditWorkspaceSecrets(),
          workspace: workspaceStore.getSnapshot(mockStore.list()),
        },
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/workspace/export-encrypted') {
      const body = await readJsonBody(req);
      const bundle = workspaceStore.exportEncryptedBundle(asString(body.passphrase), mockStore.list());
      sendJson(res, 200, { bundle }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/workspace/import-encrypted') {
      const body = await readJsonBody(req);
      const raw = typeof body.bundle === 'string' ? body.bundle : JSON.stringify(body.bundle ?? {});
      const loaded = workspaceStore.importEncryptedBundle(raw, asString(body.passphrase));
      if (loaded.mockRoutes.length > 0) {
        mockStore.importRoutes(loaded.mockRoutes, Boolean(body.replaceMocks));
      }
      sendJson(
        res,
        200,
        {
          workspace: workspaceStore.getSnapshot(mockStore.list()),
          secretWarnings: workspaceStore.auditWorkspaceSecrets(),
        },
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/workspace/run') {
      const body = await readJsonBody(req);
      const snap = workspaceStore.getSnapshot(mockStore.list());
      const colId = asOptionalString(body.collectionId);
      const col = colId
        ? snap.collections.find((c) => c.id === colId || c.name === colId)
        : snap.collections[0];
      if (!col) {
        sendJson(res, 404, { error: 'Collection not found in workspace' }, denyIframe);
        return;
      }
      const envId = asOptionalString(body.environmentId);
      const activeEnv = envId
        ? snap.environments.find((e) => e.id === envId || e.name === envId)
        : workspaceStore.getActiveEnvironment();
      const report = await runCollection(col, {
        environmentName: activeEnv?.name,
        variables: activeEnv?.variables ?? {},
        processEnv: process.env,
        allowPrivate: allowPrivateProxy,
        timeoutMs: asOptionalNumber(body.timeoutMs),
        stopOnFailure: Boolean(body.stopOnFailure),
      });
      sendJson(
        res,
        200,
        {
          report,
          ...(body.includeJunit === true ? { junitXml: formatRunReportAsJunitXml(report) } : {}),
        },
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/workspace/import') {
      const body = await readJsonBody(req);
      const raw = typeof body.json === 'string' ? body.json : JSON.stringify(body.workspace ?? body);
      const loaded = workspaceStore.importWorkspaceJson(raw);
      if (loaded.mockRoutes.length > 0) {
        mockStore.importRoutes(loaded.mockRoutes, Boolean(body.replaceMocks));
      }
      sendJson(
        res,
        200,
        {
          workspace: workspaceStore.getSnapshot(mockStore.list()),
          secretWarnings: workspaceStore.auditWorkspaceSecrets(),
        },
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/workspace/environments') {
      const body = await readJsonBody(req);
      const env = workspaceStore.upsertEnvironment({
        id: asOptionalString(body.id),
        name: asString(body.name),
        variables: asStringMap(body.variables) ?? {},
      });
      sendJson(
        res,
        201,
        {
          environment: env,
          workspace: workspaceStore.getSnapshot(mockStore.list()),
          secretWarnings: workspaceStore.auditWorkspaceSecrets(),
        },
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/workspace/environments/active') {
      const body = await readJsonBody(req);
      const env = workspaceStore.setActiveEnvironment(asString(body.id));
      sendJson(res, 200, { activeEnvironment: env }, denyIframe);
      return;
    }
    if (method === 'DELETE' && pathname.startsWith('/api/workspace/environments/')) {
      const id = pathname.slice('/api/workspace/environments/'.length);
      const deleted = workspaceStore.deleteEnvironment(id);
      sendJson(res, deleted ? 200 : 404, { deleted }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/workspace/collections') {
      const body = await readJsonBody(req);
      if (body.request && typeof body.request === 'object') {
        const r = body.request as Record<string, unknown>;
        const saved = workspaceStore.saveRequestToCollection(asOptionalString(body.collectionId), {
          name: asString(r.name, `${asString(r.method, 'GET')} ${asString(r.url)}`),
          method: asString(r.method, 'GET'),
          url: asString(r.url),
          headers: asStringMap(r.headers) ?? {},
          body: asOptionalString(r.body),
        });
        sendJson(res, 201, { request: saved, workspace: workspaceStore.getSnapshot(mockStore.list()) }, denyIframe);
        return;
      }
      const col = workspaceStore.addCollection(
        asString(body.name, 'New Collection'),
        Array.isArray(body.requests) ? (body.requests as SavedApiRequest[]) : [],
      );
      sendJson(res, 201, { collection: col, workspace: workspaceStore.getSnapshot(mockStore.list()) }, denyIframe);
      return;
    }
    if (method === 'DELETE' && pathname.startsWith('/api/workspace/collections/')) {
      const id = pathname.slice('/api/workspace/collections/'.length);
      const deleted = workspaceStore.deleteCollection(id);
      sendJson(res, deleted ? 200 : 404, { deleted }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/import/collection') {
      const body = await readJsonBody(req);
      const raw = asString(body.input);
      const fmt = asString(body.format, 'auto').toLowerCase();
      let imported;
      if (fmt === 'postman') imported = importPostmanCollection(raw);
      else if (fmt === 'har') imported = importHarArchive(raw);
      else if (fmt === 'http') imported = importHttpFile(raw);
      else {
        const trimmed = raw.trim();
        if (trimmed.startsWith('{')) {
          const probe = safeJsonParse<Record<string, unknown>>(trimmed);
          imported = probe && 'log' in probe ? importHarArchive(trimmed) : importPostmanCollection(trimmed);
        } else {
          imported = importHttpFile(trimmed);
        }
      }
      const collection = workspaceStore.addCollection(imported.collectionName, imported.requests);
      let mountedMocksCount = 0;
      if (body.mountMocks === true && imported.mockRoutes.length > 0) {
        const mounted = mockStore.importRoutes(imported.mockRoutes, false);
        mountedMocksCount = mounted.length;
        workspaceStore.syncMocksAndPersist(mockStore.list());
      }
      sendJson(
        res,
        201,
        {
          format: imported.format,
          collection,
          importedRequestsCount: imported.requests.length,
          availableMocksCount: imported.mockRoutes.length,
          mountedMocksCount,
          warnings: imported.warnings,
        },
        denyIframe,
      );
      return;
    }

    if (method === 'POST' && pathname === '/api/curl/parse') {
      const body = await readJsonBody(req);
      sendJson(res, 200, parseCurlCommand(asString(body.command)), denyIframe);
      return;
    }

    if (method === 'POST' && pathname === '/api/curl/generate') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        generateCodeSnippets({
          method: asString(body.method, 'GET'),
          url: asString(body.url, ''),
          headers: asStringMap(body.headers) ?? {},
          body: asString(body.body, ''),
        }),
        denyIframe,
      );
      return;
    }

    // Mock API CRUD + Bulk Import
    if (method === 'GET' && pathname === '/api/mocks') {
      sendJson(res, 200, { routes: mockStore.list() }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/mocks/import') {
      const body = await readJsonBody(req);
      if (!Array.isArray(body.routes)) {
        sendJson(res, 400, { error: 'Expected "routes" array in import payload' }, denyIframe);
        return;
      }
      const imported = mockStore.importRoutes(body.routes as MockRouteInput[], Boolean(body.replace));
      workspaceStore.syncMocksAndPersist(mockStore.list());
      sendJson(res, 201, { importedCount: imported.length, routes: mockStore.list() }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/mocks') {
      const body = await readJsonBody(req);
      const created = mockStore.create({
        method: asString(body.method, 'GET'),
        path: asString(body.path),
        status: asOptionalNumber(body.status),
        headers: asStringMap(body.headers),
        body: asString(body.body, ''),
        delayMs: asOptionalNumber(body.delayMs),
        enabled: body.enabled !== false,
      });
      workspaceStore.syncMocksAndPersist(mockStore.list());
      sendJson(res, 201, created, denyIframe);
      return;
    }
    if (pathname.startsWith('/api/mocks/')) {
      const id = pathname.slice('/api/mocks/'.length);
      if (method === 'PATCH' || method === 'PUT') {
        const body = await readJsonBody(req);
        const updated = mockStore.update(id, body as Partial<MockRouteInput>);
        workspaceStore.syncMocksAndPersist(mockStore.list());
        sendJson(res, 200, updated, denyIframe);
        return;
      }
      if (method === 'DELETE') {
        const deleted = mockStore.delete(id);
        if (deleted) workspaceStore.syncMocksAndPersist(mockStore.list());
        sendJson(res, deleted ? 200 : 404, { deleted }, denyIframe);
        return;
      }
    }

    // OpenAPI -> Instant Mock Server
    if (method === 'POST' && pathname === '/api/openapi/parse') {
      const body = await readJsonBody(req);
      const parsed = parseOpenApiSpec(asString(body.spec));
      sendJson(res, 200, parsed, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/openapi/mount') {
      const body = await readJsonBody(req);
      const parsed = parseOpenApiSpec(asString(body.spec));
      const routes = openApiToMockRoutes(parsed);
      const mounted = mockStore.importRoutes(routes, Boolean(body.replace));
      workspaceStore.syncMocksAndPersist(mockStore.list());
      sendJson(res, 201, { spec: parsed, mountedCount: mounted.length, routes: mockStore.list() }, denyIframe);
      return;
    }

    // Secret Scanner & .env Validator
    if (method === 'POST' && pathname === '/api/secrets/scan') {
      const body = await readJsonBody(req);
      const resScan = scanSecrets(asString(body.input), {
        checkHighEntropy: body.checkHighEntropy !== false,
        entropyThreshold: asOptionalNumber(body.entropyThreshold),
      });
      sendJson(res, 200, resScan, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/secrets/env') {
      const body = await readJsonBody(req);
      sendJson(res, 200, analyzeEnvFile(asString(body.env), asOptionalString(body.example)), denyIframe);
      return;
    }

    // LLM Token & Context Budget Studio
    if (method === 'POST' && pathname === '/api/llm/analyze') {
      const body = await readJsonBody(req);
      sendJson(res, 200, analyzeLlmText(asString(body.input)), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/llm/compact') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        compactContextText(asString(body.input), {
          stripLineComments: Boolean(body.stripLineComments),
          minifyJson: Boolean(body.minifyJson),
        }),
        denyIframe,
      );
      return;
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
      const body = await readJsonBody(req);
      sendJson(res, 200, decodeJwt(asString(body.token)), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/jwt/sign') {
      const body = await readJsonBody(req);
      const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {};
      const token = signJwt(payload, asString(body.secret), {
        alg: asOptionalString(body.alg) as JwtAlgorithm | undefined,
        expiresInSeconds: asOptionalNumber(body.expiresInSeconds),
      });
      sendJson(res, 200, { token, decoded: decodeJwt(token) }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/jwt/verify') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        verifyJwt(asString(body.token), asString(body.secret), {
          allowedAlgorithms: Array.isArray(body.allowedAlgorithms) ? (body.allowedAlgorithms as JwtAlgorithm[]) : undefined,
          clockToleranceSec: asOptionalNumber(body.clockToleranceSec),
        }),
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/jwt/keypair') {
      const body = await readJsonBody(req);
      sendJson(res, 200, generateAsymmetricKeyPair(body.type === 'rsa' ? 'rsa' : 'ec'), denyIframe);
      return;
    }

    // Data Converters, JSONPath, SQL, Diff
    if (method === 'POST' && pathname === '/api/convert') {
      const body = await readJsonBody(req);
      const output = convertData(
        asString(body.input),
        asString(body.from, 'json') as Exclude<DataFormat, 'typescript' | 'jsonschema'>,
        asString(body.to, 'yaml') as DataFormat,
        {
          indent: asOptionalNumber(body.indent),
          sortKeys: Boolean(body.sortKeys),
          minify: Boolean(body.minify),
        },
      );
      sendJson(res, 200, { output }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/jsonpath') {
      const body = await readJsonBody(req);
      const parsed = safeJsonParse(asString(body.input, '{}'));
      const matches = queryJsonPath(parsed, asString(body.expression, '$'));
      sendJson(res, 200, { count: matches.length, matches }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/sql/format') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { formatted: formatSql(asString(body.sql)) }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/diff') {
      const body = await readJsonBody(req);
      if (body.mode === 'json') {
        sendJson(res, 200, diffJsonSemantic(asString(body.left, '{}'), asString(body.right, '{}')), denyIframe);
      } else {
        sendJson(res, 200, diffText(asString(body.left), asString(body.right)), denyIframe);
      }
      return;
    }

    // Regex Lab
    if (method === 'GET' && pathname === '/api/regex/presets') {
      sendJson(res, 200, { presets: REGEX_PRESETS }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/regex/test') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        testRegex(asString(body.pattern), asString(body.flags, 'g'), asString(body.text), {
          replacement: asOptionalString(body.replacement),
        }),
        denyIframe,
      );
      return;
    }

    // Crypto, Hashing, Encoding & IDs
    if (method === 'POST' && pathname === '/api/crypto/hash') {
      const body = await readJsonBody(req);
      const algo = asString(body.algorithm, 'sha256') as HashAlgorithm;
      const secret = asOptionalString(body.hmacSecret);
      const result = secret ? hmacText(asString(body.input), secret, algo) : hashText(asString(body.input), algo);
      sendJson(res, 200, result, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/aes') {
      const body = await readJsonBody(req);
      const output =
        body.mode === 'decrypt'
          ? decryptAesGcm(asString(body.input), asString(body.passphrase))
          : encryptAesGcm(asString(body.input), asString(body.passphrase));
      sendJson(res, 200, { output }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/kdf') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        deriveKey(asString(body.password), {
          kdf: body.kdf === 'pbkdf2' ? 'pbkdf2' : 'scrypt',
          saltHex: asOptionalString(body.saltHex),
          iterations: asOptionalNumber(body.iterations),
        }),
        denyIframe,
      );
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/password') {
      const body = await readJsonBody(req);
      const count = Math.min(Math.max(Math.floor(asOptionalNumber(body.count) ?? 1), 1), 20);
      const items = Array.from({ length: count }, () =>
        generatePassword({
          length: asOptionalNumber(body.length),
          uppercase: body.uppercase !== false,
          lowercase: body.lowercase !== false,
          numbers: body.numbers !== false,
          symbols: body.symbols !== false,
          excludeAmbiguous: Boolean(body.excludeAmbiguous),
        }),
      );
      sendJson(res, 200, { items }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/crypto/ids') {
      const body = await readJsonBody(req);
      const count = Math.min(Math.max(Math.floor(asOptionalNumber(body.count) ?? 5), 1), 50);
      const kind = asString(body.kind, 'uuidv7');
      const size = asOptionalNumber(body.size) ?? 21;
      const prefix = asString(body.prefix, 'da_live');
      const ids = Array.from({ length: count }, () => {
        if (kind === 'uuidv4') return generateUuidV4();
        if (kind === 'ulid') return generateUlid();
        if (kind === 'nanoid') return generateNanoId(size);
        if (kind === 'apikey') return generateApiKey(prefix);
        return generateUuidV7();
      });
      sendJson(res, 200, { kind, ids }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/encode') {
      const body = await readJsonBody(req);
      const codec = asString(body.codec, 'base64') as EncodingCodec;
      const output = body.mode === 'decode' ? decodeText(asString(body.input), codec) : encodeText(asString(body.input), codec);
      sendJson(res, 200, { output }, denyIframe);
      return;
    }

    // Pipeline / Recipes
    if (method === 'GET' && pathname === '/api/pipeline/ops') {
      sendJson(res, 200, { operations: PIPELINE_OPERATIONS }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/pipeline/run') {
      const body = await readJsonBody(req);
      if (body.steps !== undefined && !Array.isArray(body.steps)) {
        sendJson(res, 400, { error: 'Pipeline "steps" must be an array' }, denyIframe);
        return;
      }
      sendJson(res, 200, runPipeline(asString(body.input), (body.steps as PipelineStep[]) ?? []), denyIframe);
      return;
    }

    // Cron & Timestamp
    if (method === 'POST' && pathname === '/api/cron') {
      const body = await readJsonBody(req);
      const expr = asString(body.expression, '*/15 * * * *');
      sendJson(res, 200, { ...getNextCronRuns(expr, asOptionalNumber(body.count) ?? 10), description: describeCron(expr) }, denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/timestamp') {
      const body = await readJsonBody(req);
      sendJson(res, 200, parseTimestamp(asString(body.input, 'now')), denyIframe);
      return;
    }

    // Network, Chmod, Color, HTTP Status
    if (method === 'POST' && pathname === '/api/utils/cidr') {
      const body = await readJsonBody(req);
      sendJson(res, 200, calculateCidr(asString(body.cidr, '192.168.1.0/24')), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/utils/chmod') {
      const body = await readJsonBody(req);
      sendJson(res, 200, parseChmod(asString(body.mode, '755')), denyIframe);
      return;
    }
    if (method === 'POST' && pathname === '/api/utils/color') {
      const body = await readJsonBody(req);
      const bg = asOptionalString(body.background);
      if (bg) {
        sendJson(res, 200, checkColorContrast(asString(body.foreground, '#FFFFFF'), bg), denyIframe);
      } else {
        sendJson(res, 200, parseHexColor(asString(body.foreground, '#F59E0B')), denyIframe);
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

  function loadCachedAsset(realFile: string): CachedAsset {
    const st = statSync(realFile);
    const existing = assetCache.get(realFile);
    if (existing && existing.mtimeMs === st.mtimeMs) {
      return existing;
    }
    const raw = readFileSync(realFile);
    const ext = extname(realFile).toLowerCase();
    const etag = `"${createHash('sha256').update(raw).digest('base64url').slice(0, 20)}"`;
    const entry: CachedAsset = {
      mtimeMs: st.mtimeMs,
      mime: MIME_TYPES[ext] ?? 'application/octet-stream',
      etag,
      raw,
      isHtml: ext === '.html',
      ...(COMPRESSIBLE_EXTS.has(ext) && raw.length > 512 ? { gzipped: gzipSync(raw) } : {}),
    };
    assetCache.set(realFile, entry);
    return entry;
  }

  function serveStaticUi(rawUrl: string, pathname: string, req: IncomingMessage, res: ServerResponse): void {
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

    const realFile = realpathSync(fullPath);
    if (realFile !== realUiRoot && !realFile.startsWith(realUiRoot + sep)) {
      sendJson(res, 403, { error: 'Path traversal denied' }, denyIframe);
      return;
    }

    const asset = loadCachedAsset(realFile);
    applySecurityHeaders(res, denyIframe);

    if (req.headers['if-none-match'] === asset.etag) {
      res.writeHead(304, { ETag: asset.etag });
      res.end();
      return;
    }

    const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''));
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

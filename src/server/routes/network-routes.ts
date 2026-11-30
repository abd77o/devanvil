import type { IncomingMessage, ServerResponse } from 'node:http';
import { checkOpenApiContractDrift } from '../../core/contract-drift.js';
import { generateCodeSnippets, parseCurlCommand } from '../../core/curl.js';
import { interpolateRequestWithEnv } from '../../core/importers.js';
import { openApiToMockRoutes, parseOpenApiSpec } from '../../core/openapi.js';
import { assertSafeChannelName, safeJsonParse } from '../../core/security.js';
import { inspectPemCertificates, inspectRemoteTls } from '../../core/tls.js';
import { executeProxyRequest, executeSseStreamRequest } from '../http-proxy.js';
import {
  applySecurityHeaders,
  asOptionalNumber,
  asOptionalString,
  asString,
  asStringMap,
  readJsonBody,
  resolveHttpProcessEnv,
  sendJson,
  type RouteContext,
} from '../http-utils.js';
import { executeLoadTest } from '../load-tester.js';
import { MAX_MOCK_BODY_BYTES, type MockRouteInput } from '../mock-store.js';
import { truncateAndRedactBody } from '../recorder-store.js';
import { executeWebSocketProbe, GRAPHQL_INTROSPECTION_QUERY } from '../ws-probe.js';

export async function handleNetworkRoutes(
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
  ctx: RouteContext,
): Promise<boolean> {
  const { denyIframe, allowPrivateProxy, mockStore, webhookStore, workspaceStore, recorderStore } = ctx;

  // API Studio Proxy (with optional Environment Interpolation + Record-to-Mock)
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
          { processEnv: resolveHttpProcessEnv(ctx) },
        );
        reqMethod = resolved.method;
        targetUrl = resolved.url;
        reqHeaders = resolved.headers;
        reqBody = resolved.body;
      }
    }

    if (!targetUrl) {
      sendJson(res, 400, { error: 'Target URL is required' }, denyIframe);
      return true;
    }

    const result = await executeProxyRequest(
      {
        method: reqMethod,
        url: targetUrl,
        headers: reqHeaders,
        body: reqBody,
        timeoutMs: asOptionalNumber(body.timeoutMs),
        followRedirects: body.followRedirects !== false,
        forwardAuthHeadersOnCrossOriginRedirect: body.forwardAuthHeadersOnCrossOriginRedirect === true,
        sensitiveRedirectHeaders: Array.isArray(body.sensitiveRedirectHeaders)
          ? body.sensitiveRedirectHeaders.filter((h): h is string => typeof h === 'string').slice(0, 30)
          : undefined,
      },
      { allowPrivate: allowPrivateProxy },
    );

    // Auto-record proxied API traffic into bounded RecorderStore (sensitive headers redacted)
    try {
      const parsedFinal = new URL(result.finalUrl);
      recorderStore.record({
        method: reqMethod,
        url: result.finalUrl,
        pathname: parsedFinal.pathname || '/',
        requestHeaders: reqHeaders,
        ...(reqBody ? { requestBody: reqBody } : {}),
        status: result.status,
        responseContentType: result.contentType || 'application/json; charset=utf-8',
        responseBody: result.body,
        durationMs: result.timings.totalMs,
      });
    } catch {
      // Non-fatal recorder skip
    }

    let recordedMockPath: string | undefined;
    if (body.recordAsMock === true) {
      const parsedFinal = new URL(result.finalUrl);
      const mockPath = parsedFinal.pathname || '/';
      const safeMockBody = truncateAndRedactBody(result.body, MAX_MOCK_BODY_BYTES);
      mockStore.create({
        method: reqMethod,
        path: mockPath,
        status: result.status,
        headers: { 'Content-Type': result.contentType || 'application/json; charset=utf-8' },
        body: safeMockBody,
      });
      workspaceStore.syncMocksAndPersist(mockStore.list());
      await workspaceStore.flushAsync();
      recordedMockPath = `/mock${mockPath}`;
    }

    sendJson(res, 200, { ...result, ...(recordedMockPath ? { recordedMockPath } : {}) }, denyIframe);
    return true;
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
          { processEnv: resolveHttpProcessEnv(ctx) },
        );
        targetUrl = resolved.url;
        reqHeaders = resolved.headers;
        reqBody = resolved.body;
      }
    }
    if (!targetUrl) {
      sendJson(res, 400, { error: 'Target SSE URL is required' }, denyIframe);
      return true;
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
    return true;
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
        { processEnv: resolveHttpProcessEnv(ctx) },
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
    return true;
  }

  // GraphQL Studio Runner & Schema Introspection
  if (method === 'POST' && pathname === '/api/graphql') {
    const body = await readJsonBody(req);
    let targetUrl = asString(body.url);
    let reqHeaders = asStringMap(body.headers) ?? {};
    const query = body.introspect === true ? GRAPHQL_INTROSPECTION_QUERY : asString(body.query);
    if (!query.trim()) {
      sendJson(res, 400, { error: 'GraphQL query is required' }, denyIframe);
      return true;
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
        { processEnv: resolveHttpProcessEnv(ctx) },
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
    return true;
  }

  // TLS / X.509 Certificate Inspector
  if (method === 'POST' && pathname === '/api/tls/inspect-pem') {
    const body = await readJsonBody(req);
    const certificates = inspectPemCertificates(asString(body.pem));
    sendJson(res, 200, { count: certificates.length, certificates }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/tls/inspect-remote') {
    const body = await readJsonBody(req);
    const report = await inspectRemoteTls(asString(body.target), {
      port: asOptionalNumber(body.port),
      allowPrivate: allowPrivateProxy,
      timeoutMs: asOptionalNumber(body.timeoutMs),
    });
    sendJson(res, 200, report, denyIframe);
    return true;
  }

  // HTTP Load & Latency Benchmarker (SSRF-guarded)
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
          { processEnv: resolveHttpProcessEnv(ctx) },
        );
        reqMethod = resolved.method;
        targetUrl = resolved.url;
        reqHeaders = resolved.headers;
        reqBody = resolved.body;
      }
    }
    const th =
      body.thresholds && typeof body.thresholds === 'object' && !Array.isArray(body.thresholds)
        ? (body.thresholds as Record<string, unknown>)
        : undefined;
    const report = await executeLoadTest(
      {
        method: reqMethod,
        url: targetUrl,
        headers: reqHeaders,
        body: reqBody,
        totalRequests: asOptionalNumber(body.totalRequests),
        concurrency: asOptionalNumber(body.concurrency),
        timeoutMs: asOptionalNumber(body.timeoutMs),
        ...(th
          ? {
              thresholds: {
                maxP95Ms: asOptionalNumber(th.maxP95Ms),
                minRps: asOptionalNumber(th.minRps),
                maxErrorRatePct: asOptionalNumber(th.maxErrorRatePct),
              },
            }
          : {}),
      },
      { allowPrivate: allowPrivateProxy },
    );
    sendJson(res, 200, report, denyIframe);
    return true;
  }

  // OpenAPI Contract Drift Detector
  if (method === 'POST' && pathname === '/api/contract/check') {
    const body = await readJsonBody(req);
    const report = checkOpenApiContractDrift({
      spec: asString(body.spec),
      method: asString(body.method, 'GET'),
      path: asString(body.path, '/'),
      status: asOptionalNumber(body.status) ?? 200,
      body: asString(body.body, ''),
    });
    sendJson(res, 200, report, denyIframe);
    return true;
  }

  // Live Traffic Recorder -> Collection / Mocks / Inferred OpenAPI 3.0.3
  if (method === 'GET' && pathname === '/api/recorder') {
    sendJson(res, 200, { enabled: recorderStore.isEnabled(), entries: recorderStore.list() }, denyIframe);
    return true;
  }
  if (method === 'DELETE' && pathname === '/api/recorder') {
    recorderStore.clear();
    sendJson(res, 200, { cleared: true, entries: [] }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/recorder/toggle') {
    const body = await readJsonBody(req);
    const enabled = recorderStore.setEnabled(Boolean(body.enabled));
    sendJson(res, 200, { enabled }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/recorder/export') {
    const body = await readJsonBody(req);
    const mode = asString(body.mode, 'openapi').toLowerCase();
    if (mode === 'mocks') {
      const routes = recorderStore.toMockRoutes();
      const mounted = mockStore.importRoutes(routes, Boolean(body.replace));
      workspaceStore.syncMocksAndPersist(mockStore.list());
      await workspaceStore.flushAsync();
      sendJson(res, 201, { mode, mountedCount: mounted.length, routes: mockStore.list() }, denyIframe);
      return true;
    }
    if (mode === 'collection') {
      const name = asString(body.name, `Recorded Traffic (${new Date().toISOString().slice(0, 10)})`);
      const collection = workspaceStore.addCollection(name, recorderStore.toSavedRequests());
      await workspaceStore.flushAsync();
      sendJson(res, 201, { mode, collection, requestCount: collection.requests.length }, denyIframe);
      return true;
    }
    const spec = recorderStore.inferOpenApiSpec(asString(body.title, 'Recorded API Spec'));
    sendJson(res, 200, { mode: 'openapi', spec }, denyIframe);
    return true;
  }

  // cURL parse & codegen
  if (method === 'POST' && pathname === '/api/curl/parse') {
    const body = await readJsonBody(req);
    sendJson(res, 200, parseCurlCommand(asString(body.command)), denyIframe);
    return true;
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
    return true;
  }

  // Mock API CRUD + Bulk Import + OpenAPI Mount
  if (method === 'GET' && pathname === '/api/mocks') {
    sendJson(res, 200, { routes: mockStore.list() }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/mocks/import') {
    const body = await readJsonBody(req);
    if (!Array.isArray(body.routes)) {
      sendJson(res, 400, { error: 'Expected "routes" array in import payload' }, denyIframe);
      return true;
    }
    const requestedCount = body.routes.length;
    const imported = mockStore.importRoutes(body.routes as MockRouteInput[], Boolean(body.replace));
    const skippedCount = Math.max(0, requestedCount - imported.length);
    workspaceStore.syncMocksAndPersist(mockStore.list());
    await workspaceStore.flushAsync();
    sendJson(
      res,
      201,
      {
        importedCount: imported.length,
        ...(skippedCount > 0 ? { skippedCount, truncated: true } : {}),
        routes: mockStore.list(),
      },
      denyIframe,
    );
    return true;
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
    await workspaceStore.flushAsync();
    sendJson(res, 201, created, denyIframe);
    return true;
  }
  if (pathname.startsWith('/api/mocks/')) {
    let id: string;
    try {
      id = decodeURIComponent(pathname.slice('/api/mocks/'.length));
    } catch {
      sendJson(res, 400, { error: 'Malformed mock route id' }, denyIframe);
      return true;
    }
    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJsonBody(req);
      const patch: Partial<MockRouteInput> = {};
      if (body.method !== undefined) patch.method = asString(body.method);
      if (body.path !== undefined) patch.path = asString(body.path);
      if (body.status !== undefined) {
        const s = asOptionalNumber(body.status);
        if (s === undefined) {
          sendJson(res, 400, { error: 'Mock "status" must be a finite HTTP status code (100-599)' }, denyIframe);
          return true;
        }
        patch.status = s;
      }
      if (body.delayMs !== undefined) {
        const d = asOptionalNumber(body.delayMs);
        if (d === undefined) {
          sendJson(res, 400, { error: 'Mock "delayMs" must be a finite number (0-5000)' }, denyIframe);
          return true;
        }
        patch.delayMs = d;
      }
      if (body.headers !== undefined) patch.headers = asStringMap(body.headers);
      if (body.body !== undefined) patch.body = asString(body.body);
      if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
      const updated = mockStore.update(id, patch);
      workspaceStore.syncMocksAndPersist(mockStore.list());
      await workspaceStore.flushAsync();
      sendJson(res, 200, updated, denyIframe);
      return true;
    }
    if (method === 'DELETE') {
      const deleted = mockStore.delete(id);
      if (deleted) {
        workspaceStore.syncMocksAndPersist(mockStore.list());
        await workspaceStore.flushAsync();
      }
      sendJson(res, deleted ? 200 : 404, { deleted }, denyIframe);
      return true;
    }
  }
  if (method === 'POST' && pathname === '/api/openapi/parse') {
    const body = await readJsonBody(req);
    sendJson(res, 200, parseOpenApiSpec(asString(body.spec)), denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/openapi/mount') {
    const body = await readJsonBody(req);
    const parsed = parseOpenApiSpec(asString(body.spec));
    const routes = openApiToMockRoutes(parsed);
    const mounted = mockStore.importRoutes(routes, Boolean(body.replace));
    const skippedCount = Math.max(0, routes.length - mounted.length);
    workspaceStore.syncMocksAndPersist(mockStore.list());
    await workspaceStore.flushAsync();
    sendJson(
      res,
      201,
      {
        spec: parsed,
        mountedCount: mounted.length,
        skippedCount,
        ...(skippedCount > 0 ? { truncated: true } : {}),
        routes: mockStore.list(),
      },
      denyIframe,
    );
    return true;
  }

  // Webhook Inspector & Live SSE Stream
  if (method === 'GET' && pathname === '/api/webhooks') {
    sendJson(res, 200, { channels: webhookStore.listChannels() }, denyIframe);
    return true;
  }
  const webhookEventsMatch = /^\/api\/webhooks\/([^/]+)$/.exec(pathname);
  if (webhookEventsMatch) {
    let rawCh: string;
    try {
      rawCh = decodeURIComponent(webhookEventsMatch[1]!);
    } catch {
      sendJson(res, 400, { error: 'Malformed webhook channel name' }, denyIframe);
      return true;
    }
    const channel = assertSafeChannelName(rawCh);
    if (method === 'GET') {
      sendJson(res, 200, { channel, events: webhookStore.list(channel) }, denyIframe);
      return true;
    }
    if (method === 'DELETE') {
      webhookStore.clear(channel);
      sendJson(res, 200, { cleared: true, channel }, denyIframe);
      return true;
    }
  }
  const webhookStreamMatch = /^\/api\/webhooks\/([^/]+)\/stream$/.exec(pathname);
  if (method === 'GET' && webhookStreamMatch) {
    let rawCh: string;
    try {
      rawCh = decodeURIComponent(webhookStreamMatch[1]!);
    } catch {
      sendJson(res, 400, { error: 'Malformed webhook channel name' }, denyIframe);
      return true;
    }
    const channel = assertSafeChannelName(rawCh);
    if (!webhookStore.canSubscribe()) {
      sendJson(res, 503, { error: 'Maximum concurrent SSE listeners reached; try again later' }, denyIframe);
      return true;
    }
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
    return true;
  }

  return false;
}

import * as assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { importHarArchive } from '../src/core/importers.js';
import { runPipeline } from '../src/core/pipeline.js';
import { scanDirectory } from '../src/core/secrets.js';
import { validateProxyTargetUrl } from '../src/core/security.js';
import { createDevAnvilServer } from '../src/server/app.js';
import { executeProxyRequest } from '../src/server/http-proxy.js';
import { MAX_MOCK_BODY_BYTES, MockStore } from '../src/server/mock-store.js';
import { MAX_TOTAL_WEBHOOK_BYTES, MAX_WEBHOOK_BODY_BYTES, WebhookStore } from '../src/server/webhook-store.js';

function rawHttpRequest(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

describe('DevAnvil Security Hardening & Reliability Regression Suite', () => {
  it('enforces DNS-rebinding Host guard on /mock/* and Host + Origin guard on /hook/*', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowedHosts: ['tunnel.devanvil.test'] });
    const info = await app.start();
    try {
      // Disallowed Host header rejected on /mock/* and /hook/*
      const mockRebind = await rawHttpRequest(info.port, 'GET', '/mock/health', {
        Host: `evil.rebind.test:${info.port}`,
      });
      assert.equal(mockRebind.status, 403);

      const hookRebind = await rawHttpRequest(
        info.port,
        'POST',
        '/hook/ci',
        { Host: `evil.rebind.test:${info.port}`, 'Content-Type': 'application/json' },
        '{"ok":true}',
      );
      assert.equal(hookRebind.status, 403);

      // Browser cross-origin CSRF POST rejected on /hook/*
      const hookCsrf = await rawHttpRequest(
        info.port,
        'POST',
        '/hook/ci',
        {
          Host: `127.0.0.1:${info.port}`,
          Origin: 'https://malicious.example',
          'Content-Type': 'application/json',
        },
        '{"fake":true}',
      );
      assert.equal(hookCsrf.status, 403);

      // Non-browser webhook provider (no Origin) and allowlisted tunnel Host succeed
      const hookOk = await rawHttpRequest(
        info.port,
        'POST',
        '/hook/ci',
        { Host: `tunnel.devanvil.test:${info.port}`, 'Content-Type': 'application/json' },
        '{"event":"push"}',
      );
      assert.equal(hookOk.status, 200);

      const mockOk = await rawHttpRequest(info.port, 'GET', '/mock/health', {
        Host: `tunnel.devanvil.test:${info.port}`,
      });
      assert.equal(mockOk.status, 200);
    } finally {
      await app.stop();
    }
  });

  it('bounds WebhookStore memory globally (8 MB) and rejects /hook/* bodies > 64 KB with 413', async () => {
    const store = new WebhookStore();
    const payload = 'A'.repeat(60 * 1024);
    for (let i = 0; i < 200; i++) {
      store.capture({
        channel: `ch_${i % 20}`,
        method: 'POST',
        path: '/ev',
        query: {},
        headers: { 'content-type': 'text/plain' },
        body: payload,
        contentType: 'text/plain',
        sizeBytes: payload.length,
        remoteAddress: '127.0.0.1',
      });
    }
    assert.ok(
      store.totalBytesStored() <= MAX_TOTAL_WEBHOOK_BYTES,
      `Expected totalBytesStored (${store.totalBytesStored()}) <= ${MAX_TOTAL_WEBHOOK_BYTES}`,
    );

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    try {
      const tooBig = 'x'.repeat(MAX_WEBHOOK_BODY_BYTES + 1024);
      const res = await fetch(`${info.url}/hook/big`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: tooBig,
      });
      assert.equal(res.status, 413);
    } finally {
      await app.stop();
    }
  });

  it('shuts down app.stop() cleanly and promptly even while SSE webhook clients are connected', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    const ac = new AbortController();
    const sseResp = await fetch(`${info.url}/api/webhooks/live-stop/stream`, { signal: ac.signal });
    assert.equal(sseResp.status, 200);
    const reader = sseResp.body?.getReader();
    if (!reader) throw new Error('Expected readable SSE response stream');
    // Read initial connected event
    const firstChunk = await reader.read();
    assert.equal(firstChunk.done, false);
    assert.equal(app.webhookStore.totalListeners(), 1);

    const t0 = performance.now();
    await Promise.race([
      app.stop(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('app.stop() hung with active SSE')), 2500)),
    ]);
    const elapsedMs = performance.now() - t0;
    assert.ok(elapsedMs < 2000, `Expected prompt shutdown, took ${elapsedMs}ms`);
    assert.equal(app.webhookStore.totalListeners(), 0);
    ac.abort();
  });

  it('supports dual-stack DNS fallback when first resolved family (e.g. ::1) refuses IPv4-only listener', async () => {
    const target = await validateProxyTargetUrl('http://localhost:80/', { allowPrivate: true });
    assert.ok(Array.isArray(target.resolvedAddresses));
    assert.ok(target.resolvedAddresses.length >= 1);

    // Bind strictly to IPv4 127.0.0.1 so any ::1 connection attempt receives ECONNREFUSED
    const upstream = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, family: 'ipv4' }));
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
    const addr = upstream.address();
    if (!addr || typeof addr !== 'object') throw new Error('Expected AddressInfo');

    try {
      const resp = await executeProxyRequest(
        { method: 'GET', url: `http://localhost:${addr.port}/ping`, timeoutMs: 3000 },
        { allowPrivate: true },
      );
      assert.equal(resp.status, 200);
      assert.match(resp.body, /ipv4/);
    } finally {
      await new Promise<void>((r) => upstream.close(() => r()));
    }
  });

  it('strips Authorization & Cookie on cross-origin redirects per RFC 9110 and reports a clear warning', async () => {
    let targetSeenAuth: string | undefined;
    let targetSeenCookie: string | undefined;

    const targetServer = http.createServer((req, res) => {
      targetSeenAuth = req.headers.authorization;
      targetSeenCookie = req.headers.cookie;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ arrived: true }));
    });
    await new Promise<void>((r) => targetServer.listen(0, '127.0.0.1', () => r()));
    const targetAddr = targetServer.address() as { port: number };

    const hopServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: `http://127.0.0.1:${targetAddr.port}/dest` });
      res.end();
    });
    await new Promise<void>((r) => hopServer.listen(0, '127.0.0.1', () => r()));
    const hopAddr = hopServer.address() as { port: number };

    try {
      const resp = await executeProxyRequest(
        {
          method: 'GET',
          url: `http://127.0.0.1:${hopAddr.port}/start`,
          headers: { Authorization: 'Bearer top-secret', Cookie: 'sid=abc' },
        },
        { allowPrivate: true },
      );
      assert.equal(resp.status, 200);
      assert.equal(resp.redirects, 1);
      assert.equal(targetSeenAuth, undefined);
      assert.equal(targetSeenCookie, undefined);
      const warnings = resp.warnings ?? [];
      assert.equal(warnings.length, 1);
      assert.match(warnings[0]!, /Stripped Authorization, Cookie/i);
    } finally {
      await new Promise<void>((r) => hopServer.close(() => r()));
      await new Promise<void>((r) => targetServer.close(() => r()));
    }
  });

  it('caps pipeline step expansion at 4 MB and truncates large intermediate trace previews', () => {
    const start = performance.now();
    const explosive = runPipeline(
      'a'.repeat(100_000),
      Array.from({ length: 20 }, () => ({ op: 'hex_encode' as const })),
    );
    const dt = performance.now() - start;
    assert.equal(explosive.succeeded, false);
    assert.ok(dt < 1000, `Expected fast safety abort, took ${dt}ms`);
    const failedStep = explosive.steps.find((s) => s.error);
    if (!failedStep || !failedStep.error) throw new Error('Expected a failed step with safety error');
    assert.match(failedStep.error, /safety limit/i);

    // Final output remains intact below 4 MB while trace preview is bounded
    const largeOk = runPipeline('b'.repeat(32_000), [{ op: 'uppercase' }]);
    assert.equal(largeOk.succeeded, true);
    assert.equal(largeOk.output.length, 32_000);
    assert.equal(largeOk.steps[0]?.truncated, true);
    assert.ok((largeOk.steps[0]?.output.length ?? 0) < 20_000);
  });

  it('restricts MCP devanvil_scan_directory over HTTP to workspaceRoot and blocks unauthenticated non-loopback binds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-mcp-http-'));
    const wsFile = join(dir, 'devanvil.json');
    writeFileSync(join(dir, 'ok.txt'), 'clean file\n', 'utf8');

    // 1. Non-loopback without authToken blocks devanvil_scan_directory over HTTP
    const openNetApp = createDevAnvilServer({ host: '0.0.0.0', port: 0, workspaceFile: wsFile });
    const openInfo = await openNetApp.start();
    try {
      const resp = await fetch(`http://127.0.0.1:${openInfo.port}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'devanvil_scan_directory', arguments: { directory: '.' } },
        }),
      });
      assert.equal(resp.status, 200);
      const data = (await resp.json()) as { result: { isError: boolean; content: Array<{ text: string }> } };
      assert.equal(data.result.isError, true);
      assert.match(data.result.content[0]!.text, /disabled on unauthenticated network HTTP MCP/i);
    } finally {
      await openNetApp.stop();
    }

    // 2. Loopback HTTP confines devanvil_scan_directory strictly inside workspaceRoot
    const localApp = createDevAnvilServer({ host: '127.0.0.1', port: 0, workspaceFile: wsFile });
    const localInfo = await localApp.start();
    try {
      const escapeResp = await fetch(`${localInfo.url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'devanvil_scan_directory', arguments: { directory: '..' } },
        }),
      });
      const escapeData = (await escapeResp.json()) as { result: { isError: boolean; content: Array<{ text: string }> } };
      assert.equal(escapeData.result.isError, true);
      assert.match(escapeData.result.content[0]!.text, /outside workspace root/i);

      const okResp = await fetch(`${localInfo.url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'devanvil_scan_directory', arguments: { directory: '.' } },
        }),
      });
      const okData = (await okResp.json()) as { result: { isError: boolean; content: Array<{ text: string }> } };
      assert.equal(okData.result.isError, false);
      assert.match(okData.result.content[0]!.text, /"clean": true/);
    } finally {
      await localApp.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('authenticates Webhook SSE stream via ?token= and UI passes token without window.prompt', async () => {
    const appJs = readFileSync('src/ui/app.js', 'utf8');
    assert.equal(appJs.includes('window.prompt'), false, 'src/ui/app.js should use in-app modal instead of window.prompt');
    const netJs = readFileSync('src/ui/tools-network.js', 'utf8');
    assert.match(netJs, /getSessionAuthToken/, 'Webhook EventSource must append session auth token when present');

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, authToken: 'sse-tok-123' });
    const info = await app.start();
    try {
      const unauth = await fetch(`${info.url}/api/webhooks/auth-ch/stream`);
      assert.equal(unauth.status, 401);

      const ac = new AbortController();
      const authed = await fetch(`${info.url}/api/webhooks/auth-ch/stream?token=sse-tok-123`, { signal: ac.signal });
      assert.equal(authed.status, 200);
      assert.match(authed.headers.get('content-type') ?? '', /text\/event-stream/);
      ac.abort();
    } finally {
      await app.stop();
    }
  });

  it('aligns scanDirectory and scanSecrets limits (505 KB succeeds, 600 KB skips with reason)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-scan-size-'));
    try {
      const secret = ['ghp_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'].join('');
      writeFileSync(join(dir, 'medium-505kb.txt'), `${'x'.repeat(505 * 1024)}\n${secret}\n`, 'utf8');
      writeFileSync(join(dir, 'huge-600kb.txt'), 'y'.repeat(600 * 1024), 'utf8');

      const res = scanDirectory(dir, { checkHighEntropy: false });
      assert.equal(res.scannedFiles, 1);
      assert.equal(res.totalFindings, 1);
      assert.equal(res.findings[0]?.ruleId, 'GITHUB_PAT');
      assert.equal(res.skippedReasons.oversized, 1);
      assert.ok(res.skippedDetails.some((d) => d.file === 'huge-600kb.txt' && d.reason === 'oversized'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('imports HAR archives larger than 2 MB both via SDK and POST /api/import/collection', async () => {
    const bigHar = JSON.stringify({
      log: {
        version: '1.2',
        entries: [
          {
            request: { method: 'GET', url: 'https://api.example.com/v1/items', headers: [] },
            response: {
              status: 200,
              content: { mimeType: 'application/json', text: JSON.stringify({ ok: true }) },
            },
          },
          {
            request: { method: 'GET', url: 'https://cdn.example.com/bundle.js', headers: [] },
            response: { status: 200, content: { mimeType: 'application/javascript', text: 'z'.repeat(2_800_000) } },
          },
        ],
      },
    });
    assert.ok(Buffer.byteLength(bigHar, 'utf8') > 2_500_000);

    const parsed = importHarArchive(bigHar);
    assert.equal(parsed.format, 'har-1.2');
    assert.ok(parsed.requests.length >= 1);

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    try {
      const resp = await fetch(`${info.url}/api/import/collection`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'har', input: bigHar }),
      });
      assert.equal(resp.status, 201);
      const data = (await resp.json()) as { importedRequestsCount: number };
      assert.ok(data.importedRequestsCount >= 1);
    } finally {
      await app.stop();
    }
  });

  it('caps MockStore body at 256 KB and redacts secrets on recordAsMock before persisting', async () => {
    const mocks = new MockStore(false);
    assert.throws(
      () => mocks.create({ method: 'GET', path: '/huge', body: 'x'.repeat(MAX_MOCK_BODY_BYTES + 10) }),
      /safety limit/i,
    );
    const small = mocks.create({ method: 'GET', path: '/small', body: 'ok' });
    assert.throws(
      () => mocks.update(small.id, { body: 'x'.repeat(MAX_MOCK_BODY_BYTES + 10) }),
      /safety limit/i,
    );

    const awsKey = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
    const fakeAccessTok = ['secret', 'token', 'xyz'].join('-');
    const upstream = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ user: 'alice', access_token: fakeAccessTok, awsKey }));
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
    const upAddr = upstream.address() as { port: number };

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true });
    const info = await app.start();
    try {
      const resp = await fetch(`${info.url}/api/proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          url: `http://127.0.0.1:${upAddr.port}/v1/profile`,
          recordAsMock: true,
        }),
      });
      assert.equal(resp.status, 200);
      const replay = await fetch(`${info.url}/mock/v1/profile`);
      assert.equal(replay.status, 200);
      const replayText = await replay.text();
      assert.equal(replayText.includes('secret-token-xyz'), false);
      assert.equal(replayText.includes(awsKey), false);
      assert.match(replayText, /\[REDACTED/);
    } finally {
      await app.stop();
      await new Promise<void>((r) => upstream.close(() => r()));
    }
  });

  it('validates SavedApiRequest on collection import/creation and returns 400 on malformed plugin URI', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    try {
      const badCol = await fetch(`${info.url}/api/workspace/collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Broken', requests: [{ method: 'GET' }] }),
      });
      assert.equal(badCol.status, 400);
      const badBody = (await badCol.json()) as { error: string };
      assert.match(badBody.error, /url/i);

      const badPluginUri = await fetch(`${info.url}/api/plugins/%E0%A4%A/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'hi' }),
      });
      assert.equal(badPluginUri.status, 400);
    } finally {
      await app.stop();
    }
  });

  it('returns sanitized HTTP 500 without leaking filesystem paths on storage write errors', async () => {
    // Use a regular file as the parent directory so writes fail deterministically on Linux, macOS, Windows, and root
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-ro-dir-'));
    const blockerFile = join(dir, 'not-a-directory');
    writeFileSync(blockerFile, 'blocker', 'utf8');
    const wsPath = join(blockerFile, 'devanvil.json');
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, workspaceFile: wsPath });
    const info = await app.start();
    try {
      const resp = await fetch(`${info.url}/api/workspace/collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Fail Persist', requests: [] }),
      });
      assert.equal(resp.status, 500);
      const data = (await resp.json()) as { error: string };
      assert.equal(data.error.includes(dir), false, 'Error response must not leak absolute filesystem path');
    } finally {
      await app.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports repeated --header flags on devanvil load CLI and passes sync-version check', async () => {
    let seenAuth = '';
    let seenCustom = '';
    const upstream = http.createServer((req, res) => {
      seenAuth = String(req.headers.authorization ?? '');
      seenCustom = String(req.headers['x-bench-id'] ?? '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
    const upAddr = upstream.address() as { port: number };
    try {
      const { stdout: cliOut } = await execFileAsync(
        process.execPath,
        [
          join(process.cwd(), 'dist', 'cli.js'),
          'load',
          `http://127.0.0.1:${upAddr.port}/bench`,
          '-n',
          '3',
          '-c',
          '2',
          '--allow-private',
          '--header',
          'Authorization: Bearer cli-load-token',
          '--header',
          'X-Bench-Id: bench-42',
        ],
        { encoding: 'utf8' },
      );
      const parsed = JSON.parse(cliOut) as { succeededRequests: number };
      assert.equal(parsed.succeededRequests, 3);
      assert.equal(seenAuth, 'Bearer cli-load-token');
      assert.equal(seenCustom, 'bench-42');
    } finally {
      await new Promise<void>((r) => upstream.close(() => r()));
    }

    const syncOut = execFileSync(process.execPath, [join(process.cwd(), 'scripts', 'sync-version.mjs'), '--check'], {
      encoding: 'utf8',
    });
    assert.match(syncOut, /synchronized/i);
  });

  it('aborts load tests fast on SSRF/protocol policy failure and warns on non-existent CLI file path', async () => {
    const { executeLoadTest } = await import('../src/server/load-tester.js');
    // 1. Pre-flight SSRF rejection happens immediately before spawning workers
    await assert.rejects(
      () =>
        executeLoadTest(
          { method: 'GET', url: 'http://127.0.0.1:9/', totalRequests: 50, concurrency: 4 },
          { allowPrivate: false },
        ),
      /SSRF Guard/i,
    );

    // 2. Runtime blocked redirect protocol aborts remaining queued requests fast and rejects
    let hitCount = 0;
    const badRedirectServer = http.createServer((_req, res) => {
      hitCount++;
      res.writeHead(302, { Location: 'file:///etc/passwd', Connection: 'close' });
      res.end();
    });
    await new Promise<void>((r) => badRedirectServer.listen(0, '127.0.0.1', () => r()));
    const addr = badRedirectServer.address() as { port: number };
    try {
      await assert.rejects(
        () =>
          executeLoadTest(
            { method: 'GET', url: `http://127.0.0.1:${addr.port}/`, totalRequests: 50, concurrency: 2 },
            { allowPrivate: true },
          ),
        /Blocked protocol/i,
      );
      assert.ok(hitCount <= 4, `Expected fail-fast abort, server received ${hitCount} hits`);
    } finally {
      badRedirectServer.closeAllConnections?.();
      await new Promise<void>((r) => badRedirectServer.close(() => r()));
    }

    const { stderr } = await execFileAsync(
      process.execPath,
      [join(process.cwd(), 'dist', 'cli.js'), 'tokens', './nonexistent-file-check.txt'],
      { encoding: 'utf8' },
    );
    assert.match(stderr, /looks like a file path that does not exist/i);
  });
});

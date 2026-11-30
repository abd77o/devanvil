import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as http from 'node:http';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { createDevAnvilServer, DEVANVIL_VERSION } from '../src/index.js';

describe('Server Integration: Health, Mock API, Webhook SSE & Local Proxy', () => {
  it('serves Studio UI, health metadata, dynamic Mock routes with interpolation, and live SSE Webhooks', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true });
    const info = await app.start();

    try {
      // Health
      const healthRes = await fetch(`${info.url}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = (await healthRes.json()) as { name: string; runtimeDependencies: number };
      assert.equal(health.name, 'DevAnvil');
      assert.equal(health.runtimeDependencies, 0);

      // Static UI assets load cleanly with ETag + 304 caching + Gzip compression
      for (const asset of ['/', '/styles.css', '/app.js', '/tools-network.js', '/tools-pro.js', '/tools-security.js', '/tools-data.js', '/tools-ops.js', '/favicon.svg']) {
        const res = await fetch(`${info.url}${asset}`);
        assert.equal(res.status, 200, `Expected ${asset} to return 200`);
        assert.ok(res.headers.get('etag'), `Expected ETag on ${asset}`);
      }
      const firstJs = await fetch(`${info.url}/app.js`);
      const etag = firstJs.headers.get('etag')!;
      const cached304 = await fetch(`${info.url}/app.js`, { headers: { 'If-None-Match': etag } });
      assert.equal(cached304.status, 304);

      // OpenAPI 1-click mount -> live /mock/* endpoint
      const oaMount = await fetch(`${info.url}/api/openapi/mount`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec: 'openapi: 3.0.3\ninfo:\n  title: TestAPI\n  version: 1.0.0\npaths:\n  /widgets/{wid}:\n    get:\n      responses:\n        "200":\n          content:\n            application/json:\n              schema:\n                type: object\n                properties:\n                  wid:\n                    type: string\n',
        }),
      });
      assert.equal(oaMount.status, 201);
      const widgetResp = await fetch(`${info.url}/mock/widgets/W-900`);
      assert.equal(widgetResp.status, 200);
      const widgetData = (await widgetResp.json()) as { wid: string };
      assert.equal(widgetData.wid, 'W-900');

      // Mock API CRUD + live template interpolation
      const createRes = await fetch(`${info.url}/api/mocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          path: '/invoices/:invoiceId',
          status: 201,
          headers: { 'Content-Type': 'application/json', 'X-Custom': 'Anvil' },
          body: '{"invoice":"{{param.invoiceId}}","currency":"{{query.cur}}","method":"{{method}}"}',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { id: string };

      const mockCall = await fetch(`${info.url}/mock/invoices/INV-77?cur=USD`);
      assert.equal(mockCall.status, 201);
      assert.equal(mockCall.headers.get('x-custom'), 'Anvil');
      const mockPayload = (await mockCall.json()) as { invoice: string; currency: string; method: string };
      assert.deepEqual(mockPayload, { invoice: 'INV-77', currency: 'USD', method: 'GET' });

      const delRes = await fetch(`${info.url}/api/mocks/${created.id}`, { method: 'DELETE' });
      assert.equal(delRes.status, 200);

      // Real-time Webhook SSE capture
      const sseReceived = new Promise<string>((resolveSse, rejectSse) => {
        const req = http.get(`${info.url}/api/webhooks/ci-channel/stream`, (res) => {
          let buf = '';
          res.on('data', (chunk: Buffer) => {
            buf += chunk.toString('utf8');
            if (buf.includes('event: webhook')) {
              req.destroy();
              resolveSse(buf);
            }
          });
        });
        req.on('error', (err) => {
          if ((err as NodeJS.ErrnoException).code !== 'ECONNRESET') rejectSse(err);
        });
        setTimeout(() => {
          req.destroy();
          rejectSse(new Error('Timed out waiting for SSE webhook event'));
        }, 3000);
      });

      // Give SSE connection a moment to register, then fire webhook
      await new Promise((r) => setTimeout(r, 80));
      const hookResp = await fetch(`${info.url}/hook/ci-channel/deploy?env=prod`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-Header': 'live-sse' },
        body: JSON.stringify({ release: 'v1.0.0' }),
      });
      assert.equal(hookResp.status, 200);

      const sseFrame = await sseReceived;
      assert.ok(sseFrame.includes('event: webhook'));
      assert.ok(sseFrame.includes('v1.0.0'));

      // Verify stored webhook list & clear
      const listResp = await fetch(`${info.url}/api/webhooks/ci-channel`);
      const listData = (await listResp.json()) as { events: Array<{ path: string; method: string }> };
      assert.equal(listData.events.length, 1);
      assert.equal(listData.events[0]?.path, '/deploy');
    } finally {
      await app.stop();
    }
  });

  it('proxies HTTP requests with gzip decompression, redirect following, and timings when private proxy is enabled', async () => {
    const upstream = http.createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: '/final' });
        res.end();
        return;
      }
      const gz = gzipSync(Buffer.from(JSON.stringify({ ok: true, echoedHeader: req.headers['x-devanvil'] })));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' });
      res.end(gz);
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const upAddr = upstream.address();
    const upPort = typeof upAddr === 'object' && upAddr ? upAddr.port : 0;

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true });
    const info = await app.start();

    try {
      const resp = await fetch(`${info.url}/api/proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          url: `http://127.0.0.1:${upPort}/redirect`,
          headers: { 'X-DevAnvil': 'verified' },
        }),
      });
      assert.equal(resp.status, 200);
      const data = (await resp.json()) as { status: number; redirects: number; body: string; timings: { totalMs: number } };
      assert.equal(data.status, 200);
      assert.equal(data.redirects, 1);
      assert.deepEqual(JSON.parse(data.body), { ok: true, echoedHeader: 'verified' });
      assert.ok(data.timings.totalMs >= 0);
    } finally {
      await app.stop();
      await new Promise<void>((r) => upstream.close(() => r()));
    }
  });
});

describe('CLI End-to-End Execution', () => {
  const cliPath = resolve(process.cwd(), 'dist', 'cli.js');
  const runCli = (args: string[], stdin?: string) =>
    execFileSync(process.execPath, [cliPath, ...args], {
      input: stdin,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    }).trim();

  it('executes core CLI commands accurately', () => {
    assert.equal(runCli(['--version']), `devanvil v${DEVANVIL_VERSION}`);
    assert.equal(runCli(['hash', 'sha256', 'abc']), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(runCli(['encode', 'base64', 'DevAnvil']), 'RGV2QW52aWw=');
    assert.equal(runCli(['decode', 'base64', 'RGV2QW52aWw=']), 'DevAnvil');

    const yamlOut = runCli(['convert', '--from', 'json', '--to', 'yaml'], '{"name":"anvil","deps":0}');
    assert.ok(yamlOut.includes('name: anvil'));
    assert.ok(yamlOut.includes('deps: 0'));

    const token = runCli(['jwt', 'sign', '{"sub":"cli-user"}', '--secret', 'cli-sec', '--exp', '120']);
    const verified = JSON.parse(runCli(['jwt', 'verify', token, '--secret', 'cli-sec'])) as { valid: boolean };
    assert.equal(verified.valid, true);

    const piped = runCli(['pipe', 'trim,uppercase,base64_encode', '  anvil  ']);
    assert.equal(piped, Buffer.from('ANVIL').toString('base64'));

    const cidr = JSON.parse(runCli(['cidr', '10.0.0.0/24'])) as { usableHosts: number };
    assert.equal(cidr.usableHosts, 254);

    const redacted = runCli(['scan', '--redact'], 'AWS=AKIAIOSFODNN7EXAMPLE');
    assert.equal(redacted, 'AWS=[REDACTED:AWS_ACCESS_KEY]');

    const tokInfo = JSON.parse(runCli(['tokens'], 'Hello DevAnvil v1.1')) as { estimatedBaseTokens: number };
    assert.ok(tokInfo.estimatedBaseTokens >= 3);
  });
});

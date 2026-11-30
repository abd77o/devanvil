import * as assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  createDevAnvilServer,
  DEVANVIL_VERSION,
  formatSecretsAsSarif,
  importHarArchive,
  importHttpFile,
  importPostmanCollection,
  interpolateEnvString,
  scanDirectory,
} from '../src/index.js';
import { handleMcpMessage, MCP_TOOLS } from '../src/server/mcp.js';
import { WorkspaceStore } from '../src/server/workspace-store.js';

async function makeTempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function apiJson(
  baseUrl: string,
  route: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json' },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe('DevAnvil v1.2 Features: Repo Scanner, Importers, Workspaces, MCP & SSE Stream Tester', () => {
  it('scanDirectory respects .gitignore, skips binaries & node_modules, and emits valid SARIF 2.1.0', async () => {
    const dir = await makeTempDir('devanvil-scan-');
    try {
      await fs.writeFile(path.join(dir, '.gitignore'), 'ignored.env\nsecret-dump/\n', 'utf8');
      // Synthetic credentials assembled dynamically so Push Protection never flags test fixtures
      const syntheticAwsKey = ['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('');
      const syntheticGithubTok = ['ghp', '_', '1234567890abcdef1234567890abcdef1234'].join('');

      await fs.mkdir(path.join(dir, 'src'), { recursive: true });
      await fs.writeFile(path.join(dir, 'src', 'config.ts'), `export const key = "${syntheticAwsKey}";\n`, 'utf8');
      await fs.writeFile(path.join(dir, 'ignored.env'), `GITHUB_TOKEN=${syntheticGithubTok}\n`, 'utf8');
      await fs.mkdir(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
      await fs.writeFile(path.join(dir, 'node_modules', 'pkg', 'index.js'), `const k = "${syntheticGithubTok}";\n`, 'utf8');
      await fs.writeFile(path.join(dir, 'binary.dat'), Buffer.from([0x00, 0x01, 0x02, 0x41, 0x4b, 0x49, 0x41]));

      const report = scanDirectory(dir);
      assert.ok(report.scannedFiles >= 1);
      assert.equal(report.totalFindings, 1);
      assert.equal(report.findings[0]?.file, 'src/config.ts');
      assert.equal(report.findings[0]?.line, 1);

      const sarif = formatSecretsAsSarif(report.findings) as {
        version: string;
        $schema: string;
        runs: Array<{
          tool: { driver: { name: string } };
          results: Array<{
            ruleId: string;
            locations: Array<{ physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } } }>;
          }>;
        }>;
      };
      assert.equal(sarif.version, '2.1.0');
      assert.equal(sarif.$schema, 'https://json.schemastore.org/sarif-2.1.0.json');
      assert.equal(sarif.runs[0]?.tool.driver.name, 'DevAnvil Secret Guard');
      assert.equal(sarif.runs[0]?.results.length, 1);
      assert.equal(sarif.runs[0]?.results[0]?.locations[0]?.physicalLocation.artifactLocation.uri, 'src/config.ts');
      assert.equal(sarif.runs[0]?.results[0]?.locations[0]?.physicalLocation.region.startLine, 1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('Importers parse Postman v2.1, HAR 1.2, and .http files + safe {{VAR}} interpolation', () => {
    const postmanRaw = JSON.stringify({
      info: { name: 'Orders API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        {
          name: 'Orders Folder',
          item: [
            {
              name: 'Create Order',
              request: {
                method: 'POST',
                header: [{ key: 'Authorization', value: 'Bearer {{TOKEN}}' }],
                url: { raw: '{{BASE_URL}}/v1/orders' },
                body: { mode: 'raw', raw: '{"sku":"ANVIL-1"}' },
              },
              response: [{ name: 'Created', code: 201, body: '{"id":"ord_1","status":"created"}' }],
            },
          ],
        },
      ],
    });
    const pm = importPostmanCollection(postmanRaw);
    assert.equal(pm.format, 'postman-v2.1');
    assert.equal(pm.collectionName, 'Orders API');
    assert.equal(pm.requests.length, 1);
    assert.equal(pm.requests[0]?.method, 'POST');
    assert.equal(pm.mockRoutes.length, 1);
    assert.equal(pm.mockRoutes[0]?.path, '/v1/orders');
    assert.equal(pm.mockRoutes[0]?.status, 201);

    const harRaw = JSON.stringify({
      log: {
        version: '1.2',
        entries: [
          {
            request: { method: 'GET', url: 'https://api.example.com/v2/profile', headers: [{ name: 'Accept', value: 'application/json' }] },
            response: { status: 200, content: { mimeType: 'application/json', text: '{"user":"ada"}' } },
          },
          {
            request: { method: 'GET', url: 'https://cdn.example.com/logo.png', headers: [] },
            response: { status: 200, content: { mimeType: 'image/png', text: '' } },
          },
        ],
      },
    });
    const har = importHarArchive(harRaw);
    assert.equal(har.format, 'har-1.2');
    assert.equal(har.requests.length, 1);
    assert.equal(har.mockRoutes.length, 1);
    assert.equal(har.mockRoutes[0]?.path, '/v2/profile');

    const httpRaw = [
      '### Health Check',
      'GET {{BASE_URL}}/health',
      'Accept: application/json',
      '',
      '### Create Item',
      'POST https://api.example.com/items',
      'Content-Type: application/json',
      '',
      '{"name":"DevAnvil"}',
    ].join('\n');
    const httpRes = importHttpFile(httpRaw);
    assert.equal(httpRes.format, 'http-file');
    assert.equal(httpRes.requests.length, 2);
    assert.equal(httpRes.requests[1]?.method, 'POST');
    assert.equal(httpRes.requests[1]?.body, '{"name":"DevAnvil"}');

    // Safe env interpolation — prototype properties must NEVER leak
    const interpolated = interpolateEnvString('{{BASE_URL}}/users?t={{TOKEN}}&x={{MISSING}}&p={{constructor}}', {
      BASE_URL: 'https://api.dev',
      TOKEN: 'ok123',
    });
    assert.equal(interpolated, 'https://api.dev/users?t=ok123&x={{MISSING}}&p={{constructor}}');
  });

  it('WorkspaceStore persists environments, collections, and mocks atomically to devanvil.json', async () => {
    const dir = await makeTempDir('devanvil-ws-');
    const wsPath = path.join(dir, 'devanvil.json');
    try {
      const store1 = new WorkspaceStore(wsPath);
      assert.equal(store1.isPersistent(), true);
      const staging = store1.upsertEnvironment({ name: 'Staging', variables: { BASE_URL: 'https://staging.example.com' } });
      store1.setActiveEnvironment(staging.id);
      store1.addCollection('Smoke Suite', [
        { id: 'req-1', name: 'Ping', method: 'GET', url: '{{BASE_URL}}/ping', headers: {}, body: '' },
      ]);
      store1.syncMocksAndPersist([
        {
          id: 'm1',
          method: 'GET',
          path: '/ping',
          status: 200,
          headers: { 'Content-Type': 'application/json' },
          body: '{"pong":true}',
          delayMs: 0,
          enabled: true,
          hits: 0,
          createdAt: new Date().toISOString(),
        },
      ]);

      // Reload fresh store from disk
      const store2 = new WorkspaceStore(wsPath);
      const snap = store2.getSnapshot();
      assert.equal(snap.activeEnvironmentId, staging.id);
      assert.equal(store2.getActiveEnvironment()?.variables.BASE_URL, 'https://staging.example.com');
      assert.equal(snap.collections.some((c) => c.name === 'Smoke Suite'), true);
      assert.equal(snap.mockRoutes.length, 1);
      assert.equal(snap.mockRoutes[0]?.path, '/ping');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('MCP JSON-RPC 2.0 handler exposes all 16 offline tools and executes them safely', () => {
    assert.equal(MCP_TOOLS.length, 16);

    const initRes = handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' }) as {
      result: { protocolVersion: string; serverInfo: { name: string; version: string } };
    };
    assert.equal(initRes.result.serverInfo.name, 'devanvil');
    assert.equal(initRes.result.serverInfo.version, DEVANVIL_VERSION);

    const listRes = handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) as {
      result: { tools: Array<{ name: string }> };
    };
    assert.equal(listRes.result.tools.length, 16);

    const convRes = handleMcpMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'devanvil_convert_data', arguments: { input: '{"hello":"world"}', from: 'json', to: 'yaml' } },
    }) as { result: { content: Array<{ text: string }>; isError?: boolean } };
    assert.ok(!convRes.result.isError);
    assert.ok(convRes.result.content[0]?.text.includes('hello: world'));

    const idRes = handleMcpMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'devanvil_generate_id', arguments: { kind: 'uuidv7', count: 3 } },
    }) as { result: { content: Array<{ text: string }> } };
    const parsedIds = JSON.parse(idRes.result.content[0]?.text ?? '{}') as { ids: string[] };
    assert.equal(parsedIds.ids.length, 3);

    const errRes = handleMcpMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'nonexistent_tool', arguments: {} },
    }) as { result: { isError: boolean } };
    assert.equal(errRes.result.isError, true);
  });

  it('Server API v1.2: Workspace persistence, Env Interpolation, Record-as-Mock, Importer & Live SSE Stream Tester', async () => {
    const dir = await makeTempDir('devanvil-srv-');
    const wsFile = path.join(dir, 'devanvil.json');

    // Local mock upstream HTTP + SSE server
    const upstream = http.createServer((req, res) => {
      if (req.url === '/v1/orders') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Upstream-Auth': String(req.headers.authorization ?? '') });
        res.end(JSON.stringify({ orderId: 'ord_77', status: 'shipped' }));
        return;
      }
      if (req.url === '/v1/stream') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write('event: token\ndata: {"delta":"Hello"}\n\n');
        setTimeout(() => {
          res.write('event: token\ndata: {"delta":" DevAnvil"}\n\n');
          res.write('data: [DONE]\n\n');
          res.end();
        }, 25);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const upAddr = upstream.address();
    if (!upAddr || typeof upAddr === 'string') throw new Error('Expected TCP address');
    const upstreamBase = `http://127.0.0.1:${upAddr.port}`;

    const app = createDevAnvilServer({
      host: '127.0.0.1',
      port: 0,
      allowPrivateProxy: true,
      workspaceFile: wsFile,
    });
    const appInfo = await app.start();

    // Second server with strict SSRF protection (default allowPrivateProxy: false)
    const lockedApp = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false });
    const lockedInfo = await lockedApp.start();

    try {
      // 1. Version & new Studio #14 script
      const health = await apiJson(appInfo.url, '/api/health');
      assert.equal(health.status, 200);
      assert.equal(health.json.version, DEVANVIL_VERSION);
      const uiRes = await fetch(`${appInfo.url}/tools-v12.js`);
      assert.equal(uiRes.status, 200);

      // 2. Create & activate environment with UPSTREAM & API_KEY
      const envRes = await apiJson(appInfo.url, '/api/workspace/environments', {
        body: { name: 'Local Test', variables: { UPSTREAM: upstreamBase, API_KEY: 'secret-demo-token' } },
      });
      assert.equal(envRes.status, 201);
      const envId = (envRes.json.environment as { id: string }).id;
      await apiJson(appInfo.url, '/api/workspace/environments/active', { body: { id: envId } });

      // 3. Proxy with {{UPSTREAM}} interpolation + recordAsMock: true
      const proxyRes = await apiJson(appInfo.url, '/api/proxy', {
        body: {
          method: 'GET',
          url: '{{UPSTREAM}}/v1/orders',
          headers: { Authorization: 'Bearer {{API_KEY}}' },
          useEnvironment: true,
          recordAsMock: true,
        },
      });
      assert.equal(proxyRes.status, 200);
      assert.equal(proxyRes.json.status, 200);
      assert.equal(proxyRes.json.recordedMockPath, '/mock/v1/orders');

      // 4. Replay recorded mock offline!
      const replayRes = await fetch(`${appInfo.url}/mock/v1/orders`);
      assert.equal(replayRes.status, 200);
      const replayBody = (await replayRes.json()) as { orderId: string; status: string };
      assert.equal(replayBody.orderId, 'ord_77');

      // 5. Verify devanvil.json was written atomically to disk with recorded mock
      const diskRaw = await fs.readFile(wsFile, 'utf8');
      const diskJson = JSON.parse(diskRaw) as { mockRoutes: Array<{ path: string }> };
      assert.ok(diskJson.mockRoutes.some((m) => m.path === '/v1/orders'));

      // 6. Live SSE Stream Tester (TTFT + events)
      const sseRes = await apiJson(appInfo.url, '/api/proxy/sse', {
        body: { method: 'GET', url: '{{UPSTREAM}}/v1/stream', useEnvironment: true, maxEvents: 10, maxDurationMs: 2000 },
      });
      assert.equal(sseRes.status, 200);
      assert.equal(sseRes.json.eventCount, 3);
      assert.equal(typeof sseRes.json.ttfbMs, 'number');

      // 7. SSRF guard MUST block localhost SSE stream when allowPrivateProxy is false
      const blockedSse = await apiJson(lockedInfo.url, '/api/proxy/sse', {
        body: { method: 'GET', url: `${upstreamBase}/v1/stream` },
      });
      assert.equal(blockedSse.status, 400);

      // 8. Import Postman collection + mount live mock routes
      const importRes = await apiJson(appInfo.url, '/api/import/collection', {
        body: {
          format: 'auto',
          mountMocks: true,
          input: JSON.stringify({
            info: { name: 'Imported Suite', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
            item: [
              {
                name: 'Get Widget',
                request: { method: 'GET', url: { raw: 'https://api.acme.dev/widgets/9' } },
                response: [{ name: 'OK', code: 200, body: '{"widget":9,"ok":true}' }],
              },
            ],
          }),
        },
      });
      assert.equal(importRes.status, 201);
      assert.equal(importRes.json.mountedMocksCount, 1);

      const widgetRes = await fetch(`${appInfo.url}/mock/widgets/9`);
      assert.equal(widgetRes.status, 200);
      const widgetJson = (await widgetRes.json()) as { widget: number };
      assert.equal(widgetJson.widget, 9);
    } finally {
      await app.stop();
      await lockedApp.stop();
      await new Promise<void>((resolve) => upstream.close(() => resolve()));
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('CLI MCP stdio end-to-end handshake over newline-delimited JSON-RPC', async () => {
    const cliPath = path.resolve(process.cwd(), 'dist', 'cli.js');
    try {
      await fs.access(cliPath);
    } catch {
      return;
    }

    const child = spawn(process.execPath, [cliPath, 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const lines: string[] = [];
    let stderr = '';

    child.stderr.on('data', (d) => { stderr += String(d); });

    const done = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('MCP stdio timeout')), 5000);
      let buf = '';
      child.stdout.on('data', (chunk) => {
        buf += String(chunk);
        let idx = buf.indexOf('\n');
        while (idx !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (line) lines.push(line);
          if (lines.length >= 2) {
            clearTimeout(timer);
            resolve();
            return;
          }
          idx = buf.indexOf('\n');
        }
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
    child.stdin.end();

    await done;
    child.kill();

    assert.equal(stderr, '');
    const resp1 = JSON.parse(lines[0] ?? '{}') as { id: number; result: { serverInfo: { name: string } } };
    const resp2 = JSON.parse(lines[1] ?? '{}') as { id: number; result: { tools: unknown[] } };
    assert.equal(resp1.id, 1);
    assert.equal(resp1.result.serverInfo.name, 'devanvil');
    assert.equal(resp2.id, 2);
    assert.equal(resp2.result.tools.length, 16);
  });
});

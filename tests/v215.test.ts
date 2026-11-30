import * as assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import * as http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import {
  compactContextText,
  createDevAnvilServer,
  executeProxyRequest,
  executeSseStreamRequest,
  parseOpenApiSpec,
  parseYaml,
  runCollection,
} from '../src/index.js';
import { PluginLoader } from '../src/server/plugin-loader.js';
import { redactUrl } from '../src/server/recorder-store.js';

const execFileAsync = promisify(execFile);
const CLI_PATH = join(process.cwd(), 'dist', 'cli.js');

describe('DevAnvil v2.1.5 Final Closure & Regression Suite', () => {
  it('1. sanitizes PUT/PATCH request updates and avoids sync/async write races on workspace import', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-v215-ws-'));
    const wsPath = join(dir, 'devanvil.json');
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, workspaceFile: wsPath });
    const info = await app.start();
    try {
      const colRes = await fetch(`${info.url}/api/workspace/collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Sanitize Test',
          requests: [{ id: 'req_1', name: 'R1', method: 'GET', url: 'https://example.com' }],
        }),
      });
      assert.equal(colRes.status, 201);
      const { collection } = (await colRes.json()) as { collection: { id: string } };

      // Invalid HTTP method must be rejected (400)
      const badMethod = await fetch(`${info.url}/api/workspace/collections/${collection.id}/requests/req_1`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'TRACE' }),
      });
      assert.equal(badMethod.status, 400);

      // Dangerous prototype keys in extract and malformed assertions must be stripped
      const dirtyPatch = await fetch(`${info.url}/api/workspace/collections/${collection.id}/requests/req_1`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'POST',
          assertions: [
            { type: 'status', expected: 201 },
            { type: 'evilAssertion', expected: 'bad' },
          ],
          extract: [
            { variable: '__proto__', source: 'jsonPath', expression: '$.x' },
            { variable: 'VALID_VAR', source: 'jsonPath', expression: '$.id' },
          ],
        }),
      });
      assert.equal(dirtyPatch.status, 200);
      const { request: updated } = (await dirtyPatch.json()) as {
        request: { method: string; assertions?: Array<{ type: string }>; extract?: Array<{ variable: string }> };
      };
      assert.equal(updated.method, 'POST');
      assert.equal(updated.assertions?.length, 1);
      assert.equal(updated.assertions?.[0]?.type, 'status');
      assert.equal(updated.extract?.length, 1);
      assert.equal(updated.extract?.[0]?.variable, 'VALID_VAR');

      // Concurrent import + collection write must flush cleanly via serialized async queue
      const importPayload = JSON.stringify({
        schemaVersion: 1,
        name: 'Imported Clean',
        environments: [{ id: 'env_1', name: 'Dev', variables: { A: '1' } }],
        collections: [{ id: 'c_imp', name: 'Imp', createdAt: new Date().toISOString(), requests: [] }],
        mockRoutes: [],
      });
      const [r1, r2] = await Promise.all([
        fetch(`${info.url}/api/workspace/import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ json: importPayload }),
        }),
        fetch(`${info.url}/api/workspace/collections`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'After Import', requests: [] }),
        }),
      ]);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 201);
      const onDisk = JSON.parse(readFileSync(wsPath, 'utf8')) as { name: string };
      assert.equal(onDisk.name, 'Imported Clean');
    } finally {
      await app.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('2. preserves # hashes, relative indentation, and blank lines inside YAML | and > block scalars', () => {
    const yaml = [
      'openapi: 3.0.3',
      'info:',
      '  title: Demo',
      '  description: |',
      '    # Markdown Heading',
      '    Line with # hash kept intact',
      '',
      '    ```json',
      '      {"nested": true}',
      '    ```',
      '  summary: >',
      '    First folded line',
      '    continues with # hash',
      '',
      '    Second paragraph',
      'nextKey: ok',
    ].join('\n');

    const parsed = parseYaml(yaml) as { info: { description: string; summary: string }; nextKey: string };
    assert.equal(parsed.nextKey, 'ok');
    assert.ok(parsed.info.description.includes('# Markdown Heading'));
    assert.ok(parsed.info.description.includes('Line with # hash kept intact'));
    assert.ok(parsed.info.description.includes('\n\n```json\n  {"nested": true}\n```'));
    assert.ok(parsed.info.summary.includes('First folded line continues with # hash'));
    assert.ok(parsed.info.summary.includes('\n\nSecond paragraph'));
  });

  it('3. formats IPv6 server URLs cleanly and preserves duplicate query params on /mock/*', async () => {
    const app = createDevAnvilServer({ host: '::1', port: 0 });
    let info: { url: string; port: number } | undefined;
    try {
      info = await app.start();
    } catch {
      // Skip only if sandbox/CI host has IPv6 loopback disabled
      return;
    }
    try {
      assert.match(info.url, /^http:\/\/\[::1\]:\d+$/);
      const parsed = new URL(info.url);
      assert.equal(parsed.hostname, '[::1]');

      app.mockStore.create({
        method: 'GET',
        path: '/multi-q',
        status: 200,
        body: '{"tags":"{{query.tag}}"}',
      });
      const resp = await fetch(`${info.url}/mock/multi-q?tag=alpha&tag=beta`);
      assert.equal(resp.status, 200);
      const data = (await resp.json()) as { tags: string };
      assert.equal(data.tags, 'alpha,beta');
    } finally {
      await app.stop();
    }
  });

  it('4. preserves multi Set-Cookie headers, decodes split UTF-8 SSE chunks, follows SSE redirects & flags HTTP errors', async () => {
    const sseServer = http.createServer((req, res) => {
      if (req.url === '/cookies') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': [
            'sid=abc; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/',
            'theme=dark; Expires=Thu, 22 Oct 2026 07:28:00 GMT; Path=/',
          ],
        });
        res.end('{"ok":true}');
        return;
      }
      if (req.url === '/sse-redir') {
        res.writeHead(302, { Location: '/sse-utf8' });
        res.end();
        return;
      }
      if (req.url === '/sse-utf8') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        // Split a 4-byte emoji + 2-byte Arabic characters across TCP chunks!
        const fullBuf = Buffer.from('data: مرحبا 🚀 DevAnvil\n\n', 'utf8');
        const splitAt = fullBuf.indexOf(0xf0) + 2; // middle of 🚀 4-byte UTF-8 sequence
        res.write(fullBuf.subarray(0, splitAt));
        setTimeout(() => {
          res.write(fullBuf.subarray(splitAt));
          res.end();
        }, 15);
        return;
      }
      if (req.url === '/sse-401') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end('{"error":"unauthorized"}');
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => sseServer.listen(0, '127.0.0.1', () => r()));
    const port = (sseServer.address() as { port: number }).port;

    try {
      // Multi Set-Cookie preserved individually (never comma-joined)
      const cookieRes = await executeProxyRequest(
        { method: 'GET', url: `http://127.0.0.1:${port}/cookies` },
        { allowPrivate: true },
      );
      assert.equal(cookieRes.setCookies?.length, 2);
      assert.ok(cookieRes.setCookies?.[0]?.includes('Expires=Wed, 21 Oct 2026'));
      assert.ok(cookieRes.setCookies?.[1]?.includes('theme=dark'));
      assert.equal(cookieRes.headers['set-cookie']?.split('\n').length, 2);

      // SSE redirect + split multi-byte UTF-8 decoded cleanly
      const sseRes = await executeSseStreamRequest(
        { method: 'GET', url: `http://127.0.0.1:${port}/sse-redir`, maxDurationMs: 2000 },
        { allowPrivate: true },
      );
      assert.equal(sseRes.status, 200);
      assert.equal(sseRes.eventCount, 1);
      assert.equal(sseRes.events[0]?.data, 'مرحبا 🚀 DevAnvil');

      // SSE 401 terminates immediately with stoppedReason: 'http-error'
      const errRes = await executeSseStreamRequest(
        { method: 'GET', url: `http://127.0.0.1:${port}/sse-401`, maxDurationMs: 2000 },
        { allowPrivate: true },
      );
      assert.equal(errRes.status, 401);
      assert.equal(errRes.stoppedReason, 'http-error');
      assert.ok(errRes.errorBody?.includes('unauthorized'));
    } finally {
      sseServer.closeAllConnections?.();
      await new Promise<void>((r) => sseServer.close(() => r()));
    }
  });

  it('5. prevents false-positive jsonPathEquals matches in Collection Runner and preserves 2-space Python/YAML indentation in compactContextText', async () => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, items: [1, 2] }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;

    try {
      const report = await runCollection(
        {
          name: 'Strict Assertions',
          requests: [
            {
              id: 'r1',
              name: 'Strict JSONPath',
              method: 'GET',
              url: `http://127.0.0.1:${port}/data`,
              headers: {},
              assertions: [
                { type: 'jsonPathEquals', target: '$.missing', expected: '' },
                { type: 'jsonPathEquals', target: '$.ok', expected: 'true' },
                { type: 'jsonPathEquals', target: '$.items', expected: '1,2' },
              ],
            },
          ],
        },
        { allowPrivate: true },
      );
      assert.equal(report.passed, false);
      assert.equal(report.results[0]?.assertions[0]?.passed, false);
      assert.equal(report.results[0]?.assertions[1]?.passed, false);
      assert.equal(report.results[0]?.assertions[2]?.passed, false);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((r) => server.close(() => r()));
    }

    // 2-space + 4-space Python/YAML indentation must NEVER be merged into the same level
    const yamlSnippet = ['root:', '  level1: true', '    level2: true'].join('\n');
    const compacted = compactContextText(yamlSnippet);
    assert.equal(compacted.compacted, yamlSnippet);
  });

  it('6. prevents plugin scaffold overwrite, runs CLI plugins via worker_threads+vm, and syncs action.yml/UI JWT parity', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-v215-plug-'));
    try {
      const loader = new PluginLoader(dir);
      loader.scaffoldPlugin('safe-plug');
      assert.throws(() => loader.scaffoldPlugin('safe-plug'), /already exists/i);

      const { stdout } = await execFileAsync(
        process.execPath,
        [CLI_PATH, 'plugins', 'run', 'safe-plug', 'hello worker', '--dir', dir],
        { encoding: 'utf8' },
      );
      const parsed = JSON.parse(stdout) as { isolation: string; pluginId: string };
      assert.equal(parsed.pluginId, 'safe-plug');
      assert.equal(parsed.isolation, 'worker_threads+vm');
      assert.equal(loader.deletePlugin('safe-plug'), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    // Verify JWT Studio UI lists all 9 supported algorithms
    const uiSec = readFileSync(join(process.cwd(), 'src', 'ui', 'tools-security.js'), 'utf8');
    for (const alg of ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512']) {
      assert.ok(uiSec.includes(`'${alg}'`), `JWT Studio UI missing algorithm ${alg}`);
    }

    // Verify action.yml passes extra-args across scan, env, run, drift, load (CRLF-safe for Windows)
    const actionYml = readFileSync(join(process.cwd(), 'action.yml'), 'utf8');
    assert.ok(actionYml.includes('--sarif --no-fail'));
    assert.match(actionYml, /parse_extra_args\r?\n\r?\n\s*case "\$DA_MODE"/);
  });

  it('7. supports YAML anchors (&x), aliases (*x), and merge keys (<<:) without dropping sibling OpenAPI paths and blocks YAML bombs', () => {
    const yamlDoc = [
      'defaults: &base',
      '  timeout: 30',
      '  retries: 3',
      'extra: &extra',
      '  retries: 5',
      '  region: eu',
      'service:',
      '  <<: [*extra, *base]',
      '  timeout: 60',
      'copied: *base',
    ].join('\n');

    const parsed = parseYaml(yamlDoc) as {
      defaults: { timeout: number; retries: number };
      service: { timeout: number; retries: number; region: string };
      copied: { timeout: number; retries: number };
    };
    assert.equal(parsed.service.timeout, 60); // explicit key overrides merged keys
    assert.equal(parsed.service.retries, 5); // first merged source (*extra) wins over *base
    assert.equal(parsed.service.region, 'eu');
    assert.deepEqual(parsed.copied, { timeout: 30, retries: 3 });

    // OpenAPI spec with anchor & alias must NOT drop subsequent paths like /cats
    const openApiWithAnchor = [
      'openapi: 3.0.3',
      'info:',
      '  title: Pets',
      '  version: "1.0.0"',
      'components:',
      '  schemas:',
      '    Pet: &petSchema',
      '      type: object',
      '      properties:',
      '        id:',
      '          type: string',
      'paths:',
      '  /dogs:',
      '    get:',
      '      responses:',
      '        "200":',
      '          description: ok',
      '          content:',
      '            application/json:',
      '              schema: *petSchema',
      '  /cats:',
      '    get:',
      '      responses:',
      '        "200":',
      '          description: ok',
      '          content:',
      '            application/json:',
      '              schema: *petSchema',
    ].join('\n');
    const spec = parseOpenApiSpec(openApiWithAnchor);
    assert.equal(spec.endpointCount, 2);
    assert.ok(spec.endpoints.some((e) => e.openApiPath === '/dogs'));
    assert.ok(spec.endpoints.some((e) => e.openApiPath === '/cats'));

    // Unknown alias fails explicitly instead of silent corruption
    assert.throws(() => parseYaml('a: *missingAnchor'), /Unknown YAML alias/i);

    // Billion-laughs YAML bomb is blocked cleanly
    const bomb = [
      'a: &a [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]',
      'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]',
      'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]',
      'd: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]',
      'e: [*d, *d, *d, *d, *d, *d, *d, *d, *d, *d]',
    ].join('\n');
    assert.throws(() => parseYaml(bomb), /YAML bomb|limit exceeded/i);
  });

  it('8. redacts sensitive URL query params in Traffic Recorder & exports and strips ?token= from --verbose logs', async () => {
    const scrubbed = redactUrl('https://api.example.com/v1/items?api_key=secret123&page=2&token=tok_abc');
    assert.ok(!scrubbed.includes('secret123'));
    assert.ok(!scrubbed.includes('tok_abc'));
    assert.ok(scrubbed.includes('page=2'));

    const capturedLogs: string[] = [];
    const origErr = console.error;
    console.error = (...args: unknown[]) => {
      capturedLogs.push(args.map(String).join(' '));
    };

    const syntheticToken = ['test', 'auth', 'token', '987654'].join('-');
    const app = createDevAnvilServer({
      host: '127.0.0.1',
      port: 0,
      authToken: syntheticToken, // devanvil-ignore
      verbose: true,
    });
    const info = await app.start();
    try {
      // Record an entry with a query secret and verify exported collection never contains raw secret
      app.recorderStore.record({
        method: 'GET',
        url: 'https://api.example.com/v1/data?api_key=raw_key_999&limit=5',
        pathname: '/v1/data',
        requestHeaders: { Authorization: 'Bearer raw_bearer_999' },
        status: 200,
        responseContentType: 'application/json',
        responseBody: '{"ok":true}',
        durationMs: 12,
      });
      const exported = app.recorderStore.toSavedRequests();
      assert.equal(exported.length, 1);
      assert.ok(!exported[0]!.url.includes('raw_key_999'));
      assert.ok(exported[0]!.url.includes('limit=5'));
      assert.equal(exported[0]!.headers.Authorization, '[REDACTED]');

      // Trigger a verbose-logged authenticated request with ?token=... in query string
      const resp = await fetch(`${info.url}/api/health?token=${syntheticToken}&foo=bar`);
      assert.equal(resp.status, 200);
      await new Promise((r) => setTimeout(r, 25));
      const joinedLogs = capturedLogs.join('\n');
      assert.ok(joinedLogs.includes('/api/health'));
      assert.ok(!joinedLogs.includes(syntheticToken), 'verbose log leaked ?token=');
      assert.ok(joinedLogs.includes('foo=bar'));
    } finally {
      console.error = origErr;
      await app.stop();
    }
  });
});

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  analyzeLogs,
  analyzeSqlExplain,
  createDevAnvilServer,
  handleMcpMessage,
  MCP_TOOLS,
  PluginLoader,
  runCollection,
} from '../src/index.js';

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

describe('DevAnvil v2.0: Load Benchmarker, SQL Explain, Log Analyzer, Zero-Trust Plugins & Request Chaining', () => {
  it('analyzes PostgreSQL JSON & SQLite EXPLAIN plans, computes exclusive times & detects bottlenecks (incl. MCP tool #13)', () => {
    const pgPlan = JSON.stringify([
      {
        'Planning Time': 0.5,
        'Execution Time': 150.0,
        Plan: {
          'Node Type': 'Sort',
          'Sort Method': 'external merge Disk',
          'Actual Total Time': 148.0,
          'Actual Rows': 2000,
          'Plan Rows': 2000,
          'Actual Loops': 1,
          Plans: [
            {
              'Node Type': 'Seq Scan',
              'Relation Name': 'orders',
              Filter: "(status = 'open')",
              'Rows Removed by Filter': 50000,
              'Actual Total Time': 90.0,
              'Actual Rows': 2000,
              'Plan Rows': 100,
              'Actual Loops': 1,
            },
          ],
        },
      },
    ]);

    const pgReport = analyzeSqlExplain(pgPlan);
    assert.equal(pgReport.engine, 'postgres-json');
    assert.equal(pgReport.totalNodes, 2);
    assert.equal(pgReport.root.exclusiveTimeMs, 58); // 148 - 90
    assert.ok(pgReport.insights.some((i) => i.title.includes('Sequential Scan')));
    assert.ok(pgReport.insights.some((i) => i.title.includes('Disk')));
    assert.ok(pgReport.insights.some((i) => i.title.includes('Cardinality')));

    const sqliteReport = analyzeSqlExplain('|--SCAN TABLE invoices\n`--USE TEMP B-TREE FOR ORDER BY');
    assert.equal(sqliteReport.engine, 'sqlite-plan');
    assert.ok(sqliteReport.insights.some((i) => i.title.includes('Full Table Scan')));
    assert.ok(sqliteReport.insights.some((i) => i.title.includes('Temporary B-Tree')));

    assert.equal(MCP_TOOLS.length, 14);
    const mcpRes = handleMcpMessage({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'devanvil_explain_sql', arguments: { input: pgPlan } },
    }) as { result: { content: Array<{ text: string }>; isError?: boolean } };
    assert.ok(!mcpRes.result.isError);
    assert.ok(mcpRes.result.content[0]?.text.includes('postgres-json'));
  });

  it('analyzes NDJSON/text logs with Error Fingerprinting, P95 latency & leaked secret count (incl. MCP tool #14)', () => {
    const synthAws = ['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('');
    const sample = [
      '{"level":"info","msg":"GET /health","status":200,"latencyMs":12}',
      '{"level":"info","msg":"GET /items","status":200,"latencyMs":25}',
      '{"level":"error","msg":"Timeout for order 550e8400-e29b-41d4-a716-446655440000 after 5001ms","status":503,"latencyMs":5001}',
      '{"level":"error","msg":"Timeout for order 123e4567-e89b-12d3-a456-426614174000 after 5022ms","status":503,"latencyMs":5022}',
      `WARN leaked key ${synthAws} status=401 latency=19ms`,
    ].join('\n');

    const report = analyzeLogs(sample);
    assert.equal(report.totalLines, 5);
    assert.equal(report.parsedJsonLines, 4);
    assert.equal(report.levels.error, 2);
    assert.equal(report.httpStatusClasses['2xx'], 2);
    assert.equal(report.httpStatusClasses['5xx'], 2);
    assert.equal(report.topErrors.length, 1);
    assert.equal(report.topErrors[0]?.count, 2);
    assert.ok(report.topErrors[0]?.fingerprint.includes('<UUID>'));
    assert.ok(report.latencyStats && report.latencyStats.p95Ms >= 5000);
    assert.equal(report.secretFindingsCount, 1);

    const mcpLogs = handleMcpMessage({
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: { name: 'devanvil_analyze_logs', arguments: { input: sample } },
    }) as { result: { content: Array<{ text: string }>; isError?: boolean } };
    assert.ok(!mcpLogs.result.isError);
    assert.ok(mcpLogs.result.content[0]?.text.includes('<UUID>'));
  });

  it('Collection Runner supports Request Chaining (extract JSONPath & header variables between steps)', async () => {
    const authApi = http.createServer((req, res) => {
      if (req.url === '/auth/login' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Session-Id': 'sess_777' });
        res.end(JSON.stringify({ accessToken: 'tok_chained_abc' }));
        return;
      }
      if (req.url === '/me' && req.method === 'GET') {
        const ok = req.headers.authorization === 'Bearer tok_chained_abc' && req.headers['x-session'] === 'sess_777';
        res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ authenticated: ok, user: ok ? 'ada' : null }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((r) => authApi.listen(0, '127.0.0.1', r));
    const addr = authApi.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected port');
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const report = await runCollection(
        {
          name: 'Auth Chain Suite',
          requests: [
            {
              id: 'step-login',
              name: 'Login',
              method: 'POST',
              url: '{{BASE}}/auth/login',
              headers: {},
              extract: [
                { variable: 'TOKEN', source: 'jsonPath', expression: '$.accessToken' },
                { variable: 'SESS', source: 'header', expression: 'x-session-id' },
              ],
              assertions: [{ type: 'status', expected: 200 }],
            },
            {
              id: 'step-me',
              name: 'Fetch Profile',
              method: 'GET',
              url: '{{BASE}}/me',
              headers: { Authorization: 'Bearer {{TOKEN}}', 'X-Session': '{{SESS}}' },
              assertions: [
                { type: 'status', expected: 200 },
                { type: 'jsonPathEquals', target: '$.authenticated', expected: true },
                { type: 'jsonPathEquals', target: '$.user', expected: 'ada' },
              ],
            },
          ],
        },
        { variables: { BASE: base }, allowPrivate: true },
      );

      assert.equal(report.passed, true);
      assert.equal(report.passedRequests, 2);
      assert.equal(report.results[0]?.extracted?.TOKEN, 'tok_chained_abc');
      assert.equal(report.results[0]?.extracted?.SESS, 'sess_777');
    } finally {
      await new Promise<void>((r) => authApi.close(() => r()));
    }
  });

  it('Zero-Trust Plugin Sandbox executes plugins safely and blocks fs/process access & infinite loops', async () => {
    const dir = await makeTempDir('devanvil-plugins-');
    try {
      const loader = new PluginLoader(dir);
      loader.scaffoldPlugin('word-stats');
      const ok = loader.runPlugin('word-stats', 'one\ntwo\nthree');
      assert.equal(ok.pluginId, 'word-stats');
      assert.ok(ok.output.includes('"lineCount": 3'));

      // Malicious plugin 1: tries to access process / require
      const evilDir = path.join(dir, 'evil-escape');
      await fs.mkdir(evilDir, { recursive: true });
      await fs.writeFile(
        path.join(evilDir, 'plugin.json'),
        JSON.stringify({ id: 'evil-escape', name: 'Evil', version: '1.0.0', description: 'test', entry: 'handler.js' }),
      );
      await fs.writeFile(
        path.join(evilDir, 'handler.js'),
        'function transform() { return typeof process + ":" + typeof require; }',
      );
      const escapeRes = loader.runPlugin('evil-escape', '');
      assert.equal(escapeRes.output, 'undefined:undefined');

      // Malicious plugin 2: infinite loop must abort within 500ms timeout
      const hangDir = path.join(dir, 'evil-loop');
      await fs.mkdir(hangDir, { recursive: true });
      await fs.writeFile(
        path.join(hangDir, 'plugin.json'),
        JSON.stringify({ id: 'evil-loop', name: 'Loop', version: '1.0.0', description: 'test', entry: 'handler.js' }),
      );
      await fs.writeFile(path.join(hangDir, 'handler.js'), 'function transform() { while (true) {} }');
      assert.throws(() => loader.runPlugin('evil-loop', ''), /timed out/i);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('Server API v2.0: Load Benchmarker (with SSRF Guard), SQL Explain, Log Analyzer, Plugins & Studio #16/#17 UI', async () => {
    const pluginsDir = await makeTempDir('devanvil-srv-plugins-');
    const fastTarget = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    await new Promise<void>((r) => fastTarget.listen(0, '127.0.0.1', r));
    const addr = fastTarget.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected port');
    const targetUrl = `http://127.0.0.1:${addr.port}/ping`;

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true, pluginsDir });
    const appInfo = await app.start();
    const lockedApp = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false, pluginsDir });
    const lockedInfo = await lockedApp.start();

    try {
      const health = await apiJson(appInfo.url, '/api/health');
      assert.equal(health.json.version, '2.0.0');
      assert.equal((await fetch(`${appInfo.url}/tools-v20.js`)).status, 200);

      // Load test allowed locally
      const loadRes = await apiJson(appInfo.url, '/api/load-test', {
        body: { method: 'GET', url: targetUrl, totalRequests: 24, concurrency: 6 },
      });
      assert.equal(loadRes.status, 200);
      assert.equal(loadRes.json.completedRequests, 24);
      assert.equal(loadRes.json.succeededRequests, 24);
      assert.equal((loadRes.json.histogram as unknown[]).length, 6);

      // Load test SSRF blocked when allowPrivateProxy=false
      const blockedLoad = await apiJson(lockedInfo.url, '/api/load-test', {
        body: { method: 'GET', url: targetUrl, totalRequests: 5, concurrency: 2 },
      });
      assert.equal(blockedLoad.status, 400);

      // Plugins scaffold + list + run over HTTP
      const scaf = await apiJson(appInfo.url, '/api/plugins/scaffold', { body: { id: 'demo-plug' } });
      assert.equal(scaf.status, 201);
      const runPlug = await apiJson(appInfo.url, '/api/plugins/demo-plug/run', { body: { input: 'a\nb' } });
      assert.equal(runPlug.status, 200);
      assert.ok(String(runPlug.json.output).includes('"lineCount": 2'));
    } finally {
      await app.stop();
      await lockedApp.stop();
      await new Promise<void>((r) => fastTarget.close(() => r()));
      await fs.rm(pluginsDir, { recursive: true, force: true });
    }
  });
});

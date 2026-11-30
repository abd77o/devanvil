import * as assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import {
  analyzeLogs,
  DEVANVIL_VERSION,
  analyzeSqlExplain,
  createDevAnvilServer,
  handleMcpMessage,
  MCP_TOOLS,
  PluginLoader,
  runCollection,
} from '../src/index.js';

const CLI_PATH = path.resolve(process.cwd(), 'dist', 'cli.js');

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

describe('DevAnvil v2.0: Load Benchmarker, SQL Explain, Log Analyzer, Hardened Worker Plugins & Request Chaining', () => {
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
    assert.equal(pgReport.root.exclusiveTimeMs, 58);
    assert.ok(pgReport.insights.some((i) => i.title.includes('Sequential Scan')));
    assert.ok(pgReport.insights.some((i) => i.title.includes('Disk')));
    assert.ok(pgReport.insights.some((i) => i.title.includes('Cardinality')));

    const sqliteReport = analyzeSqlExplain('|--SCAN TABLE invoices\n`--USE TEMP B-TREE FOR ORDER BY');
    assert.equal(sqliteReport.engine, 'sqlite-plan');
    assert.ok(sqliteReport.insights.some((i) => i.title.includes('Full Table Scan')));
    assert.ok(sqliteReport.insights.some((i) => i.title.includes('Temporary B-Tree')));

    assert.equal(MCP_TOOLS.length, 16);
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
    assert.ok(report.topErrors[0]?.fingerprint.includes('<N>ms'));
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

  it('Hardened Worker+VM Plugin Sandbox blocks constructor.constructor escapes, eval, process/require & infinite loops', async () => {
    const dir = await makeTempDir('devanvil-plugins-');
    try {
      const loader = new PluginLoader(dir);
      loader.scaffoldPlugin('word-stats');

      const syncRes = loader.runPlugin('word-stats', 'one\ntwo\nthree');
      assert.equal(syncRes.pluginId, 'word-stats');
      assert.equal(syncRes.isolation, 'vm');
      assert.ok(syncRes.output.includes('"lineCount": 3'));

      const asyncRes = await loader.runPluginAsync('word-stats', 'one\ntwo\nthree');
      assert.equal(asyncRes.isolation, 'worker_threads+vm');
      assert.ok(asyncRes.output.includes('"lineCount": 3'));

      // Adversarial 1: classic host prototype / constructor.constructor sandbox escape via options
      const escapeDir = path.join(dir, 'evil-ctor');
      await fs.mkdir(escapeDir, { recursive: true });
      await fs.writeFile(
        path.join(escapeDir, 'plugin.json'),
        JSON.stringify({ id: 'evil-ctor', name: 'Evil Ctor', version: '1.0.0', description: 'test', entry: 'handler.js' }),
      );
      await fs.writeFile(
        path.join(escapeDir, 'handler.js'),
        "function transform(input, options) { const F = options.constructor.constructor; return F('return process.env')(); }",
      );
      assert.throws(() => loader.runPlugin('evil-ctor', '', { probe: 1 }), /Code generation from strings disallowed|EvalError/i);
      await assert.rejects(
        () => loader.runPluginAsync('evil-ctor', '', { probe: 1 }),
        /Code generation from strings disallowed|EvalError/i,
      );

      // Adversarial 2: typeof process / require must both be undefined
      const probeDir = path.join(dir, 'evil-env');
      await fs.mkdir(probeDir, { recursive: true });
      await fs.writeFile(
        path.join(probeDir, 'plugin.json'),
        JSON.stringify({ id: 'evil-env', name: 'Evil Env', version: '1.0.0', description: 'test', entry: 'handler.js' }),
      );
      await fs.writeFile(
        path.join(probeDir, 'handler.js'),
        'function transform() { return typeof process + ":" + typeof require; }',
      );
      assert.equal((await loader.runPluginAsync('evil-env', '')).output, 'undefined:undefined');

      // Adversarial 3: infinite loop aborts cleanly in both sync VM & async Worker
      const hangDir = path.join(dir, 'evil-loop');
      await fs.mkdir(hangDir, { recursive: true });
      await fs.writeFile(
        path.join(hangDir, 'plugin.json'),
        JSON.stringify({ id: 'evil-loop', name: 'Loop', version: '1.0.0', description: 'test', entry: 'handler.js' }),
      );
      await fs.writeFile(path.join(hangDir, 'handler.js'), 'function transform() { while (true) {} }');
      assert.throws(() => loader.runPlugin('evil-loop', ''), /timed out/i);
      await assert.rejects(() => loader.runPluginAsync('evil-loop', '', {}, 250), /timed out/i);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('Server API v2.0: Load Benchmarker (SSRF Guard), Non-Blocking Worker Plugins CRUD, Request Rules PUT & Studio UI', async () => {
    const pluginsDir = await makeTempDir('devanvil-srv-plugins-');
    const fastTarget = http.createServer((req, res) => {
      if (req.url === '/token') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ tok: 'chained_via_ui_put' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, gotAuth: req.headers.authorization || null }));
    });
    await new Promise<void>((r) => fastTarget.listen(0, '127.0.0.1', r));
    const addr = fastTarget.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected port');
    const baseTarget = `http://127.0.0.1:${addr.port}`;

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true, pluginsDir });
    const appInfo = await app.start();
    const lockedApp = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false, pluginsDir });
    const lockedInfo = await lockedApp.start();

    try {
      const health = await apiJson(appInfo.url, '/api/health');
      assert.equal(health.json.version, DEVANVIL_VERSION);
      assert.equal((await fetch(`${appInfo.url}/tools-v20.js`)).status, 200);

      // 1. Load test allowed locally + SSRF blocked when allowPrivateProxy=false
      const loadRes = await apiJson(appInfo.url, '/api/load-test', {
        body: { method: 'GET', url: `${baseTarget}/ping`, totalRequests: 24, concurrency: 6 },
      });
      assert.equal(loadRes.status, 200);
      assert.equal(loadRes.json.completedRequests, 24);
      assert.equal(loadRes.json.succeededRequests, 24);
      assert.equal((loadRes.json.histogram as unknown[]).length, 6);

      const blockedLoad = await apiJson(lockedInfo.url, '/api/load-test', {
        body: { method: 'GET', url: `${baseTarget}/ping`, totalRequests: 5, concurrency: 2 },
      });
      assert.equal(blockedLoad.status, 400);

      // 2. Plugin CRUD over HTTP (scaffold -> read source -> edit source -> run in Worker -> delete)
      const scaf = await apiJson(appInfo.url, '/api/plugins/scaffold', { body: { id: 'demo-plug' } });
      assert.equal(scaf.status, 201);
      const srcGet = await apiJson(appInfo.url, '/api/plugins/demo-plug/source');
      assert.equal(srcGet.status, 200);
      assert.ok(String(srcGet.json.code).includes('function transform'));

      const srcPut = await apiJson(appInfo.url, '/api/plugins/demo-plug/source', {
        method: 'PUT',
        body: { code: 'function transform(input) { return "UPPER:" + String(input).toUpperCase(); }' },
      });
      assert.equal(srcPut.status, 200);

      const runPlug = await apiJson(appInfo.url, '/api/plugins/demo-plug/run', { body: { input: 'anvil' } });
      assert.equal(runPlug.status, 200);
      assert.equal(runPlug.json.output, 'UPPER:ANVIL');
      assert.equal(runPlug.json.isolation, 'worker_threads+vm');

      // 3. Non-blocking Worker guarantee: runaway plugin does NOT stall concurrent /api/health
      await apiJson(appInfo.url, '/api/plugins/scaffold', { body: { id: 'hang-plug' } });
      await apiJson(appInfo.url, '/api/plugins/hang-plug/source', {
        method: 'PUT',
        body: { code: 'function transform() { while (true) {} }' },
      });
      const hangPromise = apiJson(appInfo.url, '/api/plugins/hang-plug/run', { body: { input: '', timeoutMs: 250 } });
      const tHealth = performance.now();
      const concurrentHealth = await apiJson(appInfo.url, '/api/health');
      const healthLatency = performance.now() - tHealth;
      assert.equal(concurrentHealth.status, 200);
      assert.ok(healthLatency < 200, `Expected non-blocking /api/health (<200ms), got ${healthLatency}ms`);
      const hangRes = await hangPromise;
      assert.equal(hangRes.status, 400);

      // Delete plugin cleanly
      const delPlug = await apiJson(appInfo.url, '/api/plugins/demo-plug', { method: 'DELETE' });
      assert.equal(delPlug.status, 200);
      assert.equal(delPlug.json.deleted, true);

      // 4. Visual Request Chaining & Assertions CRUD over HTTP + Collection Runner
      const colCreate = await apiJson(appInfo.url, '/api/workspace/collections', {
        body: {
          name: 'Chained API Suite',
          requests: [
            { id: 'r1', name: 'Get Token', method: 'GET', url: `${baseTarget}/token`, headers: {} },
            { id: 'r2', name: 'Use Token', method: 'GET', url: `${baseTarget}/check`, headers: { Authorization: 'Bearer {{TOK}}' } },
          ],
        },
      });
      assert.equal(colCreate.status, 201);
      const colId = (colCreate.json.collection as { id: string }).id;

      const putRules1 = await apiJson(appInfo.url, `/api/workspace/collections/${colId}/requests/r1`, {
        method: 'PUT',
        body: {
          assertions: [{ type: 'status', expected: 200 }],
          extract: [{ variable: 'TOK', source: 'jsonPath', expression: '$.tok' }],
        },
      });
      assert.equal(putRules1.status, 200);

      const putRules2 = await apiJson(appInfo.url, `/api/workspace/collections/${colId}/requests/r2`, {
        method: 'PUT',
        body: {
          assertions: [{ type: 'jsonPathEquals', target: '$.gotAuth', expected: 'Bearer chained_via_ui_put' }],
        },
      });
      assert.equal(putRules2.status, 200);

      const runCol = await apiJson(appInfo.url, '/api/workspace/run', { body: { collectionId: colId, includeJunit: true } });
      assert.equal(runCol.status, 200);
      assert.equal((runCol.json.report as { passed: boolean }).passed, true);
      assert.ok(String(runCol.json.junitXml).includes('<testsuite'));
    } finally {
      await app.stop();
      await lockedApp.stop();
      await new Promise<void>((r) => fastTarget.close(() => r()));
      await fs.rm(pluginsDir, { recursive: true, force: true });
    }
  });

  it('CLI v2.0 E2E: explain, logs, plugins (scaffold/list/run) and load commands', async () => {
    const pluginsDir = await makeTempDir('devanvil-cli-plugs-');
    const localSrv = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    await new Promise<void>((r) => localSrv.listen(0, '127.0.0.1', r));
    const addr = localSrv.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected port');

    try {
      const explainOut = execFileSync(process.execPath, [CLI_PATH, 'explain'], {
        input: '|--SCAN TABLE orders\n`--USE TEMP B-TREE FOR ORDER BY\n',
        encoding: 'utf8',
      });
      const explainJson = JSON.parse(explainOut) as { engine: string; insights: unknown[] };
      assert.equal(explainJson.engine, 'sqlite-plan');
      assert.ok(explainJson.insights.length >= 2);

      const logsOut = execFileSync(process.execPath, [CLI_PATH, 'logs'], {
        input: '{"level":"error","msg":"Failed id 550e8400-e29b-41d4-a716-446655440000 in 42ms","latencyMs":42}\n',
        encoding: 'utf8',
      });
      const logsJson = JSON.parse(logsOut) as { topErrors: Array<{ fingerprint: string }> };
      assert.equal(logsJson.topErrors[0]?.fingerprint, 'Failed id <UUID> in <N>ms');

      execFileSync(process.execPath, [CLI_PATH, 'plugins', 'scaffold', 'cli-demo', '--dir', pluginsDir], { encoding: 'utf8' });
      const listOut = execFileSync(process.execPath, [CLI_PATH, 'plugins', 'list', '--dir', pluginsDir], { encoding: 'utf8' });
      assert.ok(listOut.includes('cli-demo'));

      const runPlugOut = execFileSync(process.execPath, [CLI_PATH, 'plugins', 'run', 'cli-demo', '--dir', pluginsDir], {
        input: 'hello\nworld',
        encoding: 'utf8',
      });
      const runPlugRes = JSON.parse(runPlugOut) as { pluginId: string; output: string };
      assert.equal(runPlugRes.pluginId, 'cli-demo');
      assert.equal((JSON.parse(runPlugRes.output) as { lineCount: number }).lineCount, 2);

      const { stdout: loadOut } = await execFileAsync(
        process.execPath,
        [CLI_PATH, 'load', `http://127.0.0.1:${addr.port}/ping`, '-c', '4', '-n', '12', '--allow-private'],
        { encoding: 'utf8' },
      );
      const loadJson = JSON.parse(loadOut) as { completedRequests: number; succeededRequests: number };
      assert.equal(loadJson.completedRequests, 12);
      assert.equal(loadJson.succeededRequests, 12);
    } finally {
      await new Promise<void>((r) => localSrv.close(() => r()));
      await fs.rm(pluginsDir, { recursive: true, force: true });
    }
  });
});

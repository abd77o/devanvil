import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import * as tls from 'node:tls';
import {
  createDevAnvilServer,
  formatRunReportAsJunitXml,
  handleMcpMessage,
  inspectPemCertificates,
  inspectRemoteTls,
  interpolateEnvString,
  MCP_TOOLS,
  runCollection,
  scanDirectory,
  scanGitStaged,
  scanSecrets,
  WorkspaceStore,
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

describe('DevAnvil v1.3: Gap Fixes + Collection Runner + TLS/X.509 + WebSocket + GraphQL', () => {
  it('reduces secret-scan false positives on charset alphabets, honors devanvil-ignore & .devanvilignore, and scans Git staged blobs', async () => {
    // 1. NanoID / Base64 sequential alphabet must NOT trigger HIGH_ENTROPY_TOKEN false positive
    const alphabetCode = 'const NANOID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-";\n';
    assert.equal(scanSecrets(alphabetCode).totalFindings, 0);

    // 2. Inline devanvil-ignore and devanvil-ignore-next-line suppression
    const synthAws = ['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('');
    const suppressedSample = [
      `const ok1 = "${synthAws}"; // devanvil-ignore`,
      '// devanvil-ignore-next-line',
      `const ok2 = "${synthAws}";`,
      `const realLeak = "${synthAws}";`,
    ].join('\n');
    const scanRes = scanSecrets(suppressedSample);
    assert.equal(scanRes.totalFindings, 1);
    assert.equal(scanRes.findings[0]?.line, 4);

    // 3. .devanvilignore + scanGitStaged (only scans git index blobs!)
    const dir = await makeTempDir('devanvil-git-');
    try {
      execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
      await fs.writeFile(path.join(dir, '.devanvilignore'), 'fixtures/**\n', 'utf8');
      await fs.mkdir(path.join(dir, 'fixtures'), { recursive: true });
      await fs.writeFile(path.join(dir, 'fixtures', 'dummy.txt'), `AWS=${synthAws}\n`, 'utf8');
      await fs.writeFile(path.join(dir, 'staged-leak.ts'), `export const k = "${synthAws}";\n`, 'utf8');
      await fs.writeFile(path.join(dir, 'unstaged-leak.ts'), `export const u = "${synthAws}";\n`, 'utf8');

      // Directory scan ignores fixtures/** via .devanvilignore
      const dirReport = scanDirectory(dir);
      assert.equal(dirReport.findings.some((f) => f.file.startsWith('fixtures/')), false);
      assert.equal(dirReport.totalFindings, 2);

      // Stage only staged-leak.ts and fixtures/dummy.txt
      execFileSync('git', ['add', 'staged-leak.ts', 'fixtures/dummy.txt'], { cwd: dir });
      const stagedReport = scanGitStaged(dir);
      assert.equal(stagedReport.totalFindings, 1);
      assert.equal(stagedReport.findings[0]?.file, 'staged-leak.ts');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('Workspace Security: {{env.VAR}}, gitignored devanvil.local.json overrides, secret audit & AES-256-GCM .anvil bundles', async () => {
    // {{env.VAR}} interpolation
    const out = interpolateEnvString(
      '{{BASE}}/items?auth={{env.MY_API_SECRET}}&missing={{env.NO_SUCH_VAR}}',
      { BASE: 'https://api.dev' },
      { processEnv: { MY_API_SECRET: 'runtime-only-val' } },
    );
    assert.equal(out, 'https://api.dev/items?auth=runtime-only-val&missing={{env.NO_SUCH_VAR}}');

    const dir = await makeTempDir('devanvil-secws-');
    const wsPath = path.join(dir, 'devanvil.json');
    const localPath = path.join(dir, 'devanvil.local.json');
    try {
      const synthAws = ['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('');
      await fs.writeFile(
        localPath,
        JSON.stringify({ environments: { 'Local Dev': { LOCAL_SECRET: 'from-local-override' } } }),
        'utf8',
      );

      const store = new WorkspaceStore(wsPath);
      assert.equal(store.getLocalOverridesPath(), localPath);
      assert.equal(store.getActiveEnvironment()?.variables.LOCAL_SECRET, 'from-local-override');

      // Add a plaintext secret to workspace -> audit must catch it!
      store.upsertEnvironment({ name: 'LeakyEnv', variables: { AWS_KEY: synthAws, SAFE_TOKEN: '{{env.SAFE_TOKEN}}' } });
      const warnings = store.auditWorkspaceSecrets();
      assert.ok(warnings.some((w) => w.location === 'LeakyEnv.AWS_KEY'));
      assert.equal(warnings.some((w) => w.location === 'LeakyEnv.SAFE_TOKEN'), false);

      // Verify local override was NEVER persisted to devanvil.json
      const diskText = await fs.readFile(wsPath, 'utf8');
      assert.equal(diskText.includes('from-local-override'), false);

      // Encrypted .anvil bundle round-trip
      const bundle = store.exportEncryptedBundle('strong-pass-123');
      assert.equal(bundle.format, 'devanvil-encrypted-workspace');
      assert.equal(bundle.cipher, 'AES-256-GCM');

      const store2 = new WorkspaceStore();
      assert.throws(() => store2.importEncryptedBundle(JSON.stringify(bundle), 'wrong-pass-999'));
      const restored = store2.importEncryptedBundle(JSON.stringify(bundle), 'strong-pass-123');
      assert.ok(restored.environments.some((e) => e.name === 'LeakyEnv'));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('Collection Runner executes declarative assertions and generates JUnit XML', async () => {
    const target = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Engine': 'DevAnvil-Test' });
        res.end(JSON.stringify({ ok: true, count: 42, service: { name: 'anvil' } }));
        return;
      }
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'boom' }));
    });
    await new Promise<void>((r) => target.listen(0, '127.0.0.1', r));
    const addr = target.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const report = await runCollection(
        {
          name: 'Smoke Suite',
          requests: [
            {
              id: 'r1',
              name: 'Health OK',
              method: 'GET',
              url: '{{BASE}}/ok',
              headers: { 'X-Token': '{{env.RUNNER_TOK}}' },
              assertions: [
                { type: 'status', expected: 200 },
                { type: 'maxLatencyMs', expected: 2000 },
                { type: 'headerContains', target: 'x-engine', expected: 'DevAnvil' },
                { type: 'bodyContains', expected: '"anvil"' },
                { type: 'jsonPathEquals', target: '$.count', expected: 42 },
              ],
            },
            {
              id: 'r2',
              name: 'Expected Fail',
              method: 'GET',
              url: '{{BASE}}/fail',
              headers: {},
              assertions: [{ type: 'status', expected: 200 }],
            },
          ],
        },
        {
          environmentName: 'CI',
          variables: { BASE: base },
          processEnv: { RUNNER_TOK: 'tok123' },
          allowPrivate: true,
        },
      );

      assert.equal(report.totalRequests, 2);
      assert.equal(report.passedRequests, 1);
      assert.equal(report.failedRequests, 1);
      assert.equal(report.passed, false);
      assert.equal(report.results[0]?.passed, true);
      assert.equal(report.results[1]?.passed, false);

      const xml = formatRunReportAsJunitXml(report);
      assert.ok(xml.includes('<testsuites tests="2" failures="1"'));
      assert.ok(xml.includes('<failure message='));
    } finally {
      await new Promise<void>((r) => target.close(() => r()));
    }
  });

  it('TLS/X.509 Inspector (Offline PEM + Live TLS + MCP tool #12 + SSRF Guard), RFC 6455 WebSocket Probe & GraphQL Studio', async () => {
    const dir = await makeTempDir('devanvil-tls-');
    const keyFile = path.join(dir, 'key.pem');
    const certFile = path.join(dir, 'cert.pem');

    // Generate ephemeral self-signed X.509 cert via openssl for offline & live TLS tests
    execFileSync(
      'openssl',
      [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', keyFile, '-out', certFile,
        '-days', '15', '-subj', '/CN=devanvil.local',
      ],
      { stdio: 'ignore' },
    );
    const keyPem = await fs.readFile(keyFile, 'utf8');
    const certPem = await fs.readFile(certFile, 'utf8');

    // 1. Offline PEM inspection + MCP tool #12
    assert.equal(MCP_TOOLS.length, 12);
    const offlineCerts = inspectPemCertificates(certPem);
    assert.equal(offlineCerts.length, 1);
    assert.ok(offlineCerts[0]?.subject.includes('devanvil.local'));
    assert.equal(offlineCerts[0]?.selfSigned, true);
    assert.equal(offlineCerts[0]?.expiringSoon, true);

    const mcpCert = handleMcpMessage({
      jsonrpc: '2.0',
      id: 99,
      method: 'tools/call',
      params: { name: 'devanvil_inspect_cert', arguments: { pem: certPem } },
    }) as { result: { content: Array<{ text: string }>; isError?: boolean } };
    assert.ok(!mcpCert.result.isError);
    assert.ok(mcpCert.result.content[0]?.text.includes('devanvil.local'));

    // 2. Local TLS server for live handshake probe
    const tlsServer = tls.createServer({ key: keyPem, cert: certPem }, (sock) => sock.end());
    await new Promise<void>((r) => tlsServer.listen(0, '127.0.0.1', r));
    const tlsAddr = tlsServer.address();
    if (!tlsAddr || typeof tlsAddr === 'string') throw new Error('Expected TLS port');

    // 3. Local RFC 6455 WebSocket Echo + GraphQL HTTP server
    const wsGqlServer = http.createServer((req, res) => {
      if (req.url === '/graphql' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => { body += String(c); });
        req.on('end', () => {
          const parsed = JSON.parse(body) as { query: string; variables?: { code?: string } };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (parsed.query.includes('__schema')) {
            res.end(JSON.stringify({ data: { __schema: { queryType: { name: 'Query' } } } }));
          } else {
            res.end(JSON.stringify({ data: { country: { code: parsed.variables?.code ?? 'EG', name: 'Egypt' } } }));
          }
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    wsGqlServer.on('upgrade', (req, socket) => {
      const key = String(req.headers['sec-websocket-key'] ?? '');
      const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          '',
          '',
        ].join('\r\n'),
      );
      socket.on('data', (buf: Buffer) => {
        if (buf.length < 6) return;
        const opcode = buf[0]! & 0x0f;
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        const len = buf[1]! & 0x7f;
        const mask = buf.subarray(2, 6);
        const payload = Buffer.alloc(len);
        for (let i = 0; i < len; i++) payload[i] = buf[6 + i]! ^ mask[i % 4]!;
        const reply = Buffer.from(`echo:${payload.toString('utf8')}`, 'utf8');
        const out = Buffer.concat([Buffer.from([0x81, reply.length]), reply]);
        socket.write(out);
      });
    });

    await new Promise<void>((r) => wsGqlServer.listen(0, '127.0.0.1', r));
    const wgAddr = wsGqlServer.address();
    if (!wgAddr || typeof wgAddr === 'string') throw new Error('Expected WS/GQL port');

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true });
    const appInfo = await app.start();
    const lockedApp = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false });
    const lockedInfo = await lockedApp.start();

    try {
      // Serve Studio #15 JS
      const ui13 = await fetch(`${appInfo.url}/tools-v13.js`);
      assert.equal(ui13.status, 200);

      // Live TLS inspection (private allowed)
      const liveTls = await inspectRemoteTls('127.0.0.1', { port: tlsAddr.port, allowPrivate: true });
      assert.ok(liveTls.tlsProtocol.startsWith('TLSv1.'));
      assert.ok(liveTls.leaf.subject.includes('devanvil.local'));

      // Live TLS SSRF guard (private blocked by default)
      const blockedTls = await apiJson(lockedInfo.url, '/api/tls/inspect-remote', {
        body: { target: '127.0.0.1', port: tlsAddr.port },
      });
      assert.equal(blockedTls.status, 400);

      // Live WebSocket Echo probe
      const wsRes = await apiJson(appInfo.url, '/api/proxy/ws', {
        body: {
          url: `ws://127.0.0.1:${wgAddr.port}/ws`,
          messages: ['hello-anvil'],
          maxMessages: 1,
          maxDurationMs: 2000,
        },
      });
      assert.equal(wsRes.status, 200);
      assert.equal(wsRes.json.connected, true);
      const msgs = wsRes.json.messages as Array<{ direction: string; data: string }>;
      assert.ok(msgs.some((m) => m.direction === 'received' && m.data === 'echo:hello-anvil'));

      // WebSocket SSRF guard
      const blockedWs = await apiJson(lockedInfo.url, '/api/proxy/ws', {
        body: { url: `ws://127.0.0.1:${wgAddr.port}/ws`, messages: ['nope'] },
      });
      assert.equal(blockedWs.status, 400);

      // GraphQL Query + Introspection
      const gqlRes = await apiJson(appInfo.url, '/api/graphql', {
        body: {
          url: `http://127.0.0.1:${wgAddr.port}/graphql`,
          query: 'query ($code: ID!) { country(code: $code) { name } }',
          variables: '{"code":"EG"}',
        },
      });
      assert.equal(gqlRes.status, 200);
      assert.ok(String(gqlRes.json.body).includes('Egypt'));

      const introRes = await apiJson(appInfo.url, '/api/graphql', {
        body: { url: `http://127.0.0.1:${wgAddr.port}/graphql`, introspect: true },
      });
      assert.equal(introRes.status, 200);
      assert.ok(String(introRes.json.body).includes('__schema'));
    } finally {
      await app.stop();
      await lockedApp.stop();
      await new Promise<void>((r) => tlsServer.close(() => r()));
      await new Promise<void>((r) => wsGqlServer.close(() => r()));
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

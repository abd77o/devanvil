import * as assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import {
  acceptsGzipEncoding,
  createDevAnvilServer,
  executeProxyRequest,
  generateAsymmetricKeyPair,
  generateNanoId,
  generatePassword,
  HASH_ALGORITHMS,
  hashText,
  JWT_ALGORITHMS,
  scanDirectory,
  scanGitStaged,
  type JwtAlgorithm,
} from '../src/index.js';

const execFileAsync = promisify(execFile);
const CLI_PATH = join(process.cwd(), 'dist', 'cli.js');

async function runCliExpectFail(args: string[]): Promise<{ code: number | string | null; stderr: string; stdout: string }> {
  try {
    const res = await execFileAsync(process.execPath, [CLI_PATH, ...args], { encoding: 'utf8' });
    return { code: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    const e = err as { code?: number | string | null; stdout?: string; stderr?: string };
    return { code: e.code ?? 1, stdout: String(e.stdout ?? ''), stderr: String(e.stderr ?? '') };
  }
}

describe('DevAnvil v2.1.4 Hardening, Validation, Protocol & Contract Suite', () => {
  it('1. flags incomplete secret scans (oversized, maxFiles, maxDepth, staged) and fails closed with --fail-on-incomplete', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-incomplete-'));
    try {
      // Clean directory -> incomplete: false
      writeFileSync(join(dir, 'ok1.txt'), 'hello world 1\n', 'utf8');
      writeFileSync(join(dir, 'ok2.txt'), 'hello world 2\n', 'utf8');
      const fullRes = scanDirectory(dir);
      assert.equal(fullRes.clean, true);
      assert.equal(fullRes.incomplete, false);
      assert.deepEqual(fullRes.incompleteReasons, []);

      // maxFiles truncation -> incomplete: true
      const maxFilesRes = scanDirectory(dir, { maxFiles: 1 });
      assert.equal(maxFilesRes.incomplete, true);
      assert.ok(maxFilesRes.incompleteReasons.includes('maxFiles'));

      // maxDepth truncation -> incomplete: true
      const deepDir = join(dir, 'a', 'b', 'c');
      mkdirSync(deepDir, { recursive: true });
      writeFileSync(join(deepDir, 'leaf.txt'), 'nested content\n', 'utf8');
      const maxDepthRes = scanDirectory(dir, { maxDepth: 1 });
      assert.equal(maxDepthRes.incomplete, true);
      assert.ok(maxDepthRes.incompleteReasons.includes('maxDepth'));

      // oversized file -> incomplete: true & CLI --fail-on-incomplete exits 1
      writeFileSync(join(dir, 'huge.txt'), 'x'.repeat(2500), 'utf8');
      const oversizedRes = scanDirectory(dir, { maxFileBytes: 1024 });
      assert.equal(oversizedRes.clean, true);
      assert.equal(oversizedRes.incomplete, true);
      assert.ok(oversizedRes.incompleteReasons.includes('oversized'));

      const cliFail = await runCliExpectFail([
        'scan',
        dir,
        '--max-file-bytes',
        '1024',
        '--fail-on-incomplete',
      ]);
      assert.equal(cliFail.code, 1);
      assert.match(cliFail.stderr, /incomplete/i);
      const parsedOut = JSON.parse(cliFail.stdout) as { incomplete: boolean; incompleteReasons: string[] };
      assert.equal(parsedOut.incomplete, true);
      assert.ok(parsedOut.incompleteReasons.includes('oversized'));

      // Staged git scan with oversized blob -> incomplete: true
      const gitDir = mkdtempSync(join(tmpdir(), 'devanvil-staged-inc-'));
      try {
        execFileSync('git', ['init', '-q'], { cwd: gitDir });
        writeFileSync(join(gitDir, 'big-staged.txt'), 'y'.repeat(2500), 'utf8');
        execFileSync('git', ['add', 'big-staged.txt'], { cwd: gitDir });
        const stagedRes = scanGitStaged(gitDir, { maxFileBytes: 1024 });
        assert.equal(stagedRes.clean, true);
        assert.equal(stagedRes.incomplete, true);
        assert.ok(stagedRes.incompleteReasons.includes('oversized'));
      } finally {
        rmSync(gitDir, { recursive: true, force: true });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('2. rejects NaN, negative, malformed, and out-of-range numeric arguments in crypto core and CLI', async () => {
    assert.throws(() => generatePassword({ length: Number.NaN }), /Invalid password length/i);
    assert.throws(() => generatePassword({ length: -5 }), /Invalid password length/i);
    assert.throws(() => generatePassword({ length: 0 }), /Invalid password length/i);
    assert.throws(() => generatePassword({ length: 12.5 }), /Invalid password length/i);

    assert.throws(() => generateNanoId(Number.NaN), /Invalid NanoID size/i);
    assert.throws(() => generateNanoId(-4), /Invalid NanoID size/i);
    assert.throws(() => generateNanoId(0), /Invalid NanoID size/i);
    assert.throws(() => generateNanoId(Number.POSITIVE_INFINITY), /Invalid NanoID size/i);

    const invalidCases: string[][] = [
      ['password', '--length', 'abc'],
      ['password', '--length', '-5'],
      ['password', '--length', '999'],
      ['password', '--count', '0'],
      ['id', 'nanoid', '--size', 'NaN'],
      ['id', 'nanoid', '--size', '2'],
      ['id', 'uuidv7', '--count', '-1'],
      ['cron', '*/5 * * * *', '--next', 'xyz'],
    ];

    for (const args of invalidCases) {
      const res = await runCliExpectFail(args);
      assert.notEqual(res.code, 0, `Expected non-zero exit for CLI args: ${args.join(' ')}`);
      assert.equal(res.stdout.trim(), '', `Expected empty stdout on rejected CLI args: ${args.join(' ')}`);
      assert.match(res.stderr, /Invalid --/i, `Expected descriptive validation error for: ${args.join(' ')}`);
    }
  });

  it('3. strips custom credential headers (X-API-Key, X-Auth-Token, configurable) on cross-origin redirects unless opted in', async () => {
    let seenHeaders: http.IncomingHttpHeaders = {};
    const serverB = http.createServer((req, res) => {
      seenHeaders = req.headers;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((r) => serverB.listen(0, '127.0.0.1', () => r()));
    const portB = (serverB.address() as { port: number }).port;

    const serverA = http.createServer((_req, res) => {
      res.writeHead(302, { Location: `http://127.0.0.1:${portB}/dest` });
      res.end();
    });
    await new Promise<void>((r) => serverA.listen(0, '127.0.0.1', () => r()));
    const portA = (serverA.address() as { port: number }).port;

    try {
      // Default: strips Authorization, Cookie, X-API-Key, X-Auth-Token, and extra configurable sensitive header
      const res1 = await executeProxyRequest(
        {
          method: 'GET',
          url: `http://127.0.0.1:${portA}/start`,
          headers: {
            Authorization: 'Bearer redir-test',
            Cookie: 'sid=123',
            'X-API-Key': 'custom-key-val',
            'X-Auth-Token': 'custom-tok-val',
            'X-Tenant-Internal': 'internal-val',
            'X-Trace-Id': 'trace-keep-me',
          },
          sensitiveRedirectHeaders: ['X-Tenant-Internal'],
        },
        { allowPrivate: true },
      );
      assert.equal(res1.status, 200);
      assert.equal(seenHeaders['authorization'], undefined);
      assert.equal(seenHeaders['cookie'], undefined);
      assert.equal(seenHeaders['x-api-key'], undefined);
      assert.equal(seenHeaders['x-auth-token'], undefined);
      assert.equal(seenHeaders['x-tenant-internal'], undefined);
      assert.equal(seenHeaders['x-trace-id'], 'trace-keep-me');
      assert.ok((res1.warnings ?? []).some((w) => w.includes('X-API-Key') && w.includes('X-Tenant-Internal')));

      // Explicit opt-in preserves headers when developer intentionally requests it
      seenHeaders = {};
      const res2 = await executeProxyRequest(
        {
          method: 'GET',
          url: `http://127.0.0.1:${portA}/start`,
          headers: { 'X-API-Key': 'opt-in-key', 'X-Trace-Id': 'trace-2' },
          forwardAuthHeadersOnCrossOriginRedirect: true,
        },
        { allowPrivate: true },
      );
      assert.equal(res2.status, 200);
      assert.equal(seenHeaders['x-api-key'], 'opt-in-key');
    } finally {
      serverA.closeAllConnections?.();
      serverB.closeAllConnections?.();
      await Promise.all([
        new Promise<void>((r) => serverA.close(() => r())),
        new Promise<void>((r) => serverB.close(() => r())),
      ]);
    }
  });

  it('4. verifies documented manual plugin structure and CLI scaffold/list/run quick start from docs/PLUGINS.md', async () => {
    const pluginsGuide = readFileSync(join(process.cwd(), 'docs', 'PLUGINS.md'), 'utf8');
    assert.match(pluginsGuide, /plugin\.json/);
    assert.match(pluginsGuide, /handler\.js/);
    assert.match(pluginsGuide, /~\/\.devanvil\/plugins/);

    const dir = mkdtempSync(join(tmpdir(), 'devanvil-plugins-doc-'));
    try {
      // Manual setup exactly as documented in docs/PLUGINS.md
      const manualDir = join(dir, 'slugify');
      mkdirSync(manualDir, { recursive: true });
      writeFileSync(
        join(manualDir, 'plugin.json'),
        JSON.stringify({ id: 'slugify', name: 'URL Slugifier', version: '1.0.0', description: 'Slugify', entry: 'handler.js' }),
        'utf8',
      );
      writeFileSync(
        join(manualDir, 'handler.js'),
        `function transform(input) { return String(input).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }\n`,
        'utf8',
      );

      // CLI scaffold + list + run flow
      await execFileAsync(process.execPath, [CLI_PATH, 'plugins', 'scaffold', 'demo-plug', '--dir', dir], { encoding: 'utf8' });
      const listRes = await execFileAsync(process.execPath, [CLI_PATH, 'plugins', 'list', '--dir', dir], { encoding: 'utf8' });
      const listed = JSON.parse(listRes.stdout) as { plugins: Array<{ id: string }> };
      assert.ok(listed.plugins.some((p) => p.id === 'slugify'));
      assert.ok(listed.plugins.some((p) => p.id === 'demo-plug'));

      const runManual = await execFileAsync(
        process.execPath,
        [CLI_PATH, 'plugins', 'run', 'slugify', 'Hello DevAnvil v2.1.4!', '--dir', dir],
        { encoding: 'utf8' },
      );
      const manualOut = JSON.parse(runManual.stdout) as { output: string };
      assert.equal(manualOut.output, 'hello-devanvil-v2-1-4');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('5. signs and verifies all 9 advertised JWT algorithms (HS/RS/ES 256/384/512) via Studio HTTP API', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    try {
      const rsa = generateAsymmetricKeyPair('rsa');
      const ec256 = generateAsymmetricKeyPair('ec', 'prime256v1');
      const ec384 = generateAsymmetricKeyPair('ec', 'secp384r1');
      const ec521 = generateAsymmetricKeyPair('ec', 'secp521r1');
      assert.equal(ec384.algorithmHint, 'ES384');
      assert.equal(ec521.algorithmHint, 'ES512');

      const keysByAlg: Record<JwtAlgorithm, { signKey: string; verifyKey: string }> = {
        HS256: { signKey: 'hmac-test-256', verifyKey: 'hmac-test-256' },
        HS384: { signKey: 'hmac-test-384', verifyKey: 'hmac-test-384' },
        HS512: { signKey: 'hmac-test-512', verifyKey: 'hmac-test-512' },
        RS256: { signKey: rsa.privateKeyPem, verifyKey: rsa.publicKeyPem },
        RS384: { signKey: rsa.privateKeyPem, verifyKey: rsa.publicKeyPem },
        RS512: { signKey: rsa.privateKeyPem, verifyKey: rsa.publicKeyPem },
        ES256: { signKey: ec256.privateKeyPem, verifyKey: ec256.publicKeyPem },
        ES384: { signKey: ec384.privateKeyPem, verifyKey: ec384.publicKeyPem },
        ES512: { signKey: ec521.privateKeyPem, verifyKey: ec521.publicKeyPem },
      };

      for (const alg of JWT_ALGORITHMS) {
        const signResp = await fetch(`${info.url}/api/jwt/sign`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ alg, payload: { sub: `user-${alg}` }, secret: keysByAlg[alg].signKey, expiresInSeconds: 600 }),
        });
        assert.equal(signResp.status, 200, `Expected 200 signing ${alg}`);
        const signed = (await signResp.json()) as { token: string };

        const verifyResp = await fetch(`${info.url}/api/jwt/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: signed.token, secret: keysByAlg[alg].verifyKey }),
        });
        assert.equal(verifyResp.status, 200, `Expected 200 verifying ${alg}`);
        const verified = (await verifyResp.json()) as { valid: boolean; signatureValid: boolean };
        assert.equal(verified.valid, true, `Expected valid JWT for ${alg}`);
        assert.equal(verified.signatureValid, true, `Expected valid signature for ${alg}`);
      }
    } finally {
      await app.stop();
    }
  });

  it('6. parses Accept-Encoding quality values accurately (gzip;q=0 rejected) and supports conditional ETag 304', async () => {
    assert.equal(acceptsGzipEncoding('gzip, deflate, br'), true);
    assert.equal(acceptsGzipEncoding('x-gzip;q=0.5'), true);
    assert.equal(acceptsGzipEncoding('gzip;q=0'), false);
    assert.equal(acceptsGzipEncoding('gzip;q=0.000, *;q=1'), false);
    assert.equal(acceptsGzipEncoding('br, *;q=0.8'), true);
    assert.equal(acceptsGzipEncoding('br, *;q=0'), false);
    assert.equal(acceptsGzipEncoding(undefined), false);

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    try {
      const requestAsset = (acceptEncoding: string, ifNoneMatch?: string) =>
        new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
          const req = http.request(
            `${info.url}/app.js`,
            {
              headers: {
                'Accept-Encoding': acceptEncoding,
                ...(ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : {}),
              },
            },
            (res) => {
              const chunks: Buffer[] = [];
              res.on('data', (c: Buffer) => chunks.push(c));
              res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
            },
          );
          req.on('error', reject);
          req.end();
        });

      const gz = await requestAsset('gzip, deflate');
      assert.equal(gz.status, 200);
      assert.equal(gz.headers['content-encoding'], 'gzip');
      assert.ok(typeof gz.headers['etag'] === 'string');

      const rejected = await requestAsset('gzip;q=0');
      assert.equal(rejected.status, 200);
      assert.equal(rejected.headers['content-encoding'], undefined);
      assert.ok(rejected.body.toString('utf8').includes('DevAnvil'));

      const rejectedOverWildcard = await requestAsset('gzip;q=0, *;q=1');
      assert.equal(rejectedOverWildcard.status, 200);
      assert.equal(rejectedOverWildcard.headers['content-encoding'], undefined);

      const notModified = await requestAsset('gzip', String(gz.headers['etag']));
      assert.equal(notModified.status, 304);
      assert.equal(notModified.headers['vary'], 'Accept-Encoding');
    } finally {
      await app.stop();
    }
  });

  it('7. handles concurrent async workspace writes and static asset requests cleanly without corruption', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-async-ws-'));
    const wsPath = join(dir, 'devanvil.json');
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, workspaceFile: wsPath });
    const info = await app.start();
    try {
      const writes = Array.from({ length: 8 }, (_, idx) =>
        fetch(`${info.url}/api/workspace/collections`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: `Concurrent Collection #${idx}`, requests: [] }),
        }).then((r) => r.status),
      );
      const reads = Array.from({ length: 8 }, () => fetch(`${info.url}/app.js`).then((r) => r.status));
      const [writeStatuses, readStatuses] = await Promise.all([Promise.all(writes), Promise.all(reads)]);
      assert.ok(writeStatuses.every((s) => s === 201));
      assert.ok(readStatuses.every((s) => s === 200));

      const persisted = JSON.parse(readFileSync(wsPath, 'utf8')) as { collections: Array<{ name: string }> };
      assert.ok(persisted.collections.length >= 9, 'Expected default + 8 concurrently persisted collections');
      for (let idx = 0; idx < 8; idx++) {
        assert.ok(persisted.collections.some((c) => c.name === `Concurrent Collection #${idx}`));
      }
    } finally {
      await app.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('8. exposes all 7 hash algorithms consistently across Core, CLI, HTTP API, and API docs (including BLAKE2b/BLAKE2s)', async () => {
    const apiRef = readFileSync(join(process.cwd(), 'docs', 'API_REFERENCE.md'), 'utf8');
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    try {
      for (const algo of HASH_ALGORITHMS) {
        assert.ok(apiRef.includes(algo), `docs/API_REFERENCE.md must document hash algorithm "${algo}"`);
        const core = hashText('DevAnvil-Hash-Parity', algo);

        const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, 'hash', algo, 'DevAnvil-Hash-Parity'], {
          encoding: 'utf8',
        });
        assert.equal(stdout.trim(), core.hex, `CLI hash mismatch for ${algo}`);

        const apiResp = await fetch(`${info.url}/api/crypto/hash`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: 'DevAnvil-Hash-Parity', algorithm: algo }),
        });
        assert.equal(apiResp.status, 200, `API /api/crypto/hash failed for ${algo}`);
        const apiJson = (await apiResp.json()) as { hex: string };
        assert.equal(apiJson.hex, core.hex, `API hash mismatch for ${algo}`);
      }
    } finally {
      await app.stop();
    }
  });
});

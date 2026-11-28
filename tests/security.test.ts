import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  analyzeReDoS,
  assertSafeChannelName,
  createDevAnvilServer,
  decodeText,
  executeProxyRequest,
  generateAsymmetricKeyPair,
  isOriginAllowed,
  isPrivateIp,
  parseOpenApiSpec,
  parseToml,
  parseYaml,
  queryJsonPath,
  safeJsonParse,
  SECRET_RULES,
  signJwt,
  testRegex,
  validateProxyTargetUrl,
  verifyJwt,
} from '../src/index.js';

describe('Security: SSRF IP & URL Hardening', () => {
  it('blocks all private, loopback, metadata, CGNAT, NAT64, and IPv4-mapped IPv6 addresses', () => {
    const blocked = [
      '127.0.0.1',
      '127.255.255.254',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254', // AWS/GCP/Azure IMDS
      '100.64.0.1',      // CGNAT
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:0001',
      '64:ff9b::127.0.0.1',
      'not-an-ip',
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateIp(ip), true, `Expected ${ip} to be blocked as private/unsafe`);
    }

    const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111'];
    for (const ip of allowed) {
      assert.equal(isPrivateIp(ip), false, `Expected public IP ${ip} to be allowed`);
    }
  });

  it('rejects non-HTTP schemes, embedded credentials, localhost & metadata URLs', async () => {
    const badUrls = [
      'file:///etc/passwd',
      'gopher://127.0.0.1:6379/_INFO',
      'ftp://example.com/file',
      'http://localhost:8080/admin',
      'http://127.0.0.1:4321/api/health',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'https://user:secret@example.com/',
      'http://[::ffff:127.0.0.1]/',
    ];
    for (const url of badUrls) {
      await assert.rejects(() => validateProxyTargetUrl(url, { allowPrivate: false }), `Expected SSRF guard to reject ${url}`);
    }
  });
});

describe('Security: Prototype Pollution, ReDoS, Zip-Bomb & JWT Confusion', () => {
  it('strips __proto__, constructor, and prototype keys in JSON, YAML, and TOML parsers', () => {
    const maliciousJson = '{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}},"safe":"ok"}';
    const parsedJson = safeJsonParse<Record<string, unknown>>(maliciousJson);
    assert.equal(parsedJson.safe, 'ok');
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(parsedJson, '__proto__'), false);

    const parsedYaml = parseYaml('__proto__:\n  polluted: true\nsafe: ok') as Record<string, unknown>;
    assert.equal(parsedYaml.safe, 'ok');
    assert.equal(({} as Record<string, unknown>).polluted, undefined);

    const parsedToml = parseToml('[__proto__]\npolluted = true\n[app]\nname = "anvil"');
    assert.equal((parsedToml.app as Record<string, unknown>).name, 'anvil');
    assert.equal(({} as Record<string, unknown>).polluted, undefined);

    // JSONPath must never traverse inherited prototype properties
    assert.deepEqual(queryJsonPath({ ok: 1 }, '$.constructor'), []);
    assert.deepEqual(queryJsonPath({ ok: 1 }, '$.toString'), []);
    assert.deepEqual(queryJsonPath({ ok: 1 }, '$..__proto__'), []);
  });

  it('detects catastrophic ReDoS patterns statically and aborts runaway regex via VM timeout', () => {
    const analysis = analyzeReDoS('(a+)+$');
    assert.equal(analysis.risk, 'high');

    const start = Date.now();
    assert.throws(
      () => testRegex('(a+)+$', 'g', 'a'.repeat(32) + '!', { timeoutMs: 80 }),
      /timed out|aborted/i,
    );
    assert.ok(Date.now() - start < 1000, 'ReDoS guard must abort promptly');
  });

  it('blocks JWT alg:none and RSA-public-key-as-HMAC algorithm confusion attacks', () => {
    const headerNone = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'admin' })).toString('base64url');
    const unsigned = `${headerNone}.${payload}.`;
    assert.equal(verifyJwt(unsigned, 'any-secret').valid, false);

    // Algorithm confusion: attacker signs HS256 using victim's RSA public key PEM
    const rsa = generateAsymmetricKeyPair('rsa');
    const forged = signJwt({ sub: 'admin' }, rsa.publicKeyPem, { alg: 'HS256' });
    const result = verifyJwt(forged, rsa.publicKeyPem);
    assert.equal(result.valid, false);
    assert.match(result.reason ?? '', /confusion/i);
  });

  it('guards against gzip zip-bomb decompression overflow', () => {
    const bomb = gzipSync(Buffer.alloc(200_000, 0x41)).toString('base64');
    assert.throws(() => decodeText(bomb, 'gzip-base64', 1024));
  });

  it('validates webhook channel names and Origin checks strictly', () => {
    assert.equal(assertSafeChannelName('stripe_prod-1'), 'stripe_prod-1');
    assert.throws(() => assertSafeChannelName('../etc/passwd'));
    assert.throws(() => assertSafeChannelName('<script>alert(1)</script>'));

    assert.equal(isOriginAllowed(undefined, 'localhost:4321'), true);
    assert.equal(isOriginAllowed('http://localhost:4321', 'localhost:4321'), true);
    assert.equal(isOriginAllowed('https://evil.attacker.example', 'localhost:4321'), false);
    assert.equal(isOriginAllowed('null', 'localhost:4321'), false);
  });

  it('verifies every built-in secret scanner regex is ReDoS-safe and OpenAPI guards circular $ref loops', () => {
    for (const rule of SECRET_RULES) {
      const check = analyzeReDoS(rule.pattern);
      assert.notEqual(check.risk, 'high', `Built-in secret rule ${rule.id} triggered high ReDoS risk`);
    }

    const circularSpec = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'LoopTest', version: '1.0' },
      paths: {
        '/node': {
          get: {
            responses: {
              '200': {
                content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Node: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              child: { $ref: '#/components/schemas/Node' },
            },
          },
        },
      },
    });
    const parsed = parseOpenApiSpec(circularSpec);
    assert.equal(parsed.endpointCount, 1);
    const sample = parsed.endpoints[0]?.sampleResponse as Record<string, unknown>;
    assert.deepEqual(sample.child, { $circularRef: '#/components/schemas/Node' });
  });
});

describe('Security: HTTP Server Defenses (Traversal, CSRF Origin, Headers, Body Limit, Live SSRF)', () => {
  it('enforces CSP headers, blocks path traversal, cross-origin mutations, oversized bodies, and SSRF proxy', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false, denyIframe: true });
    const info = await app.start();

    // Also start a local "internal" server to verify the proxy refuses to hit it
    const secretInternal = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('INTERNAL_SECRET_DATA');
    });
    await new Promise<void>((resolve) => secretInternal.listen(0, '127.0.0.1', resolve));
    const internalAddr = secretInternal.address();
    const internalPort = typeof internalAddr === 'object' && internalAddr ? internalAddr.port : 0;

    try {
      // 1. Strict security headers on UI & API
      const home = await fetch(`${info.url}/`);
      assert.equal(home.status, 200);
      assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(home.headers.get('x-frame-options'), 'DENY');
      assert.ok((home.headers.get('content-security-policy') ?? '').includes("script-src 'self'"));

      // 2. Path traversal blocked (tested on raw wire without WHATWG fetch pre-normalization)
      const travStatus = await new Promise<number>((resolveStatus, rejectStatus) => {
        const req = http.get({ hostname: '127.0.0.1', port: info.port, path: '/%2e%2e/package.json' }, (res) => {
          res.resume();
          resolveStatus(res.statusCode ?? 0);
        });
        req.on('error', rejectStatus);
      });
      assert.equal(travStatus, 403);

      const travStatus2 = await new Promise<number>((resolveStatus, rejectStatus) => {
        const req = http.get({ hostname: '127.0.0.1', port: info.port, path: '/../../etc/passwd' }, (res) => {
          res.resume();
          resolveStatus(res.statusCode ?? 0);
        });
        req.on('error', rejectStatus);
      });
      assert.equal(travStatus2, 403);

      // 3. Cross-origin CSRF mutation blocked
      const csrf = await fetch(`${info.url}/api/mocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
        body: JSON.stringify({ path: '/pwn', body: '{}' }),
      });
      assert.equal(csrf.status, 403);

      // 4. Live SSRF attack against local internal service blocked
      const ssrf = await fetch(`${info.url}/api/proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'GET', url: `http://127.0.0.1:${internalPort}/` }),
      });
      assert.equal(ssrf.status, 400);
      const ssrfBody = (await ssrf.json()) as { error: string };
      assert.match(ssrfBody.error, /SSRF Guard/i);

      // 5. Oversized payload (> 2 MB) rejected with 413
      const huge = await fetch(`${info.url}/api/encode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'A'.repeat(2_200_000) }),
      });
      assert.equal(huge.status, 413);

      // 6. CRLF header injection rejected in proxy
      await assert.rejects(
        () =>
          executeProxyRequest(
            { method: 'GET', url: `http://127.0.0.1:${internalPort}/`, headers: { 'X-Bad': 'ok\r\nX-Injected: evil' } },
            { allowPrivate: true },
          ),
        /CRLF/i,
      );

      // 7. Malformed runtime JSON field types return clean 400 (no TypeError crashes)
      const badType = await fetch(`${info.url}/api/jwt/decode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 12345 }),
      });
      assert.equal(badType.status, 400);

      const badSteps = await fetch(`${info.url}/api/pipeline/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'hi', steps: 'not-an-array' }),
      });
      assert.equal(badSteps.status, 400);

      // 8. Slowloris server timeouts are configured
      assert.ok(app.server.headersTimeout > 0 && app.server.headersTimeout <= 15_000);
      assert.ok(app.server.requestTimeout > 0 && app.server.requestTimeout <= 60_000);
    } finally {
      await app.stop();
      await new Promise<void>((resolve) => secretInternal.close(() => resolve()));
    }
  });
});

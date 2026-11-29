import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { checkOpenApiContractDrift } from '../src/core/contract-drift.js';
import { convertData, parseToml, parseXml, parseYaml, stringifyXml } from '../src/core/converters.js';
import { describeCron, parseCron } from '../src/core/cron.js';
import { deriveKey } from '../src/core/crypto.js';
import { parseCurlCommand } from '../src/core/curl.js';
import { diffJsonSemantic } from '../src/core/diff.js';
import { decodeText } from '../src/core/encoding.js';
import { decodeJwt, verifyJwt } from '../src/core/jwt.js';
import { decodeProtobufWire, generatePkceBundle } from '../src/core/oauth-protobuf.js';
import { testRegex } from '../src/core/regex.js';
import { formatSecretsAsSarif, scanSecrets } from '../src/core/secrets.js';
import { isHostAllowed, isPrivateIp, validateProxyTargetUrl } from '../src/core/security.js';
import { createDevAnvilServer } from '../src/server/app.js';
import { asStringMap } from '../src/server/http-utils.js';
import { executeMcpTool } from '../src/server/mcp.js';
import { RecorderStore } from '../src/server/recorder-store.js';
import { WorkspaceStore } from '../src/server/workspace-store.js';

describe('Security & Line-by-Line Audit Regression Suite', () => {
  it('blocks extended SSRF ranges (TEST-NET-2/3, 6to4, RFC 8215 NAT64, Discard, Teredo, trailing dot)', async () => {
    for (const ip of [
      '198.51.100.1',
      '203.0.113.42',
      '2002:7f00:0001::1',
      '2002:a9fe:a9fe::1',
      '64:ff9b:1::127.0.0.1',
      '100::1',
      '2001:0::1',
    ]) {
      assert.equal(isPrivateIp(ip), true, `Expected ${ip} to be classified private/reserved`);
    }
    // Public 6to4 embedding public IP (1.1.1.1 -> 0101:0101) remains allowed
    assert.equal(isPrivateIp('2002:0101:0101::1'), false);
    // Trailing dot hostname normalization
    await assert.rejects(
      () => validateProxyTargetUrl('http://localhost./secret'),
      /SSRF Guard/i,
    );
  });

  it('prevents Mock routes from overriding CSP/security headers and rejects NaN status in PATCH', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    try {
      const createdResp = await fetch(`${info.url}/api/mocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          path: '/csp-check',
          status: 200,
          headers: {
            'Content-Security-Policy': "default-src * 'unsafe-inline'",
            'X-Frame-Options': 'ALLOWALL',
            'X-Custom-Ok': 'preserved',
          },
          body: '{"ok":true}',
        }),
      });
      assert.equal(createdResp.status, 201);
      const created = (await createdResp.json()) as { id: string; headers: Record<string, string> };
      assert.equal(created.headers['Content-Security-Policy'], undefined);
      assert.equal(created.headers['X-Custom-Ok'], 'preserved');

      const mockHit = await fetch(`${info.url}/mock/csp-check`);
      assert.equal(mockHit.status, 200);
      assert.ok(!(mockHit.headers.get('content-security-policy') || '').includes('unsafe-inline'));
      assert.equal(mockHit.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(mockHit.headers.get('x-custom-ok'), 'preserved');

      // Non-numeric status must return 400 (never store NaN)
      const badPatch = await fetch(`${info.url}/api/mocks/${created.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'not-a-number' }),
      });
      assert.equal(badPatch.status, 400);

      // Malformed percent-encoding returns 400 instead of 500
      const badUri = await fetch(`${info.url}/api/webhooks/%E0%A4%A`);
      assert.equal(badUri.status, 400);

      // Protocol-relative URL does not crash server
      const protoRel = await fetch(`${info.url}//evil.example/index.html`);
      assert.ok(protoRel.status < 500);
    } finally {
      await app.stop();
    }
  });

  it('supports json-schema & json-minified in MCP devanvil_convert_data tool', () => {
    const schemaRes = executeMcpTool('devanvil_convert_data', {
      input: '{"user":"ada","age":36}',
      from: 'json',
      to: 'json-schema',
    }) as { output: string };
    assert.ok(schemaRes.output.includes('"$schema"'));

    const minRes = executeMcpTool('devanvil_convert_data', {
      input: '{\n  "a": 1,\n  "b": 2\n}',
      from: 'json',
      to: 'json-minified',
    }) as { output: string };
    assert.equal(minRes.output, '{"a":1,"b":2}');
  });

  it('handles JWT overflow timestamps safely and blocks BEGIN CERTIFICATE HMAC confusion', () => {
    const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const p = Buffer.from(JSON.stringify({ sub: '1', exp: 1e20, iat: 1e20 })).toString('base64url');
    const decoded = decodeJwt(`${h}.${p}.sig`);
    assert.equal(decoded.header.alg, 'HS256');
    assert.equal(decoded.timestamps.exp, undefined);

    const verified = verifyJwt(
      `${h}.${p}.sig`,
      '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END CERTIFICATE-----',
    );
    assert.equal(verified.valid, false);
    assert.match(verified.reason || '', /Algorithm confusion blocked/i);
  });

  it('protects Protobuf mappedObject against prototype key collision & rejects javascript: OAuth endpoint', () => {
    const decoded = decodeProtobufWire('0801', {
      protoSchema: 'message M { int32 toString = 1; }',
    });
    assert.equal(decoded.mappedObject?.toString, 1);

    const dangerous = decodeProtobufWire('0802', {
      protoSchema: 'message M { int32 __proto__ = 1; }',
    });
    assert.equal(dangerous.mappedObject?.field_1, 2);

    assert.throws(
      () => generatePkceBundle({ authorizationEndpoint: 'javascript:alert(1)' }),
      /https:\/\/ or http:\/\//i,
    );
  });

  it('strictly validates IPv4 format in OpenAPI Contract Drift & aligns SARIF rule IDs', () => {
    const spec = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Net', version: '1.0' },
      paths: {
        '/ip': {
          get: {
            responses: {
              '200': {
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['toString'],
                      properties: { ip: { type: 'string', format: 'ipv4' }, toString: { type: 'string' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    const report = checkOpenApiContractDrift({
      spec,
      method: 'GET',
      path: '/ip',
      status: 200,
      body: '{"ip":"999.999.999.999"}',
    });
    assert.ok(report.issues.some((i) => i.code === 'FORMAT_MISMATCH'));
    assert.ok(report.issues.some((i) => i.code === 'MISSING_REQUIRED_FIELD' && i.path === '$.toString'));

    // SARIF rule ID matches scanSecrets HIGH_ENTROPY_TOKEN
    const secretScan = scanSecrets('token = "xK9mP2vQ7nR4wL8zB3cF6jH1tY5dN0aS"', { checkHighEntropy: true });
    assert.ok(secretScan.findings.some((f) => f.ruleId === 'HIGH_ENTROPY_TOKEN'));
    const sarif = formatSecretsAsSarif(
      secretScan.findings.map((f) => ({ ...f, file: 'sample.env' })),
    ) as { runs: Array<{ tool: { driver: { rules: Array<{ id: string }> } } }> };
    const ruleIds = new Set(sarif.runs[0]!.tool.driver.rules.map((r) => r.id));
    for (const f of secretScan.findings) {
      assert.ok(ruleIds.has(f.ruleId), `SARIF driver.rules missing ruleId ${f.ruleId}`);
    }
  });

  it('validates deriveKey saltHex and caps regex replacement length', () => {
    assert.throws(() => deriveKey('secret', { saltHex: 'not-hex!' }), /valid even-length hexadecimal/i);
    assert.throws(() => deriveKey('secret', { saltHex: 'abcd' }), /at least 8 bytes/i);
    assert.throws(() => testRegex('a', 'g', 'aaa', { replacement: 'x'.repeat(20_000) }), /10,000/);
  });

  it('prevents prototype lookups in JSON diff, HTML entity decode, Cron macros & cURL headers', () => {
    const diffRes = diffJsonSemantic('{"toString":"hello"}', '{}');
    assert.equal(diffRes.changes.length, 1);
    assert.equal(diffRes.changes[0]!.kind, 'removed');

    assert.equal(decodeText('&toString;&amp;', 'html'), '&toString;&');
    assert.throws(() => parseCron('toString'), /must have 5 fields/i);

    const parsedCurl = parseCurlCommand("curl -H '__proto__: evil' -H 'X-Ok: 1' https://example.com");
    assert.equal(Object.prototype.hasOwnProperty.call(parsedCurl.headers, '__proto__'), false);
    assert.equal(parsedCurl.headers['X-Ok'], '1');
  });

  it('enforces nesting depth limits in YAML and TOML parsers', () => {
    const deepYaml = Array.from({ length: 80 }, (_, i) => `${'  '.repeat(i)}k${i}:`).join('\n') + '\n' + '  '.repeat(80) + 'v';
    assert.throws(() => parseYaml(deepYaml), /depth limit/i);

    const deepToml = `a = ${'['.repeat(40)}1${']'.repeat(40)}`;
    assert.throws(() => parseToml(deepToml), /depth limit/i);
  });

  it('strips dangerous prototype keys in asStringMap and rejects malformed pipeline steps', async () => {
    const cleaned = asStringMap(JSON.parse('{"__proto__":"evil","constructor":"bad","prototype":"x","X-Safe":"ok"}'));
    assert.ok(cleaned);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'prototype'), false);
    assert.equal(cleaned['X-Safe'], 'ok');

    const { server } = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;
    try {
      const badPipe = await fetch(`${base}/api/pipeline/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'hello', steps: [null, { op: 123 }] }),
      });
      assert.equal(badPipe.status, 400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('ships complete UI finding styles and fail-closed SHA-256 verification in installers', () => {
    const uiCss = readFileSync('src/ui/styles.css', 'utf8');
    assert.match(uiCss, /\.finding\.fail\b/);
    assert.match(uiCss, /\.finding\.warn\b/);

    const pgCss = readFileSync('docs/playground.css', 'utf8');
    assert.match(pgCss, /\.finding\.fail\b/);
    assert.match(pgCss, /\.finding\.warn\b/);

    const sh = readFileSync('install.sh', 'utf8');
    assert.match(sh, /Failed to download \$\{ASSET\}\.sha256/);
    assert.match(sh, /\^\[a-f0-9\]\{64\}\$/);

    const ps1 = readFileSync('install.ps1', 'utf8');
    assert.match(ps1, /SHA-256 verification failed: unable to download/);
    assert.match(ps1, /\^\[a-f0-9\]\{64\}\$/);
  });

  it('converts XML bidirectionally, blocks XXE/DOCTYPE declarations, and caps XML nesting depth', () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <!-- comment -->
      <service env="prod">
        <name>DevAnvil</name>
        <port>4321</port>
        <tag>cli</tag>
        <tag>mcp</tag>
        <note><![CDATA[a < b & c]]></note>
      </service>`;
    const parsed = parseXml(sampleXml) as { service: Record<string, unknown> };
    assert.equal(parsed.service['@env'], 'prod');
    assert.equal(parsed.service.name, 'DevAnvil');
    assert.equal(parsed.service.port, 4321);
    assert.deepEqual(parsed.service.tag, ['cli', 'mcp']);
    assert.equal(parsed.service.note, 'a < b & c');

    const roundTripXml = stringifyXml(parsed);
    assert.match(roundTripXml, /<service env="prod">/);
    assert.match(roundTripXml, /<name>DevAnvil<\/name>/);

    const viaConverter = convertData('{"app":{"ok":true,"deps":0}}', 'json', 'xml');
    assert.match(viaConverter, /<ok>true<\/ok>/);
    const viaMcp = executeMcpTool('devanvil_convert_data', {
      input: '<cfg><deps>0</deps></cfg>',
      from: 'xml',
      to: 'json',
    }) as { output: string };
    assert.deepEqual(JSON.parse(viaMcp.output), { cfg: { deps: 0 } });

    // XXE / DOCTYPE / ENTITY must be blocked
    assert.throws(() => parseXml('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a/>'), /XXE safety/i);
    // Excessive XML nesting depth must be rejected
    const deepXml = `${'<a>'.repeat(40)}x${'</a>'.repeat(40)}`;
    assert.throws(() => parseXml(deepXml), /depth limit/i);
  });

  it('serves Streamable HTTP MCP (GET/POST /mcp) with JSON-RPC 2.0, batching, notifications & Origin Guard', async () => {
    const { server } = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const meta = await fetch(`${base}/mcp`);
      assert.equal(meta.status, 200);
      const metaJson = (await meta.json()) as { transport: string; toolsCount: number };
      assert.equal(metaJson.transport, 'streamable-http');
      assert.equal(metaJson.toolsCount, 16);

      // Cross-origin POST /mcp must be rejected by Origin Guard
      const evil = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      assert.equal(evil.status, 403);

      // Valid JSON-RPC tools/call over Streamable HTTP
      const call = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 42,
          method: 'tools/call',
          params: { name: 'devanvil_generate_id', arguments: { kind: 'uuidv7', count: 1 } },
        }),
      });
      assert.equal(call.status, 200);
      assert.ok(call.headers.get('mcp-protocol-version'));
      const callJson = (await call.json()) as { id: number; result: { content: Array<{ text: string }> } };
      assert.equal(callJson.id, 42);
      assert.match(callJson.result.content[0]!.text, /ids/);

      // Notification returns 202 Accepted with empty body
      const notif = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      });
      assert.equal(notif.status, 202);

      // Batch JSON-RPC request
      const batch = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
          { jsonrpc: '2.0', id: 1, method: 'ping' },
          { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        ]),
      });
      assert.equal(batch.status, 200);
      const batchJson = (await batch.json()) as Array<{ id: number }>;
      assert.equal(batchJson.length, 2);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('wires URL #hash deep-linking, Ctrl+Enter shortcut & Multipart Builder in Studio UI', () => {
    const appJs = readFileSync('src/ui/app.js', 'utf8');
    assert.match(appJs, /hashchange/);
    assert.match(appJs, /history\.replaceState/);
    assert.match(appJs, /e\.key === 'Enter'/);

    const netJs = readFileSync('src/ui/tools-network.js', 'utf8');
    assert.match(netJs, /multipart\/form-data; boundary=/);
  });

  it('isolates process.env on HTTP routes by default and enforces allowlist when opted in', async () => {
    const echoServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ headers: req.headers }));
    });
    await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', resolve));
    const echoAddr = echoServer.address();
    assert.ok(echoAddr && typeof echoAddr === 'object');
    const echoUrl = `http://127.0.0.1:${echoAddr.port}/echo`;

    process.env.__DA_AUDIT_SECRET__ = 'super-secret-host-env';
    process.env.__DA_AUDIT_PUBLIC__ = 'allowed-public-env';

    // Default server: allowProcessEnv = false
    const defaultApp = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true });
    // Opt-in allowlist server
    const allowlistApp = createDevAnvilServer({
      host: '127.0.0.1',
      port: 0,
      allowPrivateProxy: true,
      allowProcessEnv: true,
      allowedProcessEnvKeys: ['__DA_AUDIT_PUBLIC__'],
    });
    try {
      const defInfo = await defaultApp.start();
      const resp1 = await fetch(`${defInfo.url}/api/proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          url: echoUrl,
          headers: { 'X-Test-Leak': '{{env.__DA_AUDIT_SECRET__}}' },
        }),
      });
      assert.equal(resp1.status, 200);
      const data1 = (await resp1.json()) as { body: string };
      const echoed1 = JSON.parse(data1.body) as { headers: Record<string, string> };
      assert.equal(echoed1.headers['x-test-leak'], '{{env.__DA_AUDIT_SECRET__}}');
      assert.equal(data1.body.includes('super-secret-host-env'), false);

      const allowInfo = await allowlistApp.start();
      const resp2 = await fetch(`${allowInfo.url}/api/proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          url: echoUrl,
          headers: {
            'X-Allowed': '{{env.__DA_AUDIT_PUBLIC__}}',
            'X-Blocked': '{{env.__DA_AUDIT_SECRET__}}',
          },
        }),
      });
      assert.equal(resp2.status, 200);
      const data2 = (await resp2.json()) as { body: string };
      const echoed2 = JSON.parse(data2.body) as { headers: Record<string, string> };
      assert.equal(echoed2.headers['x-allowed'], 'allowed-public-env');
      assert.equal(echoed2.headers['x-blocked'], '{{env.__DA_AUDIT_SECRET__}}');
    } finally {
      delete process.env.__DA_AUDIT_SECRET__;
      delete process.env.__DA_AUDIT_PUBLIC__;
      await defaultApp.stop();
      await allowlistApp.stop();
      await new Promise<void>((resolve) => echoServer.close(() => resolve()));
    }
  });

  it('blocks DNS rebinding via Host allowlist & cross-origin GET requests on sensitive /api/* and /mcp routes', async () => {
    assert.equal(isHostAllowed('127.0.0.1:4321', '127.0.0.1'), true);
    assert.equal(isHostAllowed('localhost:4321', '127.0.0.1'), true);
    assert.equal(isHostAllowed('[::1]:4321', '127.0.0.1'), true);
    assert.equal(isHostAllowed('evil.rebind.test:4321', '127.0.0.1'), false);
    assert.equal(isHostAllowed('dev.internal:4321', '127.0.0.1', ['dev.internal']), true);

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: false });
    const info = await app.start();

    const rawHttpRequest = (
      method: string,
      path: string,
      headers: Record<string, string>,
      body?: string,
    ): Promise<{ status: number; body: string }> =>
      new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: info.port, method, path, headers }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
        });
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
      });

    try {
      // Attacker DNS-rebinding: Host and Origin match each other, but Host is NOT loopback!
      for (const [m, p] of [
        ['GET', '/api/workspace'],
        ['GET', '/api/recorder'],
        ['GET', '/api/plugins'],
        ['POST', '/mcp'],
      ] as const) {
        const res = await rawHttpRequest(
          m,
          p,
          { Host: `evil.rebind.test:${info.port}`, Origin: `http://evil.rebind.test:${info.port}` },
          m === 'POST' ? '{"jsonrpc":"2.0","id":1,"method":"ping"}' : undefined,
        );
        assert.equal(res.status, 403, `Expected 403 DNS rebinding rejection on ${m} ${p}`);
      }

      // Cross-origin GET to sensitive /api/workspace even with valid loopback Host
      const crossGet = await rawHttpRequest('GET', '/api/workspace', {
        Host: `127.0.0.1:${info.port}`,
        Origin: 'https://malicious.example',
      });
      assert.equal(crossGet.status, 403);

      // Legitimate loopback request succeeds
      const ok = await rawHttpRequest('GET', '/api/workspace', { Host: `127.0.0.1:${info.port}` });
      assert.equal(ok.status, 200);
    } finally {
      await app.stop();
    }
  });

  it('enforces constant-time Bearer / X-DevAnvil-Token auth when authToken is configured', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, authToken: 'da-secret-token-999' });
    const info = await app.start();
    try {
      // /api/health stays accessible for liveness checks and reports authTokenRequired
      const health = await fetch(`${info.url}/api/health`);
      assert.equal(health.status, 200);
      const healthJson = (await health.json()) as { security: { authTokenRequired: boolean } };
      assert.equal(healthJson.security.authTokenRequired, true);

      // Unauthenticated requests to API & MCP fail with 401
      assert.equal((await fetch(`${info.url}/api/workspace`)).status, 401);
      assert.equal(
        (
          await fetch(`${info.url}/api/plugins/p1/source`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: 'module.exports = {};' }),
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await fetch(`${info.url}/mcp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
          })
        ).status,
        401,
      );

      // Wrong token fails with 401
      assert.equal(
        (await fetch(`${info.url}/api/workspace`, { headers: { Authorization: 'Bearer wrong-token' } })).status,
        401,
      );

      // Valid Bearer & X-DevAnvil-Token succeed
      assert.equal(
        (await fetch(`${info.url}/api/workspace`, { headers: { Authorization: 'Bearer da-secret-token-999' } })).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${info.url}/mcp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-DevAnvil-Token': 'da-secret-token-999' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
          })
        ).status,
        200,
      );
    } finally {
      await app.stop();
    }
  });

  it('preserves legitimate constructor/prototype data keys in convertData while blocking __proto__ pollution', () => {
    const input = '{"constructor":"MyClass","prototype":{"version":2},"__proto__":{"polluted":true},"ok":true}';
    const yaml = convertData(input, 'json', 'yaml');
    assert.match(yaml, /constructor: MyClass/);
    assert.match(yaml, /prototype:/);
    assert.equal(yaml.includes('__proto__'), false);

    const roundTrip = JSON.parse(convertData(yaml, 'yaml', 'json', { sortKeys: true })) as Record<string, unknown>;
    assert.equal(roundTrip.constructor, 'MyClass');
    assert.deepEqual(roundTrip.prototype, { version: 2 });
    assert.equal(Object.prototype.hasOwnProperty.call(roundTrip, '__proto__'), false);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);

    const tomlOut = convertData(input, 'json', 'toml');
    assert.match(tomlOut, /constructor = "MyClass"/);
    const fromToml = JSON.parse(convertData(tomlOut, 'toml', 'json')) as Record<string, unknown>;
    assert.equal(fromToml.constructor, 'MyClass');
    assert.deepEqual(fromToml.prototype, { version: 2 });
  });

  it('loads WorkspaceStore without mutating read-only files and preserves unknown custom top-level keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'devanvil-ws-ro-'));
    const wsPath = join(dir, 'devanvil.json');
    const initial = {
      $schema: 'https://devanvil.dev/schema/v1.json',
      teamOwner: 'platform-eng',
      schemaVersion: 1,
      name: 'RO Test Workspace',
      activeEnvironmentId: 'env_1',
      environments: [{ id: 'env_1', name: 'Dev', variables: { BASE_URL: 'http://localhost:3000' } }],
      collections: [],
      mockRoutes: [],
      updatedAt: '2025-01-01T00:00:00.000Z',
    };
    writeFileSync(wsPath, `${JSON.stringify(initial, null, 2)}\n`, 'utf8');
    const beforeMtime = statSync(wsPath).mtimeMs;
    chmodSync(wsPath, 0o444);
    try {
      // Loading a read-only workspace must succeed without writing back to disk
      const store = new WorkspaceStore(wsPath);
      assert.equal(store.getSnapshot().name, 'RO Test Workspace');
      assert.equal(store.getSnapshot().updatedAt, '2025-01-01T00:00:00.000Z');
      assert.equal(statSync(wsPath).mtimeMs, beforeMtime);

      // Once writable, saving a mutation preserves custom keys ($schema, teamOwner)
      chmodSync(wsPath, 0o644);
      store.addCollection('New Col', []);
      const saved = JSON.parse(readFileSync(wsPath, 'utf8')) as Record<string, unknown>;
      assert.equal(saved.$schema, 'https://devanvil.dev/schema/v1.json');
      assert.equal(saved.teamOwner, 'platform-eng');
    } finally {
      try {
        chmodSync(wsPath, 0o644);
      } catch {
        // ignore
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('describes 6-field cron expressions including the seconds field accurately', () => {
    assert.equal(describeCron('*/5 * * * * *'), 'Every 5 seconds');
    assert.equal(describeCron('* * * * * *'), 'Every second');
    assert.match(describeCron('30 0 * * * *'), /second 30/i);
    assert.match(describeCron('15 30 9 * * MON-FRI'), /09:30:15 UTC/);
    assert.match(describeCron('15 30 9 * * MON-FRI'), /Monday, Tuesday, Wednesday, Thursday, Friday/);
  });

  it('truncates RecorderStore requestBody to 128 KB and redacts secrets in request & response bodies', () => {
    const rec = new RecorderStore();
    const bigBody = 'x'.repeat(160 * 1024);
    const bigEntry = rec.record({
      method: 'POST',
      url: 'https://api.example.com/upload',
      pathname: '/upload',
      requestHeaders: { Authorization: 'Bearer secret-hdr' },
      requestBody: bigBody,
      status: 200,
      responseContentType: 'application/json',
      responseBody: '{"ok":true}',
      durationMs: 12,
    });
    assert.ok(bigEntry);
    assert.ok((bigEntry.requestBody?.length ?? 0) <= 128 * 1024);
    assert.equal(bigEntry.requestHeaders.Authorization, '[REDACTED]');

    const secretEntry = rec.record({
      method: 'POST',
      url: 'https://api.example.com/login',
      pathname: '/login',
      requestHeaders: { 'Content-Type': 'application/json' },
      requestBody: JSON.stringify({
        username: 'alice',
        password: 'MySuperSecretPassword123!',
        aws: ['AKIA', 'IOSFODNN7EXAMPLE'].join(''),
      }),
      status: 200,
      responseContentType: 'application/json',
      responseBody: JSON.stringify({
        access_token: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
        db: ['postgres://admin', ':TopSecret99@db:5432/prod'].join(''),
      }),
      durationMs: 15,
    });
    assert.ok(secretEntry);
    assert.equal(secretEntry.requestBody?.includes('MySuperSecretPassword123!'), false);
    assert.equal(secretEntry.requestBody?.includes(['AKIA', 'IOSFODNN7EXAMPLE'].join('')), false);
    assert.equal(secretEntry.responseBody.includes('eyJhbGciOiJIUzI1NiJ9.payload.sig'), false);
    assert.equal(secretEntry.responseBody.includes('TopSecret99'), false);
  });

  it('returns clean HTTP 503 before SSE headers when WebhookStore reaches MAX_SSE_CLIENTS', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    const unsubs: Array<() => void> = [];
    try {
      for (let i = 0; i < 50; i++) {
        const dummyRes = { writableEnded: true, write: () => true } as unknown as http.ServerResponse;
        unsubs.push(app.webhookStore.subscribe('cap-test', dummyRes));
      }
      assert.equal(app.webhookStore.canSubscribe(), false);

      const resp = await fetch(`${info.url}/api/webhooks/cap-test/stream`);
      assert.equal(resp.status, 503);
      assert.match(resp.headers.get('content-type') ?? '', /application\/json/);
      const body = (await resp.json()) as { error: string };
      assert.match(body.error, /Maximum concurrent SSE listeners/i);
    } finally {
      for (const u of unsubs) u();
      await app.stop();
    }
  });

  it('supports devanvil jwt sign with empty payload and lists all CLI commands in --help', () => {
    const cliPath = join(process.cwd(), 'dist', 'cli.js');
    const signed = execFileSync(process.execPath, [cliPath, 'jwt', 'sign', '--secret', 'audit-secret'], {
      encoding: 'utf8',
    }).trim();
    const decoded = decodeJwt(signed);
    assert.equal(decoded.header.alg, 'HS256');
    assert.equal(typeof decoded.payload.iat, 'number');
    assert.deepEqual(Object.keys(decoded.payload), ['iat']);

    const help = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
    for (const cmdName of ['run', 'load', 'drift', 'pkce', 'proto', 'explain', 'logs', 'plugins', 'tls']) {
      assert.match(help, new RegExp(`\\b${cmdName}\\b`), `Expected "${cmdName}" in CLI --help output`);
    }
    assert.match(help, /--auth-token/);
    assert.match(help, /--allow-process-env/);
    assert.match(help, /--allow-host/);
  });

  it('keeps docs/playground.js valid & safe and keeps action.yml pinned & synchronized', () => {
    const pgJs = readFileSync('docs/playground.js', 'utf8');
    // Syntax validation without executing
    assert.doesNotThrow(() => new Function(pgJs));
    assert.doesNotMatch(pgJs, /\.innerHTML\s*=/, 'docs/playground.js must never assign innerHTML');
    assert.doesNotMatch(pgJs, /\beval\s*\(/, 'docs/playground.js must never call eval()');

    // Verify action.yml and docs/github-action/action.yml are pinned & identical
    const rootAction = readFileSync('action.yml', 'utf8');
    const docsAction = readFileSync('docs/github-action/action.yml', 'utf8');
    assert.equal(rootAction, docsAction, 'action.yml and docs/github-action/action.yml must stay synchronized');
    assert.doesNotMatch(rootAction, /default:\s*'latest'/);
  });
});

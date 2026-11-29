import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { checkOpenApiContractDrift } from '../src/core/contract-drift.js';
import { convertData, parseToml, parseXml, parseYaml, stringifyXml } from '../src/core/converters.js';
import { parseCron } from '../src/core/cron.js';
import { deriveKey } from '../src/core/crypto.js';
import { parseCurlCommand } from '../src/core/curl.js';
import { diffJsonSemantic } from '../src/core/diff.js';
import { decodeText } from '../src/core/encoding.js';
import { decodeJwt, verifyJwt } from '../src/core/jwt.js';
import { decodeProtobufWire, generatePkceBundle } from '../src/core/oauth-protobuf.js';
import { testRegex } from '../src/core/regex.js';
import { formatSecretsAsSarif, scanSecrets } from '../src/core/secrets.js';
import { isPrivateIp, validateProxyTargetUrl } from '../src/core/security.js';
import { createDevAnvilServer } from '../src/server/app.js';
import { asStringMap } from '../src/server/http-utils.js';
import { executeMcpTool } from '../src/server/mcp.js';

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
});

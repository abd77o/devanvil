import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  analyzeOAuthCallback,
  checkOpenApiContractDrift,
  createDevAnvilServer,
  DEVANVIL_VERSION,
  decodeProtobufWire,
  generatePkceBundle,
  handleMcpMessage,
  MCP_TOOLS,
  signJwt,
} from '../src/index.js';

const CLI_PATH = path.resolve(process.cwd(), 'dist', 'cli.js');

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

describe('DevAnvil v2.1: OpenAPI Contract Drift, Traffic Recorder, OAuth2 PKCE, Protobuf Wire & Load Thresholds', () => {
  const sampleSpec = [
    'openapi: 3.0.3',
    'info:',
    '  title: Orders API',
    '  version: 1.0.0',
    'paths:',
    '  /orders/{id}:',
    '    get:',
    '      responses:',
    '        "200":',
    '          content:',
    '            application/json:',
    '              schema:',
    '                $ref: "#/components/schemas/Order"',
    'components:',
    '  schemas:',
    '    Order:',
    '      type: object',
    '      required: [id, status, amount]',
    '      properties:',
    '        id: { type: integer }',
    '        status: { type: string, enum: [pending, paid, shipped] }',
    '        amount: { type: number }',
    '        email: { type: string, format: email }',
  ].join('\n');

  it('detects OpenAPI Contract Drift (compatible vs breaking/warning drift) & exposes MCP Tool #15', () => {
    const clean = checkOpenApiContractDrift({
      spec: sampleSpec,
      method: 'GET',
      path: '/orders/42',
      status: 200,
      body: JSON.stringify({ id: 42, status: 'paid', amount: 19.99, email: 'ada@example.com' }),
    });
    assert.equal(clean.matched, true);
    assert.equal(clean.compatible, true);
    assert.equal(clean.score, 100);
    assert.equal(clean.issues.length, 0);

    const drifted = checkOpenApiContractDrift({
      spec: sampleSpec,
      method: 'GET',
      path: '/orders/42',
      status: 200,
      body: JSON.stringify({ id: 'wrong-type', status: 'cancelled', email: 'not-email', secretExtra: 1 }),
    });
    assert.equal(drifted.compatible, false);
    assert.ok(drifted.issues.some((i) => i.code === 'MISSING_REQUIRED_FIELD'));
    assert.ok(drifted.issues.some((i) => i.code === 'TYPE_MISMATCH'));
    assert.ok(drifted.issues.some((i) => i.code === 'ENUM_VIOLATION'));
    assert.ok(drifted.issues.some((i) => i.code === 'FORMAT_MISMATCH'));
    assert.ok(drifted.issues.some((i) => i.code === 'UNDOCUMENTED_FIELD'));

    assert.equal(MCP_TOOLS.length, 16);
    const mcpDrift = handleMcpMessage({
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/call',
      params: {
        name: 'devanvil_check_contract_drift',
        arguments: { spec: sampleSpec, method: 'GET', path: '/orders/42', status: 200, body: '{"id":1,"status":"paid","amount":5}' },
      },
    }) as { result: { content: Array<{ text: string }>; isError?: boolean } };
    assert.ok(!mcpDrift.result.isError);
    assert.ok(mcpDrift.result.content[0]?.text.includes('"compatible": true'));
  });

  it('generates RFC 7636 PKCE (S256) bundles and verifies OAuth/OIDC callbacks & CSRF state/nonce mismatches', () => {
    const pkce = generatePkceBundle({
      authorizationEndpoint: 'https://auth.example.com/authorize',
      clientId: 'devanvil-app',
      redirectUri: 'http://localhost:4321/cb',
    });
    assert.equal(pkce.codeChallengeMethod, 'S256');
    assert.ok(pkce.codeVerifier.length >= 43);
    assert.ok(pkce.authorizationUrl?.includes(`code_challenge=${pkce.codeChallenge}`));

    const idToken = signJwt({ sub: 'u_1', nonce: pkce.nonce }, 'oidc-secret', { alg: 'HS256', expiresInSeconds: 300 });
    const goodCb = analyzeOAuthCallback(
      `http://localhost:4321/cb?code=auth_code_99&state=${pkce.state}&id_token=${idToken}`,
      {
        state: pkce.state,
        nonce: pkce.nonce,
        codeVerifier: pkce.codeVerifier,
        codeChallenge: pkce.codeChallenge,
      },
    );
    assert.equal(goodCb.valid, true);
    assert.equal(goodCb.stateMatches, true);
    assert.equal(goodCb.nonceMatches, true);
    assert.equal(goodCb.pkceChallengeVerified, true);
    assert.equal(goodCb.decodedIdToken?.payload.sub, 'u_1');

    const csrfAttack = analyzeOAuthCallback('http://localhost:4321/cb?code=abc&state=tampered', {
      state: pkce.state,
    });
    assert.equal(csrfAttack.valid, false);
    assert.equal(csrfAttack.stateMatches, false);
  });

  it('decodes raw Protobuf binary wire payloads (Hex & Base64) with optional .proto schema mapping & MCP Tool #16', () => {
    // { 1: 150 (varint), 2: "DevAnvil" (string), 3: 1 (bool) }
    const hex = '0896011208446576416e76696c1801';
    const b64 = Buffer.from(hex, 'hex').toString('base64');

    const raw = decodeProtobufWire(hex);
    assert.equal(raw.inputEncoding, 'hex');
    assert.equal(raw.fields.length, 3);
    assert.equal(raw.mappedObject?.field_1, 150);
    assert.equal(raw.mappedObject?.field_2, 'DevAnvil');

    const schema = `
      syntax = "proto3";
      message ServiceStatus {
        int32 id = 1;
        string name = 2;
        bool active = 3;
      }
    `;
    const mapped = decodeProtobufWire(b64, { protoSchema: schema });
    assert.equal(mapped.inputEncoding, 'base64');
    assert.equal(mapped.schemaMessage, 'ServiceStatus');
    assert.deepEqual(mapped.mappedObject, { id: 150, name: 'DevAnvil', active: true });

    const mcpProto = handleMcpMessage({
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/call',
      params: { name: 'devanvil_decode_protobuf', arguments: { input: hex, protoSchema: schema } },
    }) as { result: { content: Array<{ text: string }>; isError?: boolean } };
    assert.ok(!mcpProto.result.isError);
    assert.ok(mcpProto.result.content[0]?.text.includes('"name": "DevAnvil"'));
  });

  it('Server API v2.1: Traffic Recorder (redacting secrets -> OpenAPI/Mocks/Collection), Contract Drift, OAuth/Proto & Load Thresholds', async () => {
    const upstream = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 7, status: 'paid', amount: 49.5 }));
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const addr = upstream.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected port');
    const baseUpstream = `http://127.0.0.1:${addr.port}`;

    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0, allowPrivateProxy: true });
    const appInfo = await app.start();

    try {
      const health = await apiJson(appInfo.url, '/api/health');
      assert.equal(health.json.version, DEVANVIL_VERSION);
      assert.equal((await fetch(`${appInfo.url}/tools-v21.js`)).status, 200);

      // Proxy a request with sensitive Authorization header -> automatically recorded with redacted header!
      const proxied = await apiJson(appInfo.url, '/api/proxy', {
        body: {
          method: 'GET',
          url: `${baseUpstream}/orders/7`,
          headers: { Authorization: 'Bearer secret_should_redact' },
        },
      });
      assert.equal(proxied.status, 200);

      const rec = await apiJson(appInfo.url, '/api/recorder');
      const entries = rec.json.entries as Array<{ pathname: string; requestHeaders: Record<string, string> }>;
      assert.equal(entries.length, 1);
      assert.equal(entries[0]?.pathname, '/orders/7');
      assert.equal(entries[0]?.requestHeaders.Authorization, '[REDACTED]');

      // Export inferred OpenAPI 3.0.3 & mount as live mocks
      const expOpenApi = await apiJson(appInfo.url, '/api/recorder/export', { body: { mode: 'openapi' } });
      assert.equal((expOpenApi.json.spec as { openapi: string }).openapi, '3.0.3');

      const expMocks = await apiJson(appInfo.url, '/api/recorder/export', { body: { mode: 'mocks' } });
      assert.equal(expMocks.status, 201);
      assert.equal(expMocks.json.mountedCount, 1);

      // Load test CI threshold gate (passing vs failing)
      const passLoad = await apiJson(appInfo.url, '/api/load-test', {
        body: {
          url: `${baseUpstream}/orders/7`,
          totalRequests: 10,
          concurrency: 2,
          thresholds: { maxP95Ms: 5000, minRps: 1, maxErrorRatePct: 0 },
        },
      });
      assert.equal(passLoad.json.thresholdsPassed, true);

      const failLoad = await apiJson(appInfo.url, '/api/load-test', {
        body: {
          url: `${baseUpstream}/orders/7`,
          totalRequests: 6,
          concurrency: 2,
          thresholds: { minRps: 99_999_999 },
        },
      });
      assert.equal(failLoad.json.thresholdsPassed, false);
      assert.ok((failLoad.json.thresholdViolations as string[]).length >= 1);
    } finally {
      await app.stop();
      await new Promise<void>((r) => upstream.close(() => r()));
    }
  });

  it('CLI v2.1 E2E: drift, pkce & proto commands', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devanvil-v21-cli-'));
    try {
      const specFile = path.join(tmpDir, 'orders.yaml');
      await fs.writeFile(specFile, sampleSpec, 'utf8');

      const driftOut = execFileSync(
        process.execPath,
        [CLI_PATH, 'drift', specFile, 'GET', '/orders/1', '--status', '200'],
        { input: '{"id":1,"status":"paid","amount":12}', encoding: 'utf8' },
      );
      assert.equal((JSON.parse(driftOut) as { compatible: boolean }).compatible, true);

      const pkceOut = execFileSync(process.execPath, [CLI_PATH, 'pkce'], { encoding: 'utf8' });
      assert.equal((JSON.parse(pkceOut) as { codeChallengeMethod: string }).codeChallengeMethod, 'S256');

      const protoOut = execFileSync(process.execPath, [CLI_PATH, 'proto', '0896011208446576416e76696c1801'], {
        encoding: 'utf8',
      });
      assert.equal((JSON.parse(protoOut) as { mappedObject: { field_2: string } }).mappedObject.field_2, 'DevAnvil');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

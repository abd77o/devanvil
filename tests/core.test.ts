import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  analyzeEnvFile,
  analyzeLlmText,
  calculateCidr,
  checkColorContrast,
  compactContextText,
  convertData,
  decryptAesGcm,
  decodeJwt,
  decodeText,
  describeCron,
  diffJsonSemantic,
  diffText,
  encodeText,
  encryptAesGcm,
  formatSql,
  generateApiKey,
  generateAsymmetricKeyPair,
  generateCodeSnippets,
  generateNanoId,
  generatePassword,
  generateUlid,
  generateUuidV4,
  generateUuidV7,
  getNextCronRuns,
  hashText,
  hmacText,
  openApiToMockRoutes,
  parseChmod,
  parseCurlCommand,
  parseOpenApiSpec,
  parseTimestamp,
  queryJsonPath,
  runPipeline,
  scanSecrets,
  signJwt,
  testRegex,
  verifyJwt,
  type EncodingCodec,
} from '../src/index.js';

describe('Encoding & Decoding Engine', () => {
  const codecs: EncodingCodec[] = [
    'base64',
    'base64url',
    'hex',
    'url',
    'html',
    'unicode',
    'gzip-base64',
    'deflate-base64',
    'binary',
    'rot13',
  ];

  it('round-trips ASCII, HTML special chars, Arabic & Emoji across codecs', () => {
    const sample = 'Hello <DevAnvil> & "مرحبا" 🚀 100%!';
    for (const codec of codecs) {
      if (codec === 'rot13') {
        assert.equal(decodeText(encodeText('DevAnvil 2026', 'rot13'), 'rot13'), 'DevAnvil 2026');
        continue;
      }
      const encoded = encodeText(sample, codec);
      const decoded = decodeText(encoded, codec);
      assert.equal(decoded, sample, `Failed round-trip for codec ${codec}`);
    }
  });

  it('rejects malformed base64 and odd-length hex', () => {
    assert.throws(() => decodeText('not!valid!base64***', 'base64'));
    assert.throws(() => decodeText('abc', 'hex'));
  });
});

describe('Cryptography & Identity Generators', () => {
  it('computes exact SHA-256 and HMAC-SHA256 digests', () => {
    // Known NIST test vector: SHA-256("abc")
    const sha = hashText('abc', 'sha256');
    assert.equal(sha.hex, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(sha.bits, 256);

    const md5 = hashText('abc', 'md5');
    assert.ok(md5.warning && md5.warning.includes('MD5'));

    const mac = hmacText('The quick brown fox jumps over the lazy dog', 'key', 'sha256');
    assert.equal(mac.hex, 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  });

  it('encrypts and decrypts AES-256-GCM and rejects tampering or wrong passphrase', () => {
    const plaintext = 'Sensitive local config: token=xyz-123';
    const envelope = encryptAesGcm(plaintext, 'ultra-secret-pass');
    assert.ok(envelope.startsWith('v1:'));
    assert.equal(decryptAesGcm(envelope, 'ultra-secret-pass'), plaintext);

    // Wrong passphrase
    assert.throws(() => decryptAesGcm(envelope, 'wrong-pass'));
    // Tampered ciphertext character
    const tampered = envelope.slice(0, -2) + (envelope.endsWith('AA') ? 'BB' : 'AA');
    assert.throws(() => decryptAesGcm(tampered, 'ultra-secret-pass'));
  });

  it('generates CSPRNG passwords with pool guarantees and high entropy', () => {
    const res = generatePassword({ length: 24, excludeAmbiguous: true });
    assert.equal(res.password.length, 24);
    assert.ok(!/[0O1lI|`'"]/.test(res.password));
    assert.ok(res.entropyBits > 100);
    assert.equal(res.strength, 'very-strong');
  });

  it('generates valid UUIDv4, sortable RFC 9562 UUIDv7, ULID, NanoID & API keys', () => {
    const v4 = generateUuidV4();
    assert.match(v4, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const v7a = generateUuidV7(1_700_000_000_000);
    const v7b = generateUuidV7(1_700_000_001_000);
    assert.match(v7a, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.ok(v7a < v7b, 'UUIDv7 must be lexicographically time-ordered');

    const ulidA = generateUlid(1_700_000_000_000);
    const ulidB = generateUlid(1_700_000_005_000);
    assert.equal(ulidA.length, 26);
    assert.ok(ulidA < ulidB);

    assert.equal(generateNanoId(16).length, 16);
    assert.ok(generateApiKey('prod').startsWith('prod_'));
  });
});

describe('JWT Studio (HS256, RS256, ES256 & Security Audit)', () => {
  it('signs and verifies HS256, RS256, and ES256 tokens accurately', () => {
    const secret = 'test-hmac-secret-key';
    const hsToken = signJwt({ sub: 'u1', role: 'admin' }, secret, { alg: 'HS256', expiresInSeconds: 300 });
    const hsVerify = verifyJwt(hsToken, secret);
    assert.equal(hsVerify.valid, true);
    assert.equal(hsVerify.decoded.payload.sub, 'u1');

    const ecKeys = generateAsymmetricKeyPair('ec');
    const esToken = signJwt({ sub: 'u2' }, ecKeys.privateKeyPem, { alg: 'ES256', expiresInSeconds: 300 });
    assert.equal(verifyJwt(esToken, ecKeys.publicKeyPem, { allowedAlgorithms: ['ES256'] }).valid, true);

    const rsaKeys = generateAsymmetricKeyPair('rsa');
    const rsToken = signJwt({ sub: 'u3' }, rsaKeys.privateKeyPem, { alg: 'RS256', expiresInSeconds: 300 });
    assert.equal(verifyJwt(rsToken, rsaKeys.publicKeyPem, { allowedAlgorithms: ['RS256'] }).valid, true);
  });

  it('flags missing exp, expired tokens, and sensitive claims in JWT audit', () => {
    const token = signJwt({ sub: 'u1', password: 'leaked', exp: 1000 }, 'sec', { alg: 'HS256' });
    const decoded = decodeJwt(token, 2000);
    const codes = decoded.audit.map((a) => a.code);
    assert.ok(codes.includes('TOKEN_EXPIRED'));
    assert.ok(codes.includes('SENSITIVE_PAYLOAD_DATA'));
    assert.equal(verifyJwt(token, 'sec', { nowSec: 2000 }).valid, false);
  });
});

describe('Data Converters, JSONPath, SQL & Semantic Diff', () => {
  it('converts JSON <-> YAML <-> TOML <-> CSV -> TypeScript & JSON Schema', () => {
    const obj = {
      name: 'devanvil',
      port: 4321,
      offline: true,
      server: { host: '127.0.0.1', retries: 3 },
      tags: ['cli', 'studio'],
    };
    const json = JSON.stringify(obj);
    const yaml = convertData(json, 'json', 'yaml');
    const backFromYaml = JSON.parse(convertData(yaml, 'yaml', 'json'));
    assert.deepEqual(backFromYaml, obj);

    const toml = convertData(json, 'json', 'toml');
    const backFromToml = JSON.parse(convertData(toml, 'toml', 'json'));
    assert.deepEqual(backFromToml, obj);

    const csv = convertData('[{"id":1,"name":"Ada, L."},{"id":2,"name":"Grace"}]', 'json', 'csv');
    const backCsv = JSON.parse(convertData(csv, 'csv', 'json'));
    assert.deepEqual(backCsv, [
      { id: 1, name: 'Ada, L.' },
      { id: 2, name: 'Grace' },
    ]);

    const ts = convertData(json, 'json', 'typescript');
    assert.ok(ts.includes('export interface Root'));
    assert.ok(ts.includes('export interface Server'));

    const schema = JSON.parse(convertData('{"email":"a@b.com","count":5}', 'json', 'jsonschema'));
    assert.equal(schema.properties.email.format, 'email');
    assert.equal(schema.properties.count.type, 'integer');
  });

  it('evaluates JSONPath queries and formats SQL preserving literals', () => {
    const data = { store: { books: [{ id: 1, title: 'A' }, { id: 2, title: 'B' }] } };
    assert.deepEqual(queryJsonPath(data, '$.store.books[*].title'), ['A', 'B']);
    assert.deepEqual(queryJsonPath(data, '$..id'), [1, 2]);

    const formatted = formatSql("select id, name from users where bio = 'select from where' and active = true");
    assert.ok(formatted.includes("'select from where'"));
    assert.ok(formatted.includes('\nFROM users'));
    assert.ok(formatted.includes('\nWHERE'));
  });

  it('computes accurate line diff and order-independent Semantic JSON diff', () => {
    const td = diffText('a\nb\nc', 'a\nx\nc\nd');
    assert.equal(td.stats.added, 2);
    assert.equal(td.stats.removed, 1);

    const same = diffJsonSemantic('{"a":1,"b":2}', '{"b":2,"a":1}');
    assert.equal(same.equal, true);

    const changed = diffJsonSemantic('{"a":1,"arr":[1,2]}', '{"a":2,"arr":[1,2,3],"extra":true}');
    assert.equal(changed.equal, false);
    assert.equal(changed.summary.added, 2);
    assert.equal(changed.summary.changed, 1);
  });
});

describe('Regex, Cron, Timestamp, CIDR, Chmod, Color, cURL & Pipelines', () => {
  it('tests regex with named groups, replacement, and explanation', () => {
    const res = testRegex('(?<k>[a-z]+)=(?<v>\\d+)', 'g', 'a=10 b=20', { replacement: '$<k>:$<v>' });
    assert.equal(res.matchCount, 2);
    assert.equal(res.matches[0]?.namedGroups.k, 'a');
    assert.equal(res.replaced, 'a:10 b:20');
    assert.equal(res.redos.risk, 'safe');
    assert.ok(res.explanation.length > 0);
  });

  it('parses Cron expressions and computes exact UTC next runs', () => {
    const from = new Date('2026-11-28T10:00:00.000Z');
    const runs = getNextCronRuns('*/15 10 * * *', 3, from);
    assert.deepEqual(runs.nextRuns, [
      '2026-11-28T10:15:00.000Z',
      '2026-11-28T10:30:00.000Z',
      '2026-11-28T10:45:00.000Z',
    ]);
    assert.ok(describeCron('*/5 * * * *').includes('Every 5 minutes'));

    const ts = parseTimestamp('1700000000');
    assert.equal(ts.detectedFormat, 'Unix Seconds');
    assert.equal(ts.isoUtc, '2023-11-14T22:13:20.000Z');
  });

  it('computes CIDR subnets, chmod modes, WCAG contrast, cURL snippets & multi-step pipelines', () => {
    const cidr = calculateCidr('192.168.1.42/24');
    assert.equal(cidr.networkAddress, '192.168.1.0');
    assert.equal(cidr.broadcastAddress, '192.168.1.255');
    assert.equal(cidr.usableHosts, 254);
    assert.equal(cidr.isPrivate, true);

    assert.equal(parseChmod('755').symbolic, 'rwxr-xr-x');
    assert.equal(parseChmod('rw-r--r--').octal, '644');

    const contrast = checkColorContrast('#FFFFFF', '#000000');
    assert.equal(contrast.ratio, 21);
    assert.equal(contrast.aaaNormal, true);

    const parsedCurl = parseCurlCommand(`curl -X POST https://api.example.com/v1/items -H "Authorization: Bearer tok" -d '{"x":1}'`);
    assert.equal(parsedCurl.method, 'POST');
    assert.equal(parsedCurl.headers['Authorization'], 'Bearer tok');
    const snippets = generateCodeSnippets(parsedCurl);
    assert.ok(snippets.fetch.includes('fetch('));
    assert.ok(snippets.python.includes('requests.request'));
    assert.ok(snippets.go.includes('http.NewRequest'));

    const b64 = encodeText('{"b":2,"a":1}', 'base64');
    const pipe = runPipeline(b64, [
      { op: 'base64_decode' },
      { op: 'json_sort' },
      { op: 'json_minify' },
    ]);
    assert.equal(pipe.succeeded, true);
    assert.equal(pipe.output, '{"a":1,"b":2}');
  });

  it('detects & redacts leaked secrets and validates .env drift against .env.example', () => {
    const sample = [
      'AWS_KEY=AKIAIOSFODNN7EXAMPLE',
      'DB=postgres://admin:SuperSecret99@db.local:5432/prod',
      'SAFE=hello',
    ].join('\n');
    const scan = scanSecrets(sample);
    assert.equal(scan.clean, false);
    assert.ok(scan.totalFindings >= 2);
    assert.ok(scan.redactedText.includes('[REDACTED:AWS_ACCESS_KEY]'));
    assert.ok(scan.redactedText.includes('[REDACTED:DB_URI_CREDS]'));
    assert.ok(!scan.redactedText.includes('SuperSecret99'));

    const envRes = analyzeEnvFile('PORT=4321\nPORT=8080\nNAME=unquoted value', 'PORT=4321\nDATABASE_URL=postgres://x');
    assert.deepEqual(envRes.missingFromTarget, ['DATABASE_URL']);
    assert.ok(envRes.issues.some((i) => i.message.includes('Duplicate key')));
    assert.ok(envRes.issues.some((i) => i.message.includes('Unquoted whitespace')));
  });

  it('parses OpenAPI 3.0 YAML with $ref schemas and synthesizes live Mock routes', () => {
    const spec = `openapi: 3.0.3
info:
  title: Demo Store
  version: 1.2.0
paths:
  /pets/{petId}:
    get:
      summary: Find pet
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Pet"
components:
  schemas:
    Pet:
      type: object
      properties:
        petId:
          type: string
        email:
          type: string
          format: email
`;
    const parsed = parseOpenApiSpec(spec);
    assert.equal(parsed.title, 'Demo Store');
    assert.equal(parsed.endpointCount, 1);
    assert.equal(parsed.endpoints[0]?.mockPath, '/pets/:petId');
    const routes = openApiToMockRoutes(parsed);
    assert.equal(routes.length, 1);
    assert.ok(routes[0]!.body!.includes('{{param.petId}}'));
    assert.ok(routes[0]!.body!.includes('ada@devanvil.local'));
  });

  it('estimates BPE LLM tokens across scripts and compacts redundant context cleanly', () => {
    const analysis = analyzeLlmText('Hello DevAnvil مرحبا بالعالم const x = { a: 1 };');
    assert.ok(analysis.estimatedBaseTokens > 5);
    assert.ok(analysis.models.length >= 6);

    const compact = compactContextText('// comment line\nconst a = 1;   \n\n\nconst b = 2;', { stripLineComments: true });
    assert.ok(compact.tokensSaved > 0);
    assert.ok(!compact.compacted.includes('// comment line'));
  });
});

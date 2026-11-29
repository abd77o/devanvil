import { performance } from 'node:perf_hooks';
import {
  analyzeLlmText,
  analyzeLogs,
  analyzeSqlExplain,
  convertData,
  createDevAnvilServer,
  DEVANVIL_VERSION,
  diffJsonSemantic,
  diffText,
  generateUuidV7,
  getNextCronRuns,
  handleMcpMessage,
  importPostmanCollection,
  parseOpenApiSpec,
  runPipeline,
  scanSecrets,
  signJwt,
  testRegex,
  verifyJwt,
} from '../dist/index.js';

function bench(name, iterations, fn) {
  // Warmup
  for (let i = 0; i < Math.min(20, iterations); i++) fn();
  const start = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const elapsedMs = performance.now() - start;
  const opsPerSec = Math.round((iterations / elapsedMs) * 1000);
  const avgUs = Math.round((elapsedMs / iterations) * 1000 * 10) / 10;
  return { name, iterations, elapsedMs: Math.round(elapsedMs * 10) / 10, opsPerSec, avgUs };
}

const sampleJson = JSON.stringify({
  service: 'devanvil',
  version: '1.1.0',
  server: { host: '127.0.0.1', port: 4321, tls: false },
  endpoints: Array.from({ length: 10 }, (_, i) => ({ path: `/v1/item/${i}`, auth: true, rateLimit: 100 })),
});
const sampleJwt = signJwt({ sub: 'bench-user', role: 'admin' }, 'bench-secret-key', { alg: 'HS256', expiresInSeconds: 3600 });
const bigLeft = Array.from({ length: 1500 }, (_, i) => `line ${i}: const value_${i} = ${i};`).join('\n');
const bigRight = bigLeft.replace('line 750: const value_750 = 750;', 'line 750: const value_750 = 9999;\n// added line');
const sampleOpenApi = `openapi: 3.0.3
info:
  title: Bench API
  version: 1.0.0
paths:
  /users/{id}:
    get:
      summary: Get user
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  id:
                    type: string
                    format: uuid
                  email:
                    type: string
                    format: email
`;
// devanvil-ignore-next-line (intentional synthetic benchmark fixture for secret scanner)
const sampleSecretLog = `INFO boot ok\nAWS_KEY=AKIAIOSFODNN7EXAMPLE\nDB=postgres://admin:supersecret99@db.internal:5432/app\nEND`;
const samplePrompt = 'DevAnvil is a zero-dependency local-first developer studio. '.repeat(200);

const samplePostman = JSON.stringify({
  info: { name: 'Bench Collection', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  item: [
    {
      name: 'Get Order',
      request: { method: 'GET', url: { raw: '{{BASE_URL}}/v1/orders/42' }, header: [{ key: 'Accept', value: 'application/json' }] },
      response: [{ name: '200 OK', code: 200, body: '{"id":42,"ok":true}' }],
    },
  ],
});

const sampleExplain = JSON.stringify([
  {
    'Planning Time': 0.4,
    'Execution Time': 95.0,
    Plan: { 'Node Type': 'Seq Scan', 'Relation Name': 'orders', 'Actual Total Time': 94.2, 'Actual Rows': 2000, 'Plan Rows': 100, 'Actual Loops': 1 },
  },
]);
const sampleLogs = '{"level":"error","msg":"Timeout 550e8400-e29b-41d4-a716-446655440000 after 500ms","status":503,"latencyMs":500}\n'.repeat(20);

const results = [
  bench('UUIDv7 generation (RFC 9562)', 50_000, () => generateUuidV7()),
  bench('JWT HS256 verify (timing-safe)', 10_000, () => verifyJwt(sampleJwt, 'bench-secret-key')),
  bench('JSON -> YAML conversion', 5_000, () => convertData(sampleJson, 'json', 'yaml')),
  bench('Semantic JSON Diff', 5_000, () => diffJsonSemantic(sampleJson, sampleJson.replace('4321', '8080'))),
  bench('1,500-line LCS Diff (prefix/suffix opt)', 1_000, () => diffText(bigLeft, bigRight)),
  bench('Regex VM-guarded match + ReDoS check', 200, () => testRegex('(?<k>[a-z]+)=(?<v>\\d+)', 'g', 'a=1 b=2 c=3')),
  bench('Cron next-10 (sparse leap-day 29 Feb)', 5_000, () => getNextCronRuns('0 0 29 2 *', 5, new Date('2026-01-01T00:00:00Z'))),
  bench('Secret Scanner + Redaction (18 rules)', 2_000, () => scanSecrets(sampleSecretLog)),
  bench('OpenAPI 3.0 YAML -> Mock synthesis', 2_000, () => parseOpenApiSpec(sampleOpenApi)),
  bench('Postman v2.1 Import -> Requests + Mocks', 5_000, () => importPostmanCollection(samplePostman)),
  bench('SQL EXPLAIN Plan + Bottleneck Analyzer', 10_000, () => analyzeSqlExplain(sampleExplain)),
  bench('Structured Log Fingerprinting (20 lines)', 5_000, () => analyzeLogs(sampleLogs)),
  bench('MCP JSON-RPC Tool Call (UUIDv7 batch)', 20_000, () => handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'devanvil_generate_id', arguments: { kind: 'uuidv7', count: 5 } } })),
  bench('LLM Token Estimator (~2.5k tokens)', 1_000, () => analyzeLlmText(samplePrompt)),
  bench('3-step Pipeline (trim -> sort -> yaml)', 2_000, () => runPipeline(sampleJson, [{ op: 'trim' }, { op: 'json_sort' }, { op: 'json_to_yaml' }])),
];

// Live HTTP server throughput check (cached static asset + /mock/health)
const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
const info = await app.start();
try {
  // Warm cache
  await fetch(`${info.url}/app.js`);
  const httpStart = performance.now();
  const httpIters = 200;
  for (let i = 0; i < httpIters; i++) {
    const r = await fetch(`${info.url}/mock/health`);
    await r.text();
  }
  const httpMs = performance.now() - httpStart;
  results.push({
    name: 'HTTP Live Mock Endpoint (/mock/health)',
    iterations: httpIters,
    elapsedMs: Math.round(httpMs * 10) / 10,
    opsPerSec: Math.round((httpIters / httpMs) * 1000),
    avgUs: Math.round((httpMs / httpIters) * 1000 * 10) / 10,
  });
} finally {
  await app.stop();
}

console.log(`\nDevAnvil v${DEVANVIL_VERSION} Performance Benchmark (Node ${process.version})\n`);
console.log('| Benchmark | Ops / sec | Avg Latency |');
console.log('| :--- | ---: | ---: |');
for (const r of results) {
  const lat = r.avgUs >= 1000 ? `${(r.avgUs / 1000).toFixed(2)} ms` : `${r.avgUs.toFixed(1)} µs`;
  console.log(`| ${r.name} | ${r.opsPerSec.toLocaleString()} | ${lat} |`);
}
console.log('');

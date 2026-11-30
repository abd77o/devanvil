/**
 * Programmatic ESM SDK quickstart for DevAnvil (0 runtime dependencies, 16 MCP tools).
 * Run after `npm run build`:
 *   node examples/sdk-quickstart.mjs
 */
import { readFileSync } from 'node:fs';
import {
  analyzeLlmText,
  analyzeLogs,
  analyzeSqlExplain,
  generateUuidV7,
  handleMcpMessage,
  openApiToMockRoutes,
  parseOpenApiSpec,
  scanSecrets,
  signJwt,
  verifyJwt,
} from '../dist/index.js';

// 1. Sortable RFC 9562 UUIDv7
console.log('UUIDv7:', generateUuidV7());

// 2. Sign & verify HS256 JWT
const token = signJwt({ sub: 'usr_42', role: 'admin' }, 'demo-secret', { alg: 'HS256', expiresInSeconds: 300 });
console.log('JWT valid:', verifyJwt(token, 'demo-secret').valid);

// 3. Parse OpenAPI YAML -> ready-to-mount Mock Routes
const spec = readFileSync(new URL('./petstore-openapi.yaml', import.meta.url), 'utf8');
const parsed = parseOpenApiSpec(spec);
const routes = openApiToMockRoutes(parsed);
console.log(`OpenAPI "${parsed.title}" -> ${routes.length} mock routes:`, routes.map((r) => `${r.method} /mock${r.path}`));

// 4. Offline Secret Scan & Redact
const syntheticLog = `DB=postgres://admin:SuperSecret99@db.local:5432/prod`;
const scan = scanSecrets(syntheticLog);
console.log('Redacted:', scan.redactedText);

// 5. SQL EXPLAIN Bottleneck Detection (v2.0)
const sqlReport = analyzeSqlExplain('|--SCAN TABLE orders\n`--USE TEMP B-TREE FOR ORDER BY');
console.log('SQL Explain insights:', sqlReport.insights.map((i) => i.title));

// 6. Structured Log Error Fingerprinting & P95 Latency (v2.0)
const logReport = analyzeLogs(
  [
    '{"level":"error","msg":"Timeout for 550e8400-e29b-41d4-a716-446655440000 after 501ms","latencyMs":501}',
    '{"level":"error","msg":"Timeout for 123e4567-e89b-12d3-a456-426614174000 after 515ms","latencyMs":515}',
  ].join('\n'),
);
console.log('Log top error:', logReport.topErrors[0]);

// 7. Offline LLM Token Estimate & MCP Tool List (14 tools)
const llm = analyzeLlmText('DevAnvil v2.0 runs 100% offline with zero runtime dependencies.');
const mcpList = handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
console.log('Estimated tokens:', llm.estimatedBaseTokens, '| MCP tools:', mcpList.result.tools.length);

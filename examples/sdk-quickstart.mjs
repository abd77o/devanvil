/**
 * Programmatic ESM SDK quickstart for DevAnvil (0 runtime dependencies).
 * Run after `npm run build`:
 *   node examples/sdk-quickstart.mjs
 */
import { readFileSync } from 'node:fs';
import {
  analyzeLlmText,
  generateUuidV7,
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

// 5. Offline LLM Token Estimate
const llm = analyzeLlmText('DevAnvil runs 100% offline with zero runtime dependencies.');
console.log('Estimated tokens:', llm.estimatedBaseTokens);

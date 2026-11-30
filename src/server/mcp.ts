import { existsSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import * as readline from 'node:readline';
import { checkOpenApiContractDrift } from '../core/contract-drift.js';
import { convertData, type DataFormat } from '../core/converters.js';
import { describeCron, getNextCronRuns } from '../core/cron.js';
import { generateApiKey, generateNanoId, generateUlid, generateUuidV4, generateUuidV7 } from '../core/crypto.js';
import { diffJsonSemantic, diffText } from '../core/diff.js';
import { decodeJwt, verifyJwt, type JwtAlgorithm } from '../core/jwt.js';
import { analyzeLlmText, compactContextText } from '../core/llm-tokens.js';
import { analyzeLogs } from '../core/log-analyzer.js';
import { decodeProtobufWire } from '../core/oauth-protobuf.js';
import { openApiToMockRoutes, parseOpenApiSpec } from '../core/openapi.js';
import { testRegex } from '../core/regex.js';
import { analyzeEnvFile, formatSecretsAsSarif, scanDirectory, scanSecrets } from '../core/secrets.js';
import { safeJsonParse } from '../core/security.js';
import { analyzeSqlExplain } from '../core/sql-explain.js';
import { inspectPemCertificates } from '../core/tls.js';
import { DEVANVIL_VERSION } from '../core/version.js';

export interface McpExecutionContext {
  transport?: 'stdio' | 'http';
  /** When set over HTTP transport, restricts filesystem-scanning tools to paths inside this root. */
  workspaceRoot?: string;
  /** Explicitly controls whether filesystem-touching tools (devanvil_scan_directory) may run over HTTP. */
  allowFilesystemTools?: boolean;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_VERSION = DEVANVIL_VERSION;

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'devanvil_scan_secrets',
    description: 'Scan text, code, diffs, or logs offline for leaked secrets (18 provider rules + Shannon entropy) and return safe redacted output.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Raw text, code, or log snippet to scan.' },
        checkHighEntropy: { type: 'boolean', description: 'Enable Shannon entropy scan for unknown secret assignments (default true).' },
      },
      required: ['input'],
    },
  },
  {
    name: 'devanvil_scan_directory',
    description: 'Recursively scan a local directory for leaked secrets (respects .gitignore, skips binaries/node_modules) and optionally return SARIF 2.1.0.',
    inputSchema: {
      type: 'object',
      properties: {
        directory: { type: 'string', description: 'Path to directory or file to scan.' },
        sarif: { type: 'boolean', description: 'Return SARIF 2.1.0 JSON format for GitHub Code Scanning.' },
      },
      required: ['directory'],
    },
  },
  {
    name: 'devanvil_check_env',
    description: 'Validate a .env file for duplicate keys, unquoted spaces, syntax errors, and missing keys compared to .env.example.',
    inputSchema: {
      type: 'object',
      properties: {
        env: { type: 'string', description: 'Contents of .env file.' },
        example: { type: 'string', description: 'Optional contents of .env.example schema.' },
      },
      required: ['env'],
    },
  },
  {
    name: 'devanvil_openapi_to_mocks',
    description: 'Parse an OpenAPI 3.x / Swagger 2.0 YAML or JSON spec (circular-$ref safe) and synthesize realistic Mock routes and cURL snippets.',
    inputSchema: {
      type: 'object',
      properties: {
        spec: { type: 'string', description: 'OpenAPI YAML or JSON document.' },
      },
      required: ['spec'],
    },
  },
  {
    name: 'devanvil_jwt_audit',
    description: 'Decode a JWT offline, run an automated security audit (alg:none, missing exp, expired, sensitive claims), and optionally verify HS/RS/ES signature.',
    inputSchema: {
      type: 'object',
      properties: {
        token: { type: 'string', description: 'Compact JWT string (header.payload.signature).' },
        secretOrKey: { type: 'string', description: 'Optional HMAC secret or PEM public key to cryptographically verify.' },
        algorithms: { type: 'array', items: { type: 'string' }, description: 'Optional algorithm allowlist (e.g. ["HS256"]).' },
      },
      required: ['token'],
    },
  },
  {
    name: 'devanvil_regex_test',
    description: 'Analyze a regular expression for catastrophic ReDoS risk statically and execute it inside an isolated 250ms node:vm sandbox.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regex pattern.' },
        flags: { type: 'string', description: 'Regex flags (default "g").' },
        text: { type: 'string', description: 'Test text to run the pattern against.' },
      },
      required: ['pattern', 'text'],
    },
  },
  {
    name: 'devanvil_convert_data',
    description: 'Convert structured data between json, yaml, toml, csv, xml, query, typescript interfaces, and json-schema offline.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Input data text.' },
        from: { type: 'string', enum: ['json', 'yaml', 'toml', 'csv', 'xml', 'query'] },
        to: { type: 'string', enum: ['json', 'json-minified', 'yaml', 'toml', 'csv', 'xml', 'query', 'typescript', 'json-schema'] },
      },
      required: ['input', 'from', 'to'],
    },
  },
  {
    name: 'devanvil_semantic_diff',
    description: 'Compute order-independent Semantic JSON Structural Diff or line-by-line LCS diff between two payloads.',
    inputSchema: {
      type: 'object',
      properties: {
        left: { type: 'string', description: 'Original text or JSON.' },
        right: { type: 'string', description: 'Modified text or JSON.' },
        mode: { type: 'string', enum: ['json', 'text'], description: 'Diff mode (default "json").' },
      },
      required: ['left', 'right'],
    },
  },
  {
    name: 'devanvil_llm_tokens',
    description: 'Estimate offline BPE tokens & multi-model API costs across English/Arabic/CJK/code, and optionally compact redundant whitespace/comments.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Prompt or context text.' },
        compact: { type: 'boolean', description: 'Also run Smart Context Compactor.' },
        stripLineComments: { type: 'boolean', description: 'Strip // and # comments when compacting.' },
      },
      required: ['input'],
    },
  },
  {
    name: 'devanvil_generate_id',
    description: 'Generate CSPRNG identifiers offline: RFC 9562 sortable UUIDv7, UUIDv4, ULID, NanoID, or prefixed API keys.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['uuidv7', 'uuidv4', 'ulid', 'nanoid', 'apikey'] },
        count: { type: 'number', description: 'Number of IDs to generate (1-50, default 5).' },
        prefix: { type: 'string', description: 'Prefix for apikey kind (default "da_live").' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'devanvil_cron_explain',
    description: 'Describe a 5-field or 6-field Cron expression in plain English and compute the next UTC scheduled runs.',
    inputSchema: {
      type: 'object',
      properties: {
        expression: { type: 'string', description: 'Cron expression (e.g. "0 9 * * MON-FRI" or "@daily").' },
        count: { type: 'number', description: 'How many upcoming UTC runs to compute (1-25, default 5).' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'devanvil_inspect_cert',
    description: 'Inspect one or more PEM-encoded X.509 SSL/TLS certificates completely offline (subject, issuer, SANs, expiry, warnings, SHA-256 fingerprint).',
    inputSchema: {
      type: 'object',
      properties: {
        pem: { type: 'string', description: 'PEM certificate string containing -----BEGIN CERTIFICATE-----.' },
      },
      required: ['pem'],
    },
  },
  {
    name: 'devanvil_explain_sql',
    description: 'Analyze PostgreSQL EXPLAIN (ANALYZE, FORMAT JSON) or SQLite EXPLAIN QUERY PLAN output offline to compute exclusive node times and detect bottlenecks (Seq Scan, Disk Sort, Cardinality Drift).',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'PostgreSQL EXPLAIN JSON or SQLite EXPLAIN QUERY PLAN text.' },
      },
      required: ['input'],
    },
  },
  {
    name: 'devanvil_analyze_logs',
    description: 'Analyze NDJSON/JSONL or text application/server logs offline: level breakdown, HTTP status classes, latency P50/P95/P99, deduplicated error fingerprints, and leaked secret count.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Raw log lines (NDJSON, Pino, Winston, Nginx, or plain text).' },
      },
      required: ['input'],
    },
  },
  {
    name: 'devanvil_check_contract_drift',
    description: 'Validate a real API response (method, path, HTTP status, JSON body) against an OpenAPI 3.x / Swagger 2.0 contract to detect breaking schema drift, missing required fields, type/enum/format mismatches, and undocumented fields.',
    inputSchema: {
      type: 'object',
      properties: {
        spec: { type: 'string', description: 'OpenAPI 3.x or Swagger 2.0 YAML/JSON specification.' },
        method: { type: 'string', description: 'HTTP method (GET, POST, PUT, DELETE, etc.).' },
        path: { type: 'string', description: 'Actual request path (e.g. /pets/42).' },
        status: { type: 'number', description: 'Actual HTTP status code (e.g. 200).' },
        body: { type: 'string', description: 'Actual JSON response body string.' },
      },
      required: ['spec', 'method', 'path', 'status', 'body'],
    },
  },
  {
    name: 'devanvil_decode_protobuf',
    description: 'Decode raw Protobuf binary wire payloads (hex or base64) offline without external tools, with optional .proto schema mapping for named fields and ZigZag/float/double/nested message decoding.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Raw Protobuf payload encoded as hex or base64.' },
        protoSchema: { type: 'string', description: 'Optional .proto message schema text to map field numbers to names & types.' },
        messageName: { type: 'string', description: 'Optional root message name in protoSchema.' },
      },
      required: ['input'],
    },
  },
];

function reqString(args: Record<string, unknown>, key: string): string {
  const val = args[key];
  if (typeof val !== 'string') {
    throw new Error(`Argument "${key}" must be a string`);
  }
  return val;
}

export function executeMcpTool(
  name: string,
  rawArgs: Record<string, unknown> | undefined,
  ctx: McpExecutionContext = {},
): unknown {
  const args = rawArgs ?? {};
  switch (name) {
    case 'devanvil_scan_secrets':
      return scanSecrets(reqString(args, 'input'), {
        checkHighEntropy: args.checkHighEntropy !== false,
      });

    case 'devanvil_scan_directory': {
      const requestedDir = reqString(args, 'directory');
      if (ctx.transport === 'http') {
        if (ctx.allowFilesystemTools === false) {
          throw new Error(
            'devanvil_scan_directory is disabled on unauthenticated network HTTP MCP endpoints (use stdio MCP or start with --auth-token)',
          );
        }
        const root = resolve(ctx.workspaceRoot ?? process.cwd());
        const realRoot = existsSync(root) ? realpathSync(root) : root;
        const resolvedTarget = resolve(root, requestedDir);
        if (!existsSync(resolvedTarget)) {
          throw new Error(`Directory not found inside workspace root: ${requestedDir}`);
        }
        const realTarget = realpathSync(resolvedTarget);
        if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
          throw new Error('Blocked path outside workspace root on HTTP MCP transport');
        }
        const scan = scanDirectory(realTarget);
        return args.sarif === true ? formatSecretsAsSarif(scan.findings, MCP_SERVER_VERSION) : scan;
      }
      const scan = scanDirectory(requestedDir);
      if (args.sarif === true) {
        return formatSecretsAsSarif(scan.findings, MCP_SERVER_VERSION);
      }
      return scan;
    }

    case 'devanvil_check_env':
      return analyzeEnvFile(
        reqString(args, 'env'),
        typeof args.example === 'string' ? args.example : undefined,
      );

    case 'devanvil_openapi_to_mocks': {
      const parsed = parseOpenApiSpec(reqString(args, 'spec'));
      return { spec: parsed, mockRoutes: openApiToMockRoutes(parsed) };
    }

    case 'devanvil_jwt_audit': {
      const token = reqString(args, 'token');
      const decoded = decodeJwt(token);
      if (typeof args.secretOrKey === 'string' && args.secretOrKey.length > 0) {
        const algs = Array.isArray(args.algorithms)
          ? (args.algorithms.filter((a) => typeof a === 'string') as JwtAlgorithm[])
          : undefined;
        return { decoded, verification: verifyJwt(token, args.secretOrKey, algs ? { allowedAlgorithms: algs } : undefined) };
      }
      return decoded;
    }

    case 'devanvil_regex_test':
      return testRegex(
        reqString(args, 'pattern'),
        typeof args.flags === 'string' ? args.flags : 'g',
        reqString(args, 'text'),
      );

    case 'devanvil_convert_data': {
      const rawTo = reqString(args, 'to');
      const isMinified = rawTo === 'json-minified';
      const normalizedTo = (isMinified ? 'json' : rawTo === 'json-schema' ? 'jsonschema' : rawTo) as DataFormat;
      return {
        output: convertData(
          reqString(args, 'input'),
          reqString(args, 'from') as 'json' | 'yaml' | 'toml' | 'csv' | 'xml' | 'query',
          normalizedTo,
          isMinified ? { minify: true } : undefined,
        ),
      };
    }

    case 'devanvil_semantic_diff': {
      const left = reqString(args, 'left');
      const right = reqString(args, 'right');
      return args.mode === 'text' ? diffText(left, right) : diffJsonSemantic(left, right);
    }

    case 'devanvil_llm_tokens': {
      const text = reqString(args, 'input');
      const analysis = analyzeLlmText(text);
      if (args.compact === true) {
        return {
          analysis,
          compaction: compactContextText(text, {
            stripLineComments: args.stripLineComments === true,
          }),
        };
      }
      return analysis;
    }

    case 'devanvil_generate_id': {
      const kind = reqString(args, 'kind');
      const count = Math.min(Math.max(typeof args.count === 'number' ? Math.trunc(args.count) : 5, 1), 50);
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        if (kind === 'uuidv7') ids.push(generateUuidV7());
        else if (kind === 'uuidv4') ids.push(generateUuidV4());
        else if (kind === 'ulid') ids.push(generateUlid());
        else if (kind === 'nanoid') ids.push(generateNanoId(21));
        else if (kind === 'apikey') ids.push(generateApiKey(typeof args.prefix === 'string' ? args.prefix : 'da_live'));
        else throw new Error(`Unsupported ID kind "${kind}"`);
      }
      return { kind, count: ids.length, ids };
    }

    case 'devanvil_cron_explain': {
      const expr = reqString(args, 'expression');
      const count = Math.min(Math.max(typeof args.count === 'number' ? Math.trunc(args.count) : 5, 1), 25);
      return {
        expression: expr,
        description: describeCron(expr),
        nextRunsUtc: getNextCronRuns(expr, count),
      };
    }

    case 'devanvil_inspect_cert': {
      const certs = inspectPemCertificates(reqString(args, 'pem'));
      return { count: certs.length, certificates: certs };
    }

    case 'devanvil_explain_sql':
      return analyzeSqlExplain(reqString(args, 'input'));

    case 'devanvil_analyze_logs':
      return analyzeLogs(reqString(args, 'input'));

    case 'devanvil_check_contract_drift':
      return checkOpenApiContractDrift({
        spec: reqString(args, 'spec'),
        method: reqString(args, 'method'),
        path: reqString(args, 'path'),
        status: typeof args.status === 'number' ? args.status : 200,
        body: reqString(args, 'body'),
      });

    case 'devanvil_decode_protobuf':
      return decodeProtobufWire(reqString(args, 'input'), {
        protoSchema: typeof args.protoSchema === 'string' ? args.protoSchema : undefined,
        messageName: typeof args.messageName === 'string' ? args.messageName : undefined,
      });

    default:
      throw new Error(`Unknown MCP tool: "${name}"`);
  }
}

/**
 * Pure JSON-RPC 2.0 dispatcher for DevAnvil MCP Server.
 * Returns null for notifications (which must not emit a response per JSON-RPC 2.0).
 */
export function handleMcpMessage(msg: JsonRpcRequest, ctx: McpExecutionContext = {}): JsonRpcResponse | null {
  const isNotification = msg.id === undefined;
  const id = msg.id ?? null;

  if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') {
    return null;
  }

  try {
    if (msg.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: 'devanvil',
            version: MCP_SERVER_VERSION,
          },
        },
      };
    }

    if (msg.method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (msg.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };
    }

    if (msg.method === 'tools/call') {
      const params = msg.params ?? {};
      const toolName = typeof params.name === 'string' ? params.name : '';
      const toolArgs =
        params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};
      try {
        const result = executeMcpTool(toolName, toolArgs, ctx);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            isError: false,
          },
        };
      } catch (toolErr) {
        const message = toolErr instanceof Error ? toolErr.message : String(toolErr);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: `Error: ${message}` }],
            isError: true,
          },
        };
      }
    }

    if (isNotification) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${msg.method}` },
    };
  } catch (err) {
    if (isNotification) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
    };
  }
}

/**
 * Starts DevAnvil as a zero-dependency MCP Server over stdio (newline-delimited JSON-RPC 2.0).
 * Compatible with Claude Desktop, Claude Code, Cursor, Windsurf, and VS Code Copilot.
 */
export function startMcpStdioServer(): void {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    if (Buffer.byteLength(line, 'utf8') > 4 * 1024 * 1024) {
      const resp: JsonRpcResponse = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Message exceeds 4 MB limit' },
      };
      process.stdout.write(`${JSON.stringify(resp)}\n`);
      return;
    }

    let parsed: JsonRpcRequest;
    try {
      parsed = safeJsonParse<JsonRpcRequest>(line, 4 * 1024 * 1024);
    } catch {
      const resp: JsonRpcResponse = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      };
      process.stdout.write(`${JSON.stringify(resp)}\n`);
      return;
    }

    if (!parsed || typeof parsed !== 'object' || typeof parsed.method !== 'string') {
      const resp: JsonRpcResponse = {
        jsonrpc: '2.0',
        id: parsed && 'id' in parsed ? (parsed.id ?? null) : null,
        error: { code: -32600, message: 'Invalid JSON-RPC request' },
      };
      process.stdout.write(`${JSON.stringify(resp)}\n`);
      return;
    }

    const response = handleMcpMessage(parsed);
    if (response) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  });
}

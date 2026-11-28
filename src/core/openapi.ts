import { parseYaml } from './converters.js';
import { generateCodeSnippets } from './curl.js';
import { isDangerousKey, safeJsonParse } from './security.js';
import type { MockRouteInput } from '../server/mock-store.js';

export interface OpenApiEndpoint {
  method: string;
  openApiPath: string;
  mockPath: string;
  operationId?: string;
  summary: string;
  tags: string[];
  responseStatus: number;
  sampleResponse: unknown;
  sampleRequestBody?: unknown;
  curlExample: string;
}

export interface ParsedOpenApiResult {
  title: string;
  version: string;
  specVersion: string;
  baseUrl: string;
  endpointCount: number;
  endpoints: OpenApiEndpoint[];
}

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;

function resolveJsonPointer(root: Record<string, unknown>, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  const segments = ref
    .slice(2)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur: unknown = root;
  for (const seg of segments) {
    if (isDangerousKey(seg)) return undefined;
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    const obj = cur as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(obj, seg)) return undefined;
    cur = obj[seg];
  }
  return cur;
}

function synthesizeExample(
  schema: unknown,
  root: Record<string, unknown>,
  depth = 0,
  visitedRefs = new Set<string>(),
): unknown {
  if (depth > 10 || !schema || typeof schema !== 'object') return null;
  const s = schema as Record<string, unknown>;

  if (typeof s.$ref === 'string') {
    if (visitedRefs.has(s.$ref)) return { $circularRef: s.$ref };
    const resolved = resolveJsonPointer(root, s.$ref);
    if (!resolved) return {};
    const nextVisited = new Set(visitedRefs);
    nextVisited.add(s.$ref);
    return synthesizeExample(resolved, root, depth + 1, nextVisited);
  }

  if (s.example !== undefined) return s.example;
  if (s.default !== undefined) return s.default;
  if (Array.isArray(s.enum) && s.enum.length > 0) return s.enum[0];

  if (Array.isArray(s.allOf) && s.allOf.length > 0) {
    const merged: Record<string, unknown> = {};
    for (const part of s.allOf) {
      const val = synthesizeExample(part, root, depth + 1, visitedRefs);
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        Object.assign(merged, val);
      }
    }
    return merged;
  }

  if (Array.isArray(s.oneOf) && s.oneOf.length > 0) {
    return synthesizeExample(s.oneOf[0], root, depth + 1, visitedRefs);
  }
  if (Array.isArray(s.anyOf) && s.anyOf.length > 0) {
    return synthesizeExample(s.anyOf[0], root, depth + 1, visitedRefs);
  }

  const rawType = Array.isArray(s.type) ? s.type[0] : s.type;
  const type = typeof rawType === 'string' ? rawType : s.properties ? 'object' : s.items ? 'array' : 'string';

  switch (type) {
    case 'object': {
      const out: Record<string, unknown> = {};
      const props = (s.properties && typeof s.properties === 'object' ? s.properties : {}) as Record<string, unknown>;
      for (const [k, propSchema] of Object.entries(props)) {
        if (isDangerousKey(k)) continue;
        out[k] = synthesizeExample(propSchema, root, depth + 1, visitedRefs);
      }
      return out;
    }
    case 'array':
      return s.items ? [synthesizeExample(s.items, root, depth + 1, visitedRefs)] : [];
    case 'integer':
      return typeof s.minimum === 'number' ? Math.ceil(s.minimum) : 42;
    case 'number':
      return typeof s.minimum === 'number' ? s.minimum : 99.95;
    case 'boolean':
      return true;
    case 'null':
      return null;
    case 'string':
    default: {
      const fmt = typeof s.format === 'string' ? s.format : '';
      if (fmt === 'uuid') return '{{uuid}}';
      if (fmt === 'email') return 'ada@devanvil.local';
      if (fmt === 'date-time') return '{{timestamp}}';
      if (fmt === 'date') return '2026-11-28';
      if (fmt === 'uri' || fmt === 'url') return 'https://api.devanvil.local/resource';
      if (fmt === 'ipv4') return '10.24.0.10';
      return 'sample_string';
    }
  }
}

function extractMediaExample(mediaObj: unknown, root: Record<string, unknown>): unknown {
  if (!mediaObj || typeof mediaObj !== 'object') return undefined;
  const content = mediaObj as Record<string, unknown>;
  const jsonMedia = (content['application/json'] ?? Object.values(content)[0]) as Record<string, unknown> | undefined;
  if (!jsonMedia || typeof jsonMedia !== 'object') return undefined;
  if (jsonMedia.example !== undefined) return jsonMedia.example;
  if (jsonMedia.examples && typeof jsonMedia.examples === 'object') {
    const first = Object.values(jsonMedia.examples as Record<string, unknown>)[0] as Record<string, unknown> | undefined;
    if (first && first.value !== undefined) return first.value;
  }
  if (jsonMedia.schema) return synthesizeExample(jsonMedia.schema, root);
  return undefined;
}

function toMockPath(openApiPath: string): string {
  return openApiPath.replace(/\{([^}]+)\}/g, ':$1');
}

/**
 * Parses an OpenAPI 3.x or Swagger 2.0 specification (JSON or YAML) and
 * synthesizes live mock definitions + cURL snippets for every operation.
 */
export function parseOpenApiSpec(rawInput: string): ParsedOpenApiResult {
  const trimmed = rawInput.trim();
  if (!trimmed) throw new Error('OpenAPI specification input is empty');
  if (Buffer.byteLength(trimmed, 'utf8') > 1_000_000) {
    throw new Error('OpenAPI spec exceeds 1 MB safety limit');
  }

  let doc: unknown;
  if (trimmed.startsWith('{')) {
    doc = safeJsonParse(trimmed);
  } else {
    try {
      doc = parseYaml(trimmed);
    } catch {
      doc = safeJsonParse(trimmed);
    }
  }

  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error('OpenAPI specification must parse to an object');
  }

  const root = doc as Record<string, unknown>;
  const specVersion = String(root.openapi ?? root.swagger ?? '');
  if (!specVersion) {
    throw new Error('Missing "openapi" (3.x) or "swagger" (2.0) version field');
  }

  const info = (root.info && typeof root.info === 'object' ? root.info : {}) as Record<string, unknown>;
  const title = typeof info.title === 'string' ? info.title : 'Untitled API';
  const version = typeof info.version === 'string' ? info.version : '1.0.0';

  let baseUrl = 'http://127.0.0.1:4321/mock';
  if (Array.isArray(root.servers) && root.servers.length > 0) {
    const firstServer = root.servers[0] as Record<string, unknown> | undefined;
    if (firstServer && typeof firstServer.url === 'string' && /^https?:\/\//i.test(firstServer.url)) {
      baseUrl = firstServer.url.replace(/\/+$/, '');
    }
  }

  const pathsObj = (root.paths && typeof root.paths === 'object' ? root.paths : {}) as Record<string, unknown>;
  const endpoints: OpenApiEndpoint[] = [];

  for (const [openApiPath, pathItemRaw] of Object.entries(pathsObj)) {
    if (!pathItemRaw || typeof pathItemRaw !== 'object') continue;
    const pathItem = pathItemRaw as Record<string, unknown>;

    for (const methodLower of HTTP_METHODS) {
      const opRaw = pathItem[methodLower];
      if (!opRaw || typeof opRaw !== 'object') continue;
      const op = opRaw as Record<string, unknown>;
      const method = methodLower.toUpperCase();
      const mockPath = toMockPath(openApiPath);

      // Find best 2xx response (or first numeric status)
      const responses = (op.responses && typeof op.responses === 'object' ? op.responses : {}) as Record<string, unknown>;
      const statusKeys = Object.keys(responses);
      const chosenStatusKey =
        statusKeys.find((k) => /^2\d\d$/.test(k)) ??
        statusKeys.find((k) => /^\d{3}$/.test(k)) ??
        '200';
      const responseStatus = /^\d{3}$/.test(chosenStatusKey) ? Number(chosenStatusKey) : 200;

      const respObj = responses[chosenStatusKey] as Record<string, unknown> | undefined;
      let sampleResponse: unknown;
      if (respObj && typeof respObj === 'object') {
        if (respObj.content) {
          sampleResponse = extractMediaExample(respObj.content, root);
        } else if (respObj.schema) {
          // Swagger 2.0 style
          sampleResponse = synthesizeExample(respObj.schema, root);
        }
      }
      if (sampleResponse === undefined) {
        sampleResponse = responseStatus === 204 ? '' : { ok: true, endpoint: openApiPath, timestamp: '{{timestamp}}' };
      }

      // Inject dynamic {{param.x}} placeholders into top-level matching id fields for instant realism
      if (sampleResponse && typeof sampleResponse === 'object' && !Array.isArray(sampleResponse)) {
        const paramMatches = Array.from(openApiPath.matchAll(/\{([^}]+)\}/g)).map((m) => m[1]!);
        const respRecord = sampleResponse as Record<string, unknown>;
        for (const pName of paramMatches) {
          if (pName in respRecord && typeof respRecord[pName] === 'string') {
            respRecord[pName] = `{{param.${pName}}}`;
          }
        }
      }

      let sampleRequestBody: unknown;
      const reqBody = op.requestBody as Record<string, unknown> | undefined;
      if (reqBody && typeof reqBody === 'object' && reqBody.content) {
        sampleRequestBody = extractMediaExample(reqBody.content, root);
      }

      const sampleUrl = `${baseUrl}${openApiPath.replace(/\{[^}]+\}/g, '42')}`;
      const curlExample = generateCodeSnippets({
        method,
        url: sampleUrl,
        headers: sampleRequestBody !== undefined ? { 'Content-Type': 'application/json' } : {},
        body: sampleRequestBody !== undefined ? JSON.stringify(sampleRequestBody, null, 2) : '',
      }).curl;

      endpoints.push({
        method,
        openApiPath,
        mockPath,
        ...(typeof op.operationId === 'string' ? { operationId: op.operationId } : {}),
        summary: typeof op.summary === 'string' ? op.summary : typeof op.description === 'string' ? op.description : `${method} ${openApiPath}`,
        tags: Array.isArray(op.tags) ? op.tags.map(String) : [],
        responseStatus,
        sampleResponse,
        ...(sampleRequestBody !== undefined ? { sampleRequestBody } : {}),
        curlExample,
      });
    }
  }

  if (endpoints.length === 0) {
    throw new Error('No HTTP operations found under "paths" in OpenAPI spec');
  }

  return {
    title,
    version,
    specVersion,
    baseUrl,
    endpointCount: endpoints.length,
    endpoints,
  };
}

export function openApiToMockRoutes(spec: ParsedOpenApiResult): MockRouteInput[] {
  return spec.endpoints.map((ep) => ({
    method: ep.method,
    path: ep.mockPath,
    status: ep.responseStatus,
    headers: { 'Content-Type': 'application/json', 'X-Mock-Source': `OpenAPI:${spec.title}` },
    body: typeof ep.sampleResponse === 'string' ? ep.sampleResponse : JSON.stringify(ep.sampleResponse, null, 2),
    delayMs: 25,
    enabled: true,
  }));
}

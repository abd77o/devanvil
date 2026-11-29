import { isIP } from 'node:net';
import { parseYaml } from './converters.js';
import { parseOpenApiSpec, type OpenApiEndpoint } from './openapi.js';
import { safeJsonParse } from './security.js';

export interface OpenApiSchema {
  type?: string;
  format?: string;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  $ref?: string;
  allOf?: OpenApiSchema[];
  nullable?: boolean;
}

export type DriftSeverity = 'breaking' | 'warning' | 'info';

export interface ContractDriftIssue {
  severity: DriftSeverity;
  code:
    | 'ENDPOINT_NOT_FOUND'
    | 'UNDOCUMENTED_STATUS'
    | 'MISSING_REQUIRED_FIELD'
    | 'TYPE_MISMATCH'
    | 'ENUM_VIOLATION'
    | 'FORMAT_MISMATCH'
    | 'UNDOCUMENTED_FIELD'
    | 'NULLABLE_VIOLATION'
    | 'INVALID_JSON_BODY';
  path: string;
  expected?: string;
  actual?: string;
  message: string;
}

export interface ContractDriftReport {
  matched: boolean;
  compatible: boolean;
  score: number;
  specTitle: string;
  specVersion: string;
  method: string;
  requestPath: string;
  matchedTemplate?: string;
  statusCode: number;
  summary: {
    breaking: number;
    warning: number;
    info: number;
  };
  issues: ContractDriftIssue[];
}

export interface ContractCheckInput {
  spec: string;
  method: string;
  path: string;
  status: number;
  body: string;
}

function normalizePath(p: string): string {
  const clean = p.split('?')[0] ?? '/';
  if (!clean.startsWith('/')) return `/${clean}`;
  return clean.length > 1 && clean.endsWith('/') ? clean.slice(0, -1) : clean;
}

function matchPathTemplate(template: string, actualPath: string): boolean {
  const tSegs = normalizePath(template).split('/').filter(Boolean);
  const aSegs = normalizePath(actualPath).split('/').filter(Boolean);
  if (tSegs.length !== aSegs.length) return false;
  for (let i = 0; i < tSegs.length; i++) {
    const t = tSegs[i]!;
    const a = aSegs[i]!;
    if ((t.startsWith('{') && t.endsWith('}')) || t.startsWith(':')) continue;
    if (t !== a) return false;
  }
  return true;
}

function findMatchingEndpoint(endpoints: OpenApiEndpoint[], method: string, reqPath: string): OpenApiEndpoint | undefined {
  const upperMethod = method.toUpperCase();
  const norm = normalizePath(reqPath);
  const exact = endpoints.find((e) => e.method === upperMethod && normalizePath(e.openApiPath) === norm);
  if (exact) return exact;
  return endpoints.find((e) => e.method === upperMethod && matchPathTemplate(e.openApiPath, norm));
}

function getValueType(val: unknown): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  if (typeof val === 'number') return Number.isInteger(val) ? 'integer' : 'number';
  return typeof val;
}

function isValidFormat(format: string, value: string): boolean {
  switch (format.toLowerCase()) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    case 'uuid':
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    case 'date-time':
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value) && !Number.isNaN(Date.parse(value));
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(value);
    case 'uri':
    case 'url':
      return /^https?:\/\/\S+$/i.test(value);
    case 'ipv4':
      return isIP(value) === 4;
    case 'ipv6':
      return isIP(value) === 6;
    default:
      return true;
  }
}

function resolveRefSchema(
  schema: OpenApiSchema | undefined,
  components: Record<string, OpenApiSchema>,
  depth = 0,
): OpenApiSchema | undefined {
  if (!schema || depth > 10) return schema;
  if (typeof schema.$ref === 'string') {
    const refName = schema.$ref.split('/').pop() ?? '';
    const target = Object.prototype.hasOwnProperty.call(components, refName) ? components[refName] : undefined;
    if (target) return resolveRefSchema(target, components, depth + 1);
  }
  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged: OpenApiSchema = { type: 'object', properties: {}, required: [] };
    for (const part of schema.allOf) {
      const resolved = resolveRefSchema(part, components, depth + 1);
      if (!resolved) continue;
      if (resolved.properties) {
        merged.properties = { ...merged.properties, ...resolved.properties };
      }
      if (Array.isArray(resolved.required)) {
        merged.required = [...new Set([...(merged.required ?? []), ...resolved.required])];
      }
    }
    return merged;
  }
  return schema;
}

function extractRawResponseSchema(
  rawSpec: Record<string, unknown>,
  endpoint: OpenApiEndpoint,
  status: number,
): { hasStatusDoc: boolean; schema?: OpenApiSchema; components: Record<string, OpenApiSchema> } {
  const componentsObj = (rawSpec.components as Record<string, unknown> | undefined) ?? {};
  const schemasMap =
    (componentsObj.schemas as Record<string, OpenApiSchema> | undefined) ??
    (rawSpec.definitions as Record<string, OpenApiSchema> | undefined) ??
    {};

  const paths = (rawSpec.paths as Record<string, Record<string, unknown>> | undefined) ?? {};
  const pathItem = paths[endpoint.openApiPath] ?? {};
  const op = (pathItem[endpoint.method.toLowerCase()] as Record<string, unknown> | undefined) ?? {};
  const responses = (op.responses as Record<string, Record<string, unknown>> | undefined) ?? {};

  const statusKey = String(status);
  const wildcardKey = `${Math.floor(status / 100)}XX`;
  const statusObj = Object.prototype.hasOwnProperty.call(responses, statusKey)
    ? responses[statusKey]
    : Object.prototype.hasOwnProperty.call(responses, wildcardKey)
      ? responses[wildcardKey]
      : Object.prototype.hasOwnProperty.call(responses, 'default')
        ? responses.default
        : undefined;
  if (!statusObj) {
    return { hasStatusDoc: false, components: schemasMap };
  }

  const content = statusObj.content as Record<string, Record<string, unknown>> | undefined;
  const jsonContent = content?.['application/json'] ?? (content ? Object.values(content)[0] : undefined);
  const schema = (jsonContent?.schema ?? statusObj.schema) as OpenApiSchema | undefined;
  return { hasStatusDoc: true, schema, components: schemasMap };
}

function validateValueAgainstSchema(
  value: unknown,
  rawSchema: OpenApiSchema | undefined,
  components: Record<string, OpenApiSchema>,
  jsonPath: string,
  issues: ContractDriftIssue[],
  depth = 0,
): void {
  if (!rawSchema || depth > 12) return;
  const schema = resolveRefSchema(rawSchema, components, depth);
  if (!schema) return;

  const actualType = getValueType(value);
  const nullable = Boolean((schema as Record<string, unknown>).nullable);

  if (value === null) {
    if (!nullable && schema.type && schema.type !== 'null') {
      issues.push({
        severity: 'breaking',
        code: 'NULLABLE_VIOLATION',
        path: jsonPath,
        expected: schema.type,
        actual: 'null',
        message: `Field "${jsonPath}" returned null, but OpenAPI schema declares non-nullable "${schema.type}".`,
      });
    }
    return;
  }

  // Type check (integer is compatible with number)
  if (schema.type) {
    const typeMatches =
      schema.type === actualType ||
      (schema.type === 'number' && actualType === 'integer');
    if (!typeMatches) {
      issues.push({
        severity: 'breaking',
        code: 'TYPE_MISMATCH',
        path: jsonPath,
        expected: schema.type,
        actual: actualType,
        message: `Type mismatch at "${jsonPath}": expected "${schema.type}", got "${actualType}".`,
      });
      return;
    }
  }

  // Enum check
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    if (!schema.enum.includes(value)) {
      issues.push({
        severity: 'breaking',
        code: 'ENUM_VIOLATION',
        path: jsonPath,
        expected: schema.enum.map((v) => String(v)).join(' | '),
        actual: String(value),
        message: `Value "${String(value)}" at "${jsonPath}" is not in allowed enum [${schema.enum.join(', ')}].`,
      });
    }
  }

  // Format check for strings
  if (typeof value === 'string' && typeof schema.format === 'string') {
    if (!isValidFormat(schema.format, value)) {
      issues.push({
        severity: 'warning',
        code: 'FORMAT_MISMATCH',
        path: jsonPath,
        expected: `format:${schema.format}`,
        actual: value.slice(0, 60),
        message: `String at "${jsonPath}" does not match declared OpenAPI format "${schema.format}".`,
      });
    }
  }

  // Object properties & required fields
  if (actualType === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const requiredFields = Array.isArray(schema.required) ? schema.required : [];
    for (const reqKey of requiredFields) {
      if (!Object.prototype.hasOwnProperty.call(obj, reqKey)) {
        issues.push({
          severity: 'breaking',
          code: 'MISSING_REQUIRED_FIELD',
          path: `${jsonPath}.${reqKey}`,
          expected: 'required property',
          actual: 'undefined',
          message: `Breaking drift: required field "${jsonPath}.${reqKey}" is missing from response.`,
        });
      }
    }

    const props = schema.properties ?? {};
    for (const [k, v] of Object.entries(obj)) {
      const propSchema = Object.prototype.hasOwnProperty.call(props, k) ? props[k] : undefined;
      if (!propSchema) {
        if (Object.keys(props).length > 0) {
          issues.push({
            severity: 'warning',
            code: 'UNDOCUMENTED_FIELD',
            path: `${jsonPath}.${k}`,
            expected: 'documented property',
            actual: getValueType(v),
            message: `Undocumented field "${jsonPath}.${k}" returned in response (schema drift).`,
          });
        }
        continue;
      }
      validateValueAgainstSchema(v, propSchema, components, `${jsonPath}.${k}`, issues, depth + 1);
    }
  }

  // Array items (sample up to first 25 items)
  if (Array.isArray(value) && schema.items) {
    const limit = Math.min(value.length, 25);
    for (let i = 0; i < limit; i++) {
      validateValueAgainstSchema(value[i], schema.items, components, `${jsonPath}[${i}]`, issues, depth + 1);
    }
  }
}

/**
 * Compares a live/captured API response against an OpenAPI 3.x / Swagger 2.0 contract
 * and reports breaking changes, undocumented fields, enum/format violations, and a compatibility score.
 */
export function checkOpenApiContractDrift(input: ContractCheckInput): ContractDriftReport {
  const parsed = parseOpenApiSpec(input.spec);
  const method = input.method.trim().toUpperCase();
  const reqPath = normalizePath(input.path);
  const statusCode = Math.trunc(input.status || 200);
  const issues: ContractDriftIssue[] = [];

  const endpoint = findMatchingEndpoint(parsed.endpoints, method, reqPath);
  if (!endpoint) {
    issues.push({
      severity: 'breaking',
      code: 'ENDPOINT_NOT_FOUND',
      path: `${method} ${reqPath}`,
      message: `Endpoint "${method} ${reqPath}" is not documented in OpenAPI spec "${parsed.title}".`,
    });
    return {
      matched: false,
      compatible: false,
      score: 0,
      specTitle: parsed.title,
      specVersion: parsed.version,
      method,
      requestPath: reqPath,
      statusCode,
      summary: { breaking: 1, warning: 0, info: 0 },
      issues,
    };
  }

  const trimmedSpec = input.spec.trim();
  const rawSpec = (
    trimmedSpec.startsWith('{') ? safeJsonParse<Record<string, unknown>>(trimmedSpec) : parseYaml(trimmedSpec)
  ) as Record<string, unknown>;

  const { hasStatusDoc, schema, components } = extractRawResponseSchema(
    rawSpec,
    endpoint,
    statusCode,
  );

  if (!hasStatusDoc) {
    issues.push({
      severity: 'breaking',
      code: 'UNDOCUMENTED_STATUS',
      path: `${method} ${endpoint.openApiPath}`,
      expected: 'documented HTTP status',
      actual: String(statusCode),
      message: `HTTP status ${statusCode} is not documented for "${method} ${endpoint.openApiPath}".`,
    });
  } else if (schema) {
    const trimmed = input.body.trim();
    if (!trimmed) {
      issues.push({
        severity: 'breaking',
        code: 'INVALID_JSON_BODY',
        path: '$',
        expected: schema.type ?? 'json',
        actual: 'empty body',
        message: 'Response body is empty, but OpenAPI contract expects a structured payload.',
      });
    } else {
      try {
        const jsonBody = safeJsonParse<unknown>(trimmed);
        validateValueAgainstSchema(jsonBody, schema, components, '$', issues);
      } catch (err) {
        issues.push({
          severity: 'breaking',
          code: 'INVALID_JSON_BODY',
          path: '$',
          expected: 'valid JSON',
          actual: (err as Error).message,
          message: `Response body is not valid JSON: ${(err as Error).message}`,
        });
      }
    }
  }

  const breaking = issues.filter((i) => i.severity === 'breaking').length;
  const warning = issues.filter((i) => i.severity === 'warning').length;
  const info = issues.filter((i) => i.severity === 'info').length;
  const score = Math.max(0, 100 - breaking * 25 - warning * 8);

  return {
    matched: true,
    compatible: breaking === 0,
    score,
    specTitle: parsed.title,
    specVersion: parsed.version,
    method,
    requestPath: reqPath,
    matchedTemplate: endpoint.openApiPath,
    statusCode,
    summary: { breaking, warning, info },
    issues,
  };
}

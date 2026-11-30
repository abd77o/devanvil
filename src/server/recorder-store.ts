import * as crypto from 'node:crypto';
import type { SavedApiRequest } from '../core/importers.js';
import { scanSecrets } from '../core/secrets.js';
import { safeJsonParse } from '../core/security.js';
import type { MockRouteInput } from './mock-store.js';

export interface RecordedTrafficEntry {
  id: string;
  recordedAt: string;
  method: string;
  url: string;
  pathname: string;
  requestHeaders: Record<string, string>;
  requestBody?: string;
  status: number;
  responseContentType: string;
  responseBody: string;
  durationMs: number;
}

const MAX_RECORDED_ENTRIES = 100;
const MAX_RECORDED_BODY_BYTES = 128 * 1024;
const SENSITIVE_HEADER_NAMES = new Set(['authorization', 'cookie', 'set-cookie', 'x-api-key', 'proxy-authorization']);
const SENSITIVE_HEADER_RE = /(?:auth|token|secret|api[-_]?key|password|session|cookie)/i;
const SENSITIVE_BODY_FIELD_RE = /(?:password|passphrase|secret|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|private[_-]?key|client[_-]?secret|session[_-]?token)/i;
const SENSITIVE_QUERY_KEY_RE = /^(?:api[_-]?key|key|token|access[_-]?token|refresh[_-]?token|id[_-]?token|auth|authorization|secret|client[_-]?secret|password|passwd|pwd|sig|signature|session|session[_-]?id|credential|private[_-]?key|jwt|bearer|x-api-key)$/i;

export function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username) parsed.username = '[REDACTED]';
    if (parsed.password) parsed.password = '[REDACTED]';
    for (const key of Array.from(new Set(parsed.searchParams.keys()))) {
      const values = parsed.searchParams.getAll(key);
      let shouldRedact = SENSITIVE_QUERY_KEY_RE.test(key) || SENSITIVE_HEADER_RE.test(key);
      if (!shouldRedact) {
        for (const v of values) {
          if (v && scanSecrets(v, { checkHighEntropy: false }).totalFindings > 0) {
            shouldRedact = true;
            break;
          }
        }
      }
      if (shouldRedact) {
        parsed.searchParams.delete(key);
        for (let i = 0; i < Math.max(1, values.length); i++) {
          parsed.searchParams.append(key, '[REDACTED]');
        }
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(
      /([?&](?:api[_-]?key|key|token|access[_-]?token|refresh[_-]?token|auth|secret|password|passwd|pwd|sig|signature|session|jwt|bearer)=)([^&#]*)/gi,
      '$1%5BREDACTED%5D',
    );
  }
}

function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    out[k] = SENSITIVE_HEADER_NAMES.has(k.toLowerCase()) || SENSITIVE_HEADER_RE.test(k) ? '[REDACTED]' : v;
  }
  return out;
}

function redactJsonFields(val: unknown, depth = 0): unknown {
  if (depth > 16 || val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => redactJsonFields(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (SENSITIVE_BODY_FIELD_RE.test(k) && typeof v === 'string' && v.length > 0) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactJsonFields(v, depth + 1);
    }
  }
  return out;
}

export function truncateAndRedactBody(raw: string, maxBytes = MAX_RECORDED_BODY_BYTES): string {
  const truncated =
    Buffer.byteLength(raw, 'utf8') > maxBytes
      ? Buffer.from(raw, 'utf8').subarray(0, maxBytes).toString('utf8')
      : raw;
  if (!truncated) return truncated;
  let result = truncated;
  try {
    const trimmed = truncated.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      const parsed = safeJsonParse(trimmed);
      const scrubbed = redactJsonFields(parsed);
      result = JSON.stringify(scrubbed);
    }
  } catch {
    // Non-JSON payload; fall through to pattern-based secret redaction
  }
  try {
    const scanned = scanSecrets(result, { checkHighEntropy: false });
    if (scanned.totalFindings > 0) {
      result = scanned.redactedText;
    }
  } catch {
    // Keep truncated body if scanner limit is ever exceeded
  }
  return result;
}

function inferJsonSchema(val: unknown, depth = 0): Record<string, unknown> {
  if (depth > 6 || val === null) return { type: 'string', nullable: true };
  if (Array.isArray(val)) {
    return { type: 'array', items: val.length > 0 ? inferJsonSchema(val[0], depth + 1) : { type: 'string' } };
  }
  if (typeof val === 'boolean') return { type: 'boolean', example: val };
  if (typeof val === 'number') return { type: Number.isInteger(val) ? 'integer' : 'number', example: val };
  if (typeof val === 'string') return { type: 'string', example: val.slice(0, 80) };
  if (typeof val === 'object') {
    const props: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      props[k] = inferJsonSchema(v, depth + 1);
      if (v !== null && v !== undefined) required.push(k);
    }
    return { type: 'object', properties: props, ...(required.length ? { required } : {}) };
  }
  return { type: 'string' };
}

/**
 * Bounded in-memory API Traffic Recorder.
 * Captures proxied API Studio requests (with sensitive headers redacted) and exports them
 * as Workspace Collections, Live Mock Routes, or an inferred OpenAPI 3.0.3 specification.
 */
export class RecorderStore {
  private entries: RecordedTrafficEntry[] = [];
  private enabled = true;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(flag: boolean): boolean {
    this.enabled = flag;
    return this.enabled;
  }

  public record(input: Omit<RecordedTrafficEntry, 'id' | 'recordedAt'>): RecordedTrafficEntry | null {
    if (!this.enabled) return null;
    const entry: RecordedTrafficEntry = {
      id: `rec_${crypto.randomBytes(4).toString('hex')}`,
      recordedAt: new Date().toISOString(),
      ...input,
      url: redactUrl(input.url),
      requestHeaders: redactHeaders(input.requestHeaders),
      ...(input.requestBody !== undefined ? { requestBody: truncateAndRedactBody(input.requestBody) } : {}),
      responseBody: truncateAndRedactBody(input.responseBody),
    };
    this.entries.unshift(entry);
    if (this.entries.length > MAX_RECORDED_ENTRIES) {
      this.entries.length = MAX_RECORDED_ENTRIES;
    }
    return entry;
  }

  public list(): RecordedTrafficEntry[] {
    return [...this.entries];
  }

  public clear(): void {
    this.entries = [];
  }

  public toSavedRequests(): SavedApiRequest[] {
    return this.entries.map((e) => ({
      id: `req_${e.id}`,
      name: `${e.method} ${e.pathname}`,
      method: e.method,
      url: e.url,
      headers: { ...e.requestHeaders },
      ...(e.requestBody ? { body: e.requestBody } : {}),
      assertions: [{ type: 'status', expected: e.status }],
    }));
  }

  public toMockRoutes(): MockRouteInput[] {
    const seen = new Set<string>();
    const routes: MockRouteInput[] = [];
    for (const e of this.entries) {
      const key = `${e.method}:${e.pathname}`;
      if (seen.has(key)) continue;
      seen.add(key);
      routes.push({
        method: e.method,
        path: e.pathname || '/',
        status: e.status,
        headers: { 'Content-Type': e.responseContentType || 'application/json; charset=utf-8' },
        body: e.responseBody,
      });
    }
    return routes;
  }

  /**
   * Infers a clean OpenAPI 3.0.3 JSON specification directly from captured live traffic!
   */
  public inferOpenApiSpec(title = 'Recorded API Spec'): Record<string, unknown> {
    const paths: Record<string, Record<string, unknown>> = {};
    for (const e of this.entries) {
      const pathKey = e.pathname || '/';
      const methodKey = e.method.toLowerCase();
      if (!paths[pathKey]) paths[pathKey] = {};
      if (paths[pathKey]![methodKey]) continue;

      let schema: Record<string, unknown> = { type: 'string' };
      try {
        const parsed = safeJsonParse<unknown>(e.responseBody);
        schema = inferJsonSchema(parsed);
      } catch {
        schema = { type: 'string' };
      }

      paths[pathKey]![methodKey] = {
        summary: `Recorded ${e.method} ${pathKey}`,
        responses: {
          [String(e.status)]: {
            description: `Recorded HTTP ${e.status} response`,
            content: {
              [e.responseContentType.split(';')[0]?.trim() || 'application/json']: {
                schema,
              },
            },
          },
        },
      };
    }

    return {
      openapi: '3.0.3',
      info: {
        title,
        version: '1.0.0',
        description: `Automatically inferred from ${this.entries.length} captured request(s) by DevAnvil Traffic Recorder.`,
      },
      paths,
    };
  }
}

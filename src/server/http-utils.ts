import type { IncomingMessage, ServerResponse } from 'node:http';
import { DEFAULT_MAX_BODY_BYTES, isDangerousKey, safeJsonParse } from '../core/security.js';
import type { MockStore } from './mock-store.js';
import type { PluginLoader } from './plugin-loader.js';
import type { RecorderStore } from './recorder-store.js';
import type { WebhookStore } from './webhook-store.js';
import type { WorkspaceStore } from './workspace-store.js';

export const CSP_BASE = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export const CSP_STRICT_FRAME = `${CSP_BASE}; frame-ancestors 'none'`;

export interface RouteContext {
  version: string;
  bindHost: string;
  startedAt: number;
  allowPrivateProxy: boolean;
  allowProcessEnv: boolean;
  allowedProcessEnvKeys?: string[];
  denyIframe: boolean;
  mockStore: MockStore;
  webhookStore: WebhookStore;
  workspaceStore: WorkspaceStore;
  pluginLoader: PluginLoader;
  recorderStore: RecorderStore;
}

/**
 * Returns the host `process.env` subset exposed to HTTP-triggered template interpolation.
 * Disabled by default (`{}`) so local browser tabs or LAN peers cannot exfiltrate host
 * environment variables (AWS keys, GH tokens, etc.) via `{{env.*}}`.
 * Enable explicitly via `--allow-process-env` (optionally scoped by `DEVANVIL_ENV_ALLOW`).
 */
export function resolveHttpProcessEnv(ctx: RouteContext): Record<string, string | undefined> {
  if (!ctx.allowProcessEnv) return {};
  if (ctx.allowedProcessEnvKeys && ctx.allowedProcessEnvKeys.length > 0) {
    const out: Record<string, string | undefined> = Object.create(null);
    for (const key of ctx.allowedProcessEnvKeys) {
      if (key && !isDangerousKey(key) && Object.prototype.hasOwnProperty.call(process.env, key)) {
        out[key] = process.env[key];
      }
    }
    return out;
  }
  return process.env;
}

export function asString(val: unknown, fallback = ''): string {
  if (val === undefined || val === null) return fallback;
  if (typeof val !== 'string') {
    throw Object.assign(new Error('Expected string input parameter'), { statusCode: 400 });
  }
  return val;
}

export function asOptionalString(val: unknown): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val !== 'string') {
    throw Object.assign(new Error('Expected string input parameter'), { statusCode: 400 });
  }
  return val;
}

export function asOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) {
    throw Object.assign(new Error('Expected finite numeric parameter'), { statusCode: 400 });
  }
  return n;
}

export function asStringMap(val: unknown): Record<string, string> | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'object' || Array.isArray(val)) {
    throw Object.assign(new Error('Expected key-value map object'), { statusCode: 400 });
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (isDangerousKey(k)) continue;
    out[k] = String(v ?? '');
  }
  return out;
}

export function applySecurityHeaders(res: ServerResponse, denyIframe: boolean): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', denyIframe ? CSP_STRICT_FRAME : CSP_BASE);
  if (denyIframe) {
    res.setHeader('X-Frame-Options', 'DENY');
  }
}

export function sendJson(res: ServerResponse, status: number, payload: unknown, denyIframe: boolean): void {
  applySecurityHeaders(res, denyIframe);
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
  });
  res.end(body);
}

export async function readBody(req: IncomingMessage, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        rejectBody(Object.assign(new Error(`Payload exceeds maximum limit (${maxBytes} bytes)`), { statusCode: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!aborted) {
        aborted = true;
        resolveBody(Buffer.concat(chunks).toString('utf8'));
      }
    });
    req.on('aborted', () => {
      if (!aborted) {
        aborted = true;
        rejectBody(Object.assign(new Error('Request aborted before completion'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => {
      if (!aborted) {
        aborted = true;
        rejectBody(err);
      }
    });
  });
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: IncomingMessage,
  maxBytes = DEFAULT_MAX_BODY_BYTES,
): Promise<T> {
  const raw = await readBody(req, maxBytes);
  if (!raw.trim()) return {} as T;
  const parsed = safeJsonParse<unknown>(raw, maxBytes);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('JSON request body must be an object'), { statusCode: 400 });
  }
  return parsed as T;
}

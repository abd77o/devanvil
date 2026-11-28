import { generateUuidV7 } from '../core/crypto.js';

export interface MockRoute {
  id: string;
  method: string; // GET, POST, PUT, PATCH, DELETE, ANY
  path: string; // relative to /mock, e.g. /users/:id
  status: number;
  headers: Record<string, string>;
  body: string;
  delayMs: number;
  enabled: boolean;
  hits: number;
  createdAt: string;
}

export interface MockRouteInput {
  method?: string;
  path: string;
  status?: number;
  headers?: Record<string, string>;
  body?: string;
  delayMs?: number;
  enabled?: boolean;
}

const VALID_MOCK_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD', 'ANY']);
const MAX_MOCK_ROUTES = 100;

function normalizeMockPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Mock path is required');
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (withSlash.length > 256) throw new Error('Mock path exceeds 256 characters');
  return withSlash.replace(/\/+$/, '') || '/';
}

function safeDecodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function sanitizeHeadersMap(headers: Record<string, string> | undefined): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers ?? {})) {
    if (k.trim() && !/[\r\n]/.test(k) && !/[\r\n]/.test(String(v))) {
      clean[k.trim()] = String(v);
    }
  }
  return clean;
}

function matchRoutePath(pattern: string, actualPath: string): Record<string, string> | null {
  const patSegs = pattern.split('/').filter(Boolean);
  const actSegs = actualPath.split('/').filter(Boolean);
  if (patSegs.length !== actSegs.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < patSegs.length; i++) {
    const p = patSegs[i]!;
    const a = actSegs[i]!;
    if (p.startsWith(':')) {
      params[p.slice(1)] = safeDecodeSegment(a);
    } else if (p === '*') {
      params[`wildcard_${i}`] = safeDecodeSegment(a);
    } else if (p !== a) {
      return null;
    }
  }
  return params;
}

export class MockStore {
  private routes: MockRoute[] = [];

  constructor(seedDefaults = true) {
    if (seedDefaults) {
      this.create({
        method: 'GET',
        path: '/health',
        status: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          { status: 'ok', service: 'devanvil-mock', timestamp: '{{timestamp}}', requestId: '{{uuid}}' },
          null,
          2,
        ),
        delayMs: 0,
      });
      this.create({
        method: 'GET',
        path: '/users/:id',
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Mock-Engine': 'DevAnvil' },
        body: JSON.stringify(
          {
            id: '{{param.id}}',
            name: 'Ada Lovelace',
            role: 'Principal Engineer',
            requestedAt: '{{timestamp}}',
          },
          null,
          2,
        ),
        delayMs: 40,
      });
    }
  }

  list(): MockRoute[] {
    return this.routes.map((r) => ({ ...r, headers: { ...r.headers } }));
  }

  create(input: MockRouteInput): MockRoute {
    if (this.routes.length >= MAX_MOCK_ROUTES) {
      throw new Error(`Maximum mock route limit (${MAX_MOCK_ROUTES}) reached`);
    }
    const method = (input.method ?? 'GET').toUpperCase().trim();
    if (!VALID_MOCK_METHODS.has(method)) {
      throw new Error(`Invalid HTTP method "${method}"`);
    }
    const path = normalizeMockPath(input.path);
    const status = Math.min(Math.max(Math.floor(input.status ?? 200), 100), 599);
    const delayMs = Math.min(Math.max(Math.floor(input.delayMs ?? 0), 0), 5000);
    const headers = sanitizeHeadersMap(input.headers ?? { 'Content-Type': 'application/json' });

    const route: MockRoute = {
      id: generateUuidV7(),
      method,
      path,
      status,
      headers,
      body: input.body ?? '',
      delayMs,
      enabled: input.enabled !== false,
      hits: 0,
      createdAt: new Date().toISOString(),
    };
    this.routes.unshift(route);
    return { ...route, headers: { ...route.headers } };
  }

  update(id: string, patch: Partial<MockRouteInput>): MockRoute {
    const idx = this.routes.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error('Mock route not found');
    const current = this.routes[idx]!;
    const method = patch.method !== undefined ? patch.method.toUpperCase().trim() : current.method;
    if (!VALID_MOCK_METHODS.has(method)) throw new Error(`Invalid HTTP method "${method}"`);

    const updated: MockRoute = {
      ...current,
      method,
      path: patch.path !== undefined ? normalizeMockPath(patch.path) : current.path,
      status: patch.status !== undefined ? Math.min(Math.max(Math.floor(patch.status), 100), 599) : current.status,
      delayMs: patch.delayMs !== undefined ? Math.min(Math.max(Math.floor(patch.delayMs), 0), 5000) : current.delayMs,
      body: patch.body !== undefined ? patch.body : current.body,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
      headers: patch.headers !== undefined ? sanitizeHeadersMap(patch.headers) : current.headers,
    };
    this.routes[idx] = updated;
    return { ...updated, headers: { ...updated.headers } };
  }

  delete(id: string): boolean {
    const before = this.routes.length;
    this.routes = this.routes.filter((r) => r.id !== id);
    return this.routes.length < before;
  }

  clear(): void {
    this.routes = [];
  }

  importRoutes(inputs: MockRouteInput[], replace = false): MockRoute[] {
    if (!Array.isArray(inputs)) {
      throw new Error('Mock routes import expects an array');
    }
    if (replace) this.routes = [];
    const created: MockRoute[] = [];
    for (const item of inputs) {
      if (this.routes.length >= MAX_MOCK_ROUTES) break;
      created.push(this.create(item));
    }
    return created;
  }

  totalHits(): number {
    return this.routes.reduce((sum, r) => sum + r.hits, 0);
  }

  match(
    method: string,
    relativePath: string,
    query: Record<string, string>,
  ): { route: MockRoute; renderedBody: string; params: Record<string, string> } | null {
    const cleanPath = normalizeMockPath(relativePath);
    const upperMethod = method.toUpperCase();

    for (const route of this.routes) {
      if (!route.enabled) continue;
      if (route.method !== 'ANY' && route.method !== upperMethod) continue;
      const params = matchRoutePath(route.path, cleanPath);
      if (params !== null) {
        route.hits++;
        const renderedBody = this.interpolateTemplate(route.body, {
          method: upperMethod,
          path: cleanPath,
          params,
          query,
        });
        return { route, renderedBody, params };
      }
    }
    return null;
  }

  private interpolateTemplate(
    body: string,
    ctx: { method: string; path: string; params: Record<string, string>; query: Record<string, string> },
  ): string {
    return body.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, token: string) => {
      if (token === 'timestamp') return new Date().toISOString();
      if (token === 'uuid') return generateUuidV7();
      if (token === 'method') return ctx.method;
      if (token === 'path') return ctx.path;
      if (token.startsWith('param.')) {
        const key = token.slice(6);
        return ctx.params[key] ?? '';
      }
      if (token.startsWith('query.')) {
        const key = token.slice(6);
        return ctx.query[key] ?? '';
      }
      return match;
    });
  }
}

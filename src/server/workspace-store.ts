import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { decryptAesGcm, encryptAesGcm } from '../core/crypto.js';
import type { SavedApiRequest } from '../core/importers.js';
import { scanSecrets } from '../core/secrets.js';
import { isDangerousKey, safeJsonParse } from '../core/security.js';
import type { MockRoute, MockRouteInput } from './mock-store.js';

export interface WorkspaceSecretWarning {
  scope: 'environment' | 'request';
  location: string;
  ruleId: string;
  ruleName: string;
  severity: 'critical' | 'high' | 'medium';
  masked: string;
  recommendation: string;
}

export interface EncryptedWorkspaceBundle {
  format: 'devanvil-encrypted-workspace';
  schemaVersion: 1;
  cipher: 'AES-256-GCM';
  kdf: 'scrypt';
  createdAt: string;
  envelope: string;
}

export interface WorkspaceEnvironment {
  id: string;
  name: string;
  variables: Record<string, string>;
}

export interface WorkspaceCollection {
  id: string;
  name: string;
  requests: SavedApiRequest[];
  createdAt: string;
}

export interface DevAnvilWorkspaceData {
  schemaVersion: 1;
  name: string;
  activeEnvironmentId: string;
  environments: WorkspaceEnvironment[];
  collections: WorkspaceCollection[];
  mockRoutes: MockRouteInput[];
  updatedAt: string;
}

const MAX_COLLECTIONS = 50;
const MAX_REQUESTS_PER_COLLECTION = 200;
const MAX_ENVIRONMENTS = 20;
const VALID_REQUEST_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const VALID_ASSERTION_TYPES = new Set(['status', 'maxLatencyMs', 'headerContains', 'bodyContains', 'jsonPathEquals']);

function sanitizeVarMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = k.trim();
    if (!cleanKey || isDangerousKey(cleanKey)) continue;
    out[cleanKey] = typeof v === 'string' ? v : String(v ?? '');
  }
  return out;
}

export function sanitizeSavedRequest(raw: unknown, idx = 0): SavedApiRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid request at index ${idx}: expected an object`);
  }
  const r = raw as Record<string, unknown>;
  const url = typeof r.url === 'string' ? r.url.trim() : '';
  if (!url) {
    throw new Error(`Invalid request at index ${idx}: "url" must be a non-empty string`);
  }
  const rawMethod = typeof r.method === 'string' && r.method.trim() ? r.method.trim().toUpperCase() : 'GET';
  if (!VALID_REQUEST_METHODS.has(rawMethod)) {
    throw new Error(`Invalid request at index ${idx}: unsupported HTTP method "${rawMethod}"`);
  }
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `req_${crypto.randomBytes(4).toString('hex')}`;
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : `${rawMethod} ${url}`;
  const assertions = Array.isArray(r.assertions)
    ? r.assertions
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object' && !Array.isArray(a)))
        .filter((a) => typeof a.type === 'string' && VALID_ASSERTION_TYPES.has(a.type))
        .map((a) => ({
          type: a.type as NonNullable<SavedApiRequest['assertions']>[number]['type'],
          ...(a.target !== undefined ? { target: String(a.target) } : {}),
          ...(a.expected !== undefined ? { expected: a.expected as string | number | boolean } : {}),
        }))
    : undefined;
  const extract = Array.isArray(r.extract)
    ? r.extract
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object' && !Array.isArray(e)))
        .filter(
          (e) =>
            typeof e.variable === 'string' &&
            e.variable.trim().length > 0 &&
            !isDangerousKey(e.variable.trim()) &&
            (e.source === 'jsonPath' || e.source === 'header') &&
            typeof e.expression === 'string' &&
            e.expression.trim().length > 0,
        )
        .map((e) => ({
          variable: (e.variable as string).trim(),
          source: e.source as 'jsonPath' | 'header',
          expression: (e.expression as string).trim(),
        }))
    : undefined;

  return {
    id,
    name,
    ...(typeof r.folder === 'string' && r.folder.trim() ? { folder: r.folder.trim() } : {}),
    method: rawMethod,
    url,
    headers: sanitizeVarMap(r.headers),
    ...(typeof r.body === 'string' ? { body: r.body } : {}),
    ...(typeof r.notes === 'string' ? { notes: r.notes } : {}),
    ...(assertions && assertions.length > 0 ? { assertions } : {}),
    ...(extract && extract.length > 0 ? { extract } : {}),
  };
}

const KNOWN_WORKSPACE_KEYS = new Set([
  'schemaVersion',
  'name',
  'activeEnvironmentId',
  'environments',
  'collections',
  'mockRoutes',
  'updatedAt',
]);

export class WorkspaceStore {
  private readonly filePath?: string;
  private readonly localSecretsPath?: string;
  private readonly deferPersist: boolean;
  private dirty = false;
  private persistChain: Promise<void> = Promise.resolve();
  private localEnvOverrides: Record<string, Record<string, string>> = Object.create(null);
  private extraFields: Record<string, unknown> = {};
  private data: DevAnvilWorkspaceData;

  constructor(filePath?: string, options?: { deferPersist?: boolean }) {
    this.filePath = filePath ? path.resolve(filePath) : undefined;
    this.deferPersist = Boolean(options?.deferPersist);
    if (this.filePath) {
      const ext = path.extname(this.filePath);
      const base = ext ? this.filePath.slice(0, -ext.length) : this.filePath;
      this.localSecretsPath = `${base}.local${ext || '.json'}`;
    }
    this.data = this.createDefaultWorkspace();
    if (this.filePath && fs.existsSync(this.filePath)) {
      this.loadFromDisk(this.filePath);
    }
    this.reloadLocalOverrides();
  }

  private createDefaultWorkspace(): DevAnvilWorkspaceData {
    return {
      schemaVersion: 1,
      name: 'Default DevAnvil Workspace',
      activeEnvironmentId: 'env_local',
      environments: [
        {
          id: 'env_local',
          name: 'Local Dev',
          variables: {
            BASE_URL: 'http://127.0.0.1:4321',
            API_TOKEN: 'demo-local-token',
          },
        },
        {
          id: 'env_staging',
          name: 'Staging',
          variables: {
            BASE_URL: 'https://staging.example.com',
            API_TOKEN: 'replace-me',
          },
        },
      ],
      collections: [
        {
          id: 'col_starter',
          name: 'DevAnvil Starter Requests',
          createdAt: new Date().toISOString(),
          requests: [
            {
              id: 'req_health',
              name: 'Local Mock Health Check',
              method: 'GET',
              url: '{{BASE_URL}}/mock/health',
              headers: { Accept: 'application/json' },
            },
            {
              id: 'req_user_mock',
              name: 'Dynamic Mock User (:id)',
              method: 'GET',
              url: '{{BASE_URL}}/mock/users/42?role=admin',
              headers: { Accept: 'application/json', Authorization: 'Bearer {{API_TOKEN}}' },
            },
          ],
        },
      ],
      mockRoutes: [],
      updatedAt: new Date().toISOString(),
    };
  }

  public isPersistent(): boolean {
    return Boolean(this.filePath);
  }

  public getFilePath(): string | undefined {
    return this.filePath;
  }

  public getSnapshot(currentMocks?: MockRoute[]): DevAnvilWorkspaceData {
    return {
      ...this.data,
      mockRoutes: currentMocks
        ? currentMocks.map((r) => ({
            method: r.method,
            path: r.path,
            status: r.status,
            headers: r.headers,
            body: r.body,
            delayMs: r.delayMs,
            enabled: r.enabled,
          }))
        : this.data.mockRoutes,
    };
  }

  public getActiveEnvironment(): WorkspaceEnvironment | undefined {
    const base =
      this.data.environments.find((e) => e.id === this.data.activeEnvironmentId) ??
      this.data.environments[0];
    if (!base) return undefined;
    const overrides = this.localEnvOverrides[base.id] ?? this.localEnvOverrides[base.name];
    if (!overrides) return base;
    return {
      ...base,
      variables: { ...base.variables, ...overrides },
    };
  }

  public getLocalOverridesPath(): string | undefined {
    return this.localSecretsPath && fs.existsSync(this.localSecretsPath) ? this.localSecretsPath : undefined;
  }

  /**
   * Loads optional gitignored companion file (e.g. `devanvil.local.json`) containing
   * per-environment secret overrides `{ "environments": { "Local Dev": { "API_TOKEN": "..." } } }`
   * or flat `{ "API_TOKEN": "..." }`. Values are NEVER written back to `devanvil.json`.
   */
  public reloadLocalOverrides(): void {
    this.localEnvOverrides = Object.create(null);
    if (!this.localSecretsPath || !fs.existsSync(this.localSecretsPath)) return;
    try {
      const parsed = safeJsonParse<Record<string, unknown>>(fs.readFileSync(this.localSecretsPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      if (parsed.environments && typeof parsed.environments === 'object' && !Array.isArray(parsed.environments)) {
        for (const [envKey, vars] of Object.entries(parsed.environments as Record<string, unknown>)) {
          if (!envKey || isDangerousKey(envKey)) continue;
          this.localEnvOverrides[envKey] = sanitizeVarMap(vars);
        }
      } else {
        // Flat override applies to every environment
        const flat = sanitizeVarMap(parsed);
        for (const env of this.data.environments) {
          this.localEnvOverrides[env.id] = flat;
        }
      }
    } catch {
      // Ignore malformed local override file gracefully
    }
  }

  /**
   * Audits environments and saved requests inside the workspace for accidentally committed
   * plaintext secrets (API keys, private keys, DB passwords) and suggests `{{env.VAR}}` instead.
   */
  public auditWorkspaceSecrets(): WorkspaceSecretWarning[] {
    const warnings: WorkspaceSecretWarning[] = [];
    for (const env of this.data.environments) {
      for (const [key, val] of Object.entries(env.variables)) {
        if (!val || /^\{\{\s*env\.[A-Za-z0-9_]+\s*\}\}$/.test(val.trim())) continue;
        const scan = scanSecrets(`${key}=${val}`, { checkHighEntropy: true });
        for (const f of scan.findings) {
          warnings.push({
            scope: 'environment',
            location: `${env.name}.${key}`,
            ruleId: f.ruleId,
            ruleName: f.name,
            severity: f.severity,
            masked: f.masked,
            recommendation: `Replace with "{{env.${key}}}" or store in gitignored devanvil.local.json`,
          });
        }
      }
    }
    for (const col of this.data.collections) {
      for (const req of col.requests) {
        const blob = [
          req.url,
          ...Object.entries(req.headers ?? {}).map(([k, v]) => `${k}: ${v}`),
          req.body ?? '',
        ].join('\n');
        const scan = scanSecrets(blob, { checkHighEntropy: false });
        for (const f of scan.findings) {
          warnings.push({
            scope: 'request',
            location: `${col.name} -> ${req.name}`,
            ruleId: f.ruleId,
            ruleName: f.name,
            severity: f.severity,
            masked: f.masked,
            recommendation: 'Use {{env.SECRET_NAME}} or an environment variable instead of hardcoding credentials',
          });
        }
      }
    }
    return warnings;
  }

  /**
   * Exports the full workspace (environments, collections, mock routes) encrypted with
   * authenticated AES-256-GCM + scrypt KDF (`.anvil` bundle).
   */
  public exportEncryptedBundle(passphrase: string, currentMocks?: MockRoute[]): EncryptedWorkspaceBundle {
    if (!passphrase || passphrase.length < 6) {
      throw new Error('Passphrase must be at least 6 characters to encrypt a workspace bundle');
    }
    const snapshot = this.getSnapshot(currentMocks);
    const envelope = encryptAesGcm(JSON.stringify(snapshot), passphrase);
    return {
      format: 'devanvil-encrypted-workspace',
      schemaVersion: 1,
      cipher: 'AES-256-GCM',
      kdf: 'scrypt',
      createdAt: new Date().toISOString(),
      envelope,
    };
  }

  /**
   * Decrypts and imports an authenticated `.anvil` workspace bundle.
   */
  public importEncryptedBundle(rawBundle: string, passphrase: string): DevAnvilWorkspaceData {
    const parsed = safeJsonParse<Record<string, unknown>>(rawBundle);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.format !== 'devanvil-encrypted-workspace' ||
      typeof parsed.envelope !== 'string'
    ) {
      throw new Error('Invalid encrypted DevAnvil workspace (.anvil) bundle');
    }
    const plaintext = decryptAesGcm(parsed.envelope, passphrase);
    return this.importWorkspaceJson(plaintext);
  }

  public setActiveEnvironment(id: string): WorkspaceEnvironment {
    const found = this.data.environments.find((e) => e.id === id);
    if (!found) throw new Error(`Environment "${id}" not found`);
    this.data.activeEnvironmentId = found.id;
    this.touchAndPersist();
    return found;
  }

  public upsertEnvironment(input: { id?: string; name: string; variables: Record<string, string> }): WorkspaceEnvironment {
    const name = input.name.trim();
    if (!name) throw new Error('Environment name is required');
    const vars = sanitizeVarMap(input.variables);

    const existing = input.id ? this.data.environments.find((e) => e.id === input.id) : undefined;
    if (existing) {
      existing.name = name;
      existing.variables = vars;
      this.touchAndPersist();
      return existing;
    }

    if (this.data.environments.length >= MAX_ENVIRONMENTS) {
      throw new Error(`Maximum of ${MAX_ENVIRONMENTS} environments reached`);
    }
    const created: WorkspaceEnvironment = {
      id: `env_${crypto.randomBytes(4).toString('hex')}`,
      name,
      variables: vars,
    };
    this.data.environments.push(created);
    this.touchAndPersist();
    return created;
  }

  public deleteEnvironment(id: string): boolean {
    if (this.data.environments.length <= 1) {
      throw new Error('Cannot delete the last remaining environment');
    }
    const idx = this.data.environments.findIndex((e) => e.id === id);
    if (idx === -1) return false;
    this.data.environments.splice(idx, 1);
    if (this.data.activeEnvironmentId === id) {
      this.data.activeEnvironmentId = this.data.environments[0]!.id;
    }
    this.touchAndPersist();
    return true;
  }

  public addCollection(name: string, requests: SavedApiRequest[]): WorkspaceCollection {
    if (this.data.collections.length >= MAX_COLLECTIONS) {
      throw new Error(`Maximum of ${MAX_COLLECTIONS} collections reached`);
    }
    if (!Array.isArray(requests)) {
      throw new Error('Collection "requests" must be an array');
    }
    const cleanName = name.trim() || 'Untitled Collection';
    const sanitized = requests.slice(0, MAX_REQUESTS_PER_COLLECTION).map((r, i) => sanitizeSavedRequest(r, i));
    const created: WorkspaceCollection = {
      id: `col_${crypto.randomBytes(4).toString('hex')}`,
      name: cleanName,
      requests: sanitized,
      createdAt: new Date().toISOString(),
    };
    this.data.collections.unshift(created);
    this.touchAndPersist();
    return created;
  }

  public saveRequestToCollection(collectionId: string | undefined, request: Omit<SavedApiRequest, 'id'> & { id?: string }): SavedApiRequest {
    let col = collectionId
      ? this.data.collections.find((c) => c.id === collectionId)
      : this.data.collections[0];
    if (!col) {
      col = this.addCollection('Saved Requests', []);
    }
    if (col.requests.length >= MAX_REQUESTS_PER_COLLECTION) {
      throw new Error(`Maximum of ${MAX_REQUESTS_PER_COLLECTION} requests per collection reached`);
    }
    const saved = sanitizeSavedRequest(request, 0);
    col.requests.unshift(saved);
    this.touchAndPersist();
    return saved;
  }

  public updateRequestInCollection(
    collectionId: string,
    requestId: string,
    patch: Partial<Omit<SavedApiRequest, 'id'>>,
  ): SavedApiRequest {
    const col = this.data.collections.find((c) => c.id === collectionId);
    if (!col) throw new Error(`Collection "${collectionId}" not found`);
    const existing = col.requests.find((r) => r.id === requestId);
    if (!existing) throw new Error(`Request "${requestId}" not found in collection "${collectionId}"`);

    const merged: Record<string, unknown> = {
      id: existing.id,
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : existing.name,
      method: typeof patch.method === 'string' && patch.method.trim() ? patch.method.trim().toUpperCase() : existing.method,
      url: typeof patch.url === 'string' && patch.url.trim() ? patch.url.trim() : existing.url,
      headers: patch.headers && typeof patch.headers === 'object' ? patch.headers : existing.headers,
      body: typeof patch.body === 'string' ? patch.body : existing.body,
      notes: typeof patch.notes === 'string' ? patch.notes : existing.notes,
      assertions: Array.isArray(patch.assertions) ? patch.assertions : existing.assertions,
      extract: Array.isArray(patch.extract) ? patch.extract : existing.extract,
    };
    const sanitized = sanitizeSavedRequest(merged, 0);
    // Reject invalid HTTP methods explicitly rather than silently mutating to GET on update
    if (typeof patch.method === 'string' && patch.method.trim()) {
      const requestedMethod = patch.method.trim().toUpperCase();
      if (sanitized.method !== requestedMethod) {
        throw new Error(`Invalid HTTP method "${patch.method}" in request update`);
      }
    }
    Object.assign(existing, {
      name: sanitized.name,
      method: sanitized.method,
      url: sanitized.url,
      headers: sanitized.headers,
      body: sanitized.body,
      notes: sanitized.notes,
      assertions: sanitized.assertions,
      extract: sanitized.extract,
    });
    this.touchAndPersist();
    return existing;
  }

  public deleteRequestFromCollection(collectionId: string, requestId: string): boolean {
    const col = this.data.collections.find((c) => c.id === collectionId);
    if (!col) return false;
    const idx = col.requests.findIndex((r) => r.id === requestId);
    if (idx === -1) return false;
    col.requests.splice(idx, 1);
    this.touchAndPersist();
    return true;
  }

  public deleteCollection(id: string): boolean {
    const idx = this.data.collections.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    this.data.collections.splice(idx, 1);
    this.touchAndPersist();
    return true;
  }

  public importWorkspaceJson(rawJson: string, options: { persist?: boolean } = {}): DevAnvilWorkspaceData {
    const { persist = true } = options;
    const parsed = safeJsonParse<Record<string, unknown>>(rawJson);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid DevAnvil workspace JSON');
    }
    const preservedExtras: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!KNOWN_WORKSPACE_KEYS.has(k) && !isDangerousKey(k)) {
        preservedExtras[k] = v;
      }
    }
    this.extraFields = preservedExtras;

    const envs = Array.isArray(parsed.environments)
      ? (parsed.environments as Array<Record<string, unknown>>)
          .slice(0, MAX_ENVIRONMENTS)
          .map((e, i) => ({
            id: typeof e.id === 'string' && e.id ? e.id : `env_${i}`,
            name: typeof e.name === 'string' && e.name ? e.name : `Env ${i + 1}`,
            variables: sanitizeVarMap(e.variables),
          }))
      : this.data.environments;

    const cols = Array.isArray(parsed.collections)
      ? (parsed.collections as Array<Record<string, unknown>>)
          .slice(0, MAX_COLLECTIONS)
          .map((c, i) => ({
            id: typeof c.id === 'string' && c.id ? c.id : `col_${i}`,
            name: typeof c.name === 'string' && c.name ? c.name : `Collection ${i + 1}`,
            createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
            requests: Array.isArray(c.requests)
              ? c.requests.slice(0, MAX_REQUESTS_PER_COLLECTION).map((r, ri) => sanitizeSavedRequest(r, ri))
              : [],
          }))
      : this.data.collections;

    const mockRoutes = Array.isArray(parsed.mockRoutes)
      ? (parsed.mockRoutes as MockRouteInput[]).slice(0, 100)
      : [];

    this.data = {
      schemaVersion: 1,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : this.data.name,
      activeEnvironmentId:
        typeof parsed.activeEnvironmentId === 'string' && envs.some((e) => e.id === parsed.activeEnvironmentId)
          ? parsed.activeEnvironmentId
          : (envs[0]?.id ?? 'env_local'),
      environments: envs.length > 0 ? envs : this.data.environments,
      collections: cols,
      mockRoutes,
      updatedAt:
        !persist && typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
    if (persist) {
      this.touchAndPersist();
    }
    return this.data;
  }

  public syncMocksAndPersist(mocks: MockRoute[]): void {
    this.data.mockRoutes = mocks.map((r) => ({
      method: r.method,
      path: r.path,
      status: r.status,
      headers: r.headers,
      body: r.body,
      delayMs: r.delayMs,
      enabled: r.enabled,
    }));
    this.touchAndPersist();
  }

  private touchAndPersist(): void {
    this.data.updatedAt = new Date().toISOString();
    if (this.deferPersist) {
      this.dirty = true;
      return;
    }
    this.persistToDisk();
  }

  public async flushAsync(): Promise<void> {
    if (!this.filePath || !this.dirty) return;
    this.dirty = false;
    const payload = `${JSON.stringify({ ...this.extraFields, ...this.data }, null, 2)}\n`;
    const filePath = this.filePath;
    const run = async () => {
      const dir = path.dirname(filePath);
      await fs.promises.mkdir(dir, { recursive: true });
      const suffix = crypto.randomBytes(6).toString('hex');
      const tmpPath = `${filePath}.${process.pid}.${suffix}.tmp`;
      try {
        await fs.promises.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
        await fs.promises.rename(tmpPath, filePath);
      } catch (err) {
        await fs.promises.unlink(tmpPath).catch(() => {});
        throw err;
      }
    };
    const next = this.persistChain.then(run, run);
    this.persistChain = next.catch(() => {});
    return next;
  }

  private loadFromDisk(filePath: string): void {
    const raw = fs.readFileSync(filePath, 'utf8');
    this.importWorkspaceJson(raw, { persist: false });
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    // Atomic write-temp-then-rename with unpredictable suffix & restricted owner-only permissions
    const suffix = crypto.randomBytes(6).toString('hex');
    const tmpPath = `${this.filePath}.${process.pid}.${suffix}.tmp`;
    const serialized = { ...this.extraFields, ...this.data };
    fs.writeFileSync(tmpPath, `${JSON.stringify(serialized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }
}

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { Worker } from 'node:worker_threads';
import { safeJsonParse } from '../core/security.js';

export interface DevAnvilPluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  inputPlaceholder?: string;
  entry: string;
}

export interface LoadedPluginSummary extends DevAnvilPluginManifest {
  dirPath: string;
}

export interface PluginRunResult {
  pluginId: string;
  output: string;
  durationMs: number;
  isolation: 'worker_threads+vm' | 'vm';
}

const VALID_PLUGIN_ID = /^[a-z0-9][a-z0-9-_]{1,48}$/;
const MAX_PLUGIN_CODE_BYTES = 128 * 1024;
const PLUGIN_TIMEOUT_MS = 500;
const WORKER_KILL_BUFFER_MS = 250;

export function getDefaultPluginsDir(): string {
  return path.join(os.homedir(), '.devanvil', 'plugins');
}

/**
 * Builds the wrapped plugin script using JSON-encoded string boundaries so NO host-realm
 * objects (and therefore NO host Function constructor) ever cross into the sandbox context.
 */
function buildSandboxedScript(code: string, inputJson: string, optionsJson: string): string {
  return `
    "use strict";
    const __input = JSON.parse(${JSON.stringify(inputJson)});
    const __options = JSON.parse(${JSON.stringify(optionsJson)});
    ${code}
    if (typeof transform !== 'function') {
      throw new Error('Plugin handler must define function transform(input, options)');
    }
    const __out = transform(__input, __options);
    typeof __out === 'string' ? __out : JSON.stringify(__out, null, 2);
  `;
}

/**
 * Worker script executed inside an isolated node:worker_threads instance with empty env
 * and capped V8 heap limits, running user plugin code inside a no-codegen node:vm context.
 */
const WORKER_RUNNER_CODE = `
  'use strict';
  const { parentPort, workerData } = require('node:worker_threads');
  const vm = require('node:vm');
  try {
    const sandbox = Object.create(null);
    const ctx = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });
    const script = new vm.Script(workerData.wrapped, {
      filename: 'devanvil-plugin:' + workerData.pluginId,
    });
    const result = script.runInContext(ctx, { timeout: workerData.timeoutMs });
    parentPort.postMessage({ ok: true, output: String(result ?? '') });
  } catch (err) {
    parentPort.postMessage({
      ok: false,
      error: err && typeof err.message === 'string' ? err.message : String(err),
    });
  }
`;

/**
 * Zero-Trust Local Plugin Loader & Hardened Sandbox.
 *
 * Defense-in-depth guarantees:
 * 1. Only primitive strings cross the host -> sandbox boundary (no host prototypes / Function constructor).
 * 2. `codeGeneration: { strings: false, wasm: false }` blocks `eval`, `new Function`, and `constructor.constructor(...)`.
 * 3. `runPluginAsync` executes inside an isolated `node:worker_threads` Worker with empty `env`,
 *    48 MB heap cap, and hard `worker.terminate()` on timeout so runaway plugins cannot freeze the HTTP server.
 * 4. Strict plugin ID regex and realpath confinement prevent path traversal and symlink escapes.
 */
export class PluginLoader {
  private readonly pluginsDir: string;

  constructor(pluginsDir?: string) {
    this.pluginsDir = path.resolve(pluginsDir ?? getDefaultPluginsDir());
  }

  public getPluginsDir(): string {
    return this.pluginsDir;
  }

  private resolveSafePlugin(pluginId: string): { plugin: LoadedPluginSummary; codePath: string } {
    if (!VALID_PLUGIN_ID.test(pluginId)) {
      throw new Error(`Invalid plugin id "${pluginId}"`);
    }
    const plugin = this.listPlugins().find((p) => p.id === pluginId);
    if (!plugin) {
      throw new Error(`Plugin "${pluginId}" not found in ${this.pluginsDir}`);
    }
    const codePath = path.resolve(plugin.dirPath, plugin.entry);
    if (!codePath.startsWith(`${plugin.dirPath}${path.sep}`)) {
      throw new Error('Blocked plugin entry path escape');
    }
    const lstat = fs.lstatSync(codePath);
    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      throw new Error('Plugin entry must be a regular non-symlink file');
    }
    const realRoot = fs.realpathSync(this.pluginsDir);
    const realCode = fs.realpathSync(codePath);
    if (!realCode.startsWith(`${realRoot}${path.sep}`)) {
      throw new Error('Blocked symlinked plugin directory escape');
    }
    if (lstat.size > MAX_PLUGIN_CODE_BYTES) {
      throw new Error(`Plugin code exceeds ${MAX_PLUGIN_CODE_BYTES} byte safety limit`);
    }
    return { plugin, codePath };
  }

  public listPlugins(): LoadedPluginSummary[] {
    if (!fs.existsSync(this.pluginsDir)) return [];
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(this.pluginsDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const loaded: LoadedPluginSummary[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const dirPath = path.join(this.pluginsDir, entry.name);
      const manifestPath = path.join(dirPath, 'plugin.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const mStat = fs.lstatSync(manifestPath);
        if (mStat.isSymbolicLink() || !mStat.isFile() || mStat.size > 32_768) continue;
        const raw = safeJsonParse<Record<string, unknown>>(fs.readFileSync(manifestPath, 'utf8'));
        const id = typeof raw.id === 'string' ? raw.id.trim() : '';
        if (!VALID_PLUGIN_ID.test(id)) continue;
        const entryFile = typeof raw.entry === 'string' && raw.entry.trim() ? raw.entry.trim() : 'handler.js';
        if (entryFile.includes('..') || path.isAbsolute(entryFile)) continue;
        const resolvedEntry = path.resolve(dirPath, entryFile);
        if (!resolvedEntry.startsWith(`${dirPath}${path.sep}`) || !fs.existsSync(resolvedEntry)) continue;
        if (fs.lstatSync(resolvedEntry).isSymbolicLink()) continue;

        loaded.push({
          id,
          name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : id,
          version: typeof raw.version === 'string' ? raw.version : '1.0.0',
          description: typeof raw.description === 'string' ? raw.description : 'Local DevAnvil Plugin',
          author: typeof raw.author === 'string' ? raw.author : undefined,
          inputPlaceholder: typeof raw.inputPlaceholder === 'string' ? raw.inputPlaceholder : undefined,
          entry: entryFile,
          dirPath,
        });
      } catch {
        // Skip malformed plugin manifests safely
      }
    }
    return loaded.sort((a, b) => a.name.localeCompare(b.name));
  }

  public readPluginSource(pluginId: string): { plugin: LoadedPluginSummary; code: string } {
    const { plugin, codePath } = this.resolveSafePlugin(pluginId);
    return {
      plugin,
      code: fs.readFileSync(codePath, 'utf8'),
    };
  }

  public savePluginSource(pluginId: string, code: string): { plugin: LoadedPluginSummary; bytes: number } {
    const { plugin, codePath } = this.resolveSafePlugin(pluginId);
    const buf = Buffer.from(code, 'utf8');
    if (buf.byteLength > MAX_PLUGIN_CODE_BYTES) {
      throw new Error(`Plugin code exceeds ${MAX_PLUGIN_CODE_BYTES} byte safety limit`);
    }
    fs.writeFileSync(codePath, buf);
    return { plugin, bytes: buf.byteLength };
  }

  public deletePlugin(pluginId: string): boolean {
    if (!VALID_PLUGIN_ID.test(pluginId)) {
      throw new Error(`Invalid plugin id "${pluginId}"`);
    }
    const plugin = this.listPlugins().find((p) => p.id === pluginId);
    if (!plugin) return false;
    const realRoot = fs.realpathSync(this.pluginsDir);
    const lstat = fs.lstatSync(plugin.dirPath);
    if (lstat.isSymbolicLink() || !lstat.isDirectory()) {
      throw new Error('Refused to delete symlinked or non-directory plugin');
    }
    const realDir = fs.realpathSync(plugin.dirPath);
    if (!realDir.startsWith(`${realRoot}${path.sep}`)) {
      throw new Error('Blocked plugin deletion outside plugins directory');
    }
    fs.rmSync(realDir, { recursive: true, force: true });
    return true;
  }

  /**
   * Synchronous VM sandbox execution (ideal for CLI & single-shot scripts).
   * Uses primitive-only JSON boundaries + `codeGeneration: { strings: false, wasm: false }`.
   */
  public runPlugin(pluginId: string, input: string, options: Record<string, unknown> = {}): PluginRunResult {
    const { plugin, codePath } = this.resolveSafePlugin(pluginId);
    const code = fs.readFileSync(codePath, 'utf8');
    const wrapped = buildSandboxedScript(code, JSON.stringify(String(input)), JSON.stringify(options ?? {}));

    const sandbox = Object.create(null) as Record<string, unknown>;
    const ctx = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });

    const t0 = performance.now();
    const script = new vm.Script(wrapped, { filename: `devanvil-plugin:${plugin.id}` });
    const out = script.runInContext(ctx, { timeout: PLUGIN_TIMEOUT_MS });
    const durationMs = Math.round((performance.now() - t0) * 10) / 10;

    return {
      pluginId: plugin.id,
      output: String(out ?? ''),
      durationMs,
      isolation: 'vm',
    };
  }

  private activeWorkers = 0;

  /**
   * Asynchronous hardened Worker Thread + VM sandbox execution (used by HTTP Server).
   * Guarantees non-blocking event loop, empty worker env, capped V8 heap, concurrency cap, and hard terminate on timeout.
   */
  public async runPluginAsync(
    pluginId: string,
    input: string,
    options: Record<string, unknown> = {},
    timeoutMs: number = PLUGIN_TIMEOUT_MS,
  ): Promise<PluginRunResult> {
    if (this.activeWorkers >= 4) {
      throw new Error('Too many concurrent plugin executions (max 4); please retry shortly');
    }
    const { plugin, codePath } = this.resolveSafePlugin(pluginId);
    const code = fs.readFileSync(codePath, 'utf8');
    const cappedTimeout = Math.min(Math.max(Math.trunc(timeoutMs), 50), 2000);
    const wrapped = buildSandboxedScript(code, JSON.stringify(String(input)), JSON.stringify(options ?? {}));
    const t0 = performance.now();
    this.activeWorkers++;

    return new Promise<PluginRunResult>((resolve, reject) => {
      let settled = false;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        this.activeWorkers = Math.max(0, this.activeWorkers - 1);
      };

      let worker: Worker;
      try {
        worker = new Worker(WORKER_RUNNER_CODE, {
          eval: true,
          env: {},
          workerData: {
            pluginId: plugin.id,
            wrapped,
            timeoutMs: cappedTimeout,
          },
          resourceLimits: {
            maxOldGenerationSizeMb: 48,
            maxYoungGenerationSizeMb: 16,
            codeRangeSizeMb: 16,
          },
        });
      } catch (spawnErr) {
        release();
        reject(spawnErr instanceof Error ? spawnErr : new Error(String(spawnErr)));
        return;
      }

      const killTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        release();
        void worker.terminate();
        reject(new Error(`Plugin "${plugin.id}" timed out after ${cappedTimeout}ms and was terminated`));
      }, cappedTimeout + WORKER_KILL_BUFFER_MS);
      killTimer.unref();

      worker.once('message', (msg: { ok: boolean; output?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        release();
        void worker.terminate();
        if (!msg.ok) {
          reject(new Error(msg.error || 'Plugin execution failed'));
          return;
        }
        resolve({
          pluginId: plugin.id,
          output: String(msg.output ?? ''),
          durationMs: Math.round((performance.now() - t0) * 10) / 10,
          isolation: 'worker_threads+vm',
        });
      });

      worker.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        release();
        void worker.terminate();
        reject(err);
      });

      worker.once('exit', (exitCode) => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        release();
        reject(new Error(`Plugin worker exited unexpectedly (code ${exitCode})`));
      });
    });
  }

  public scaffoldPlugin(
    rawId: string,
    options?: { overwrite?: boolean },
  ): { dirPath: string; manifestPath: string; handlerPath: string } {
    const id = rawId.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
    if (!VALID_PLUGIN_ID.test(id)) {
      throw new Error(`Invalid plugin id "${rawId}". Use lowercase letters, digits, hyphens (2-49 chars).`);
    }
    const dirPath = path.join(this.pluginsDir, id);
    const manifestPath = path.join(dirPath, 'plugin.json');
    const handlerPath = path.join(dirPath, 'handler.js');
    if (!options?.overwrite && (fs.existsSync(manifestPath) || fs.existsSync(handlerPath))) {
      throw new Error(`Plugin "${id}" already exists at ${dirPath}. Refusing to overwrite existing plugin code.`);
    }
    fs.mkdirSync(dirPath, { recursive: true });

    const manifest: DevAnvilPluginManifest = {
      id,
      name: id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
      version: '1.0.0',
      description: 'Zero-trust sandboxed local DevAnvil plugin',
      inputPlaceholder: 'Enter text or JSON input…',
      entry: 'handler.js',
    };

    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(
      handlerPath,
      `// Runs inside DevAnvil's Zero-Trust Worker + VM Sandbox (no fs/process/network/eval, 500ms CPU cap)\nfunction transform(input, options) {\n  const lines = String(input).split(/\\r?\\n/).filter(Boolean);\n  return {\n    plugin: ${JSON.stringify(id)},\n    lineCount: lines.length,\n    charCount: String(input).length,\n    preview: lines.slice(0, 5),\n    options,\n  };\n}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
    return { dirPath, manifestPath, handlerPath };
  }
}

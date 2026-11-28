import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';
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
}

const VALID_PLUGIN_ID = /^[a-z0-9][a-z0-9-_]{1,48}$/;
const MAX_PLUGIN_CODE_BYTES = 128 * 1024;
const PLUGIN_TIMEOUT_MS = 500;

export function getDefaultPluginsDir(): string {
  return path.join(os.homedir(), '.devanvil', 'plugins');
}

/**
 * Zero-Trust Local Plugin Loader & VM Sandbox.
 * Plugins live under `~/.devanvil/plugins/<id>/` with a `plugin.json` manifest and a pure
 * JS `handler.js` defining `function transform(input, options) { ... }`.
 * Execution runs inside an isolated `node:vm` context with NO `require`, NO `process`,
 * NO `fs`, NO network access, and a strict 500ms CPU timeout.
 */
export class PluginLoader {
  private readonly pluginsDir: string;

  constructor(pluginsDir?: string) {
    this.pluginsDir = path.resolve(pluginsDir ?? getDefaultPluginsDir());
  }

  public getPluginsDir(): string {
    return this.pluginsDir;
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
        const raw = safeJsonParse<Record<string, unknown>>(fs.readFileSync(manifestPath, 'utf8'));
        const id = typeof raw.id === 'string' ? raw.id.trim() : '';
        if (!VALID_PLUGIN_ID.test(id)) continue;
        const entryFile = typeof raw.entry === 'string' && raw.entry.trim() ? raw.entry.trim() : 'handler.js';
        if (entryFile.includes('..') || path.isAbsolute(entryFile)) continue;
        const resolvedEntry = path.resolve(dirPath, entryFile);
        if (!resolvedEntry.startsWith(`${dirPath}${path.sep}`) || !fs.existsSync(resolvedEntry)) continue;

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

  public runPlugin(pluginId: string, input: string, options: Record<string, unknown> = {}): PluginRunResult {
    if (!VALID_PLUGIN_ID.test(pluginId)) {
      throw new Error(`Invalid plugin id "${pluginId}"`);
    }
    const plugin = this.listPlugins().find((p) => p.id === pluginId);
    if (!plugin) {
      throw new Error(`Plugin "${pluginId}" not found in ${this.pluginsDir}`);
    }
    const codePath = path.resolve(plugin.dirPath, plugin.entry);
    const stat = fs.statSync(codePath);
    if (stat.size > MAX_PLUGIN_CODE_BYTES) {
      throw new Error(`Plugin code exceeds ${MAX_PLUGIN_CODE_BYTES} byte safety limit`);
    }
    const code = fs.readFileSync(codePath, 'utf8');

    // Strictly isolated sandbox — NO require, NO fs, NO process, NO network, NO codegen from strings
    const sandbox = Object.create(null) as Record<string, unknown>;
    sandbox.__input = input;
    sandbox.__options = JSON.parse(JSON.stringify(options));
    sandbox.__result = '';
    const ctx = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });

    const wrapped = `
      "use strict";
      ${code}
      if (typeof transform !== 'function') {
        throw new Error('Plugin handler must define function transform(input, options)');
      }
      const __out = transform(__input, __options);
      __result = typeof __out === 'string' ? __out : JSON.stringify(__out, null, 2);
    `;

    const t0 = performance.now();
    const script = new vm.Script(wrapped, { filename: `devanvil-plugin:${plugin.id}` });
    script.runInContext(ctx, { timeout: PLUGIN_TIMEOUT_MS });
    const durationMs = Math.round((performance.now() - t0) * 10) / 10;

    return {
      pluginId: plugin.id,
      output: String(sandbox.__result ?? ''),
      durationMs,
    };
  }

  public scaffoldPlugin(rawId: string): { dirPath: string; manifestPath: string; handlerPath: string } {
    const id = rawId.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
    if (!VALID_PLUGIN_ID.test(id)) {
      throw new Error(`Invalid plugin id "${rawId}". Use lowercase letters, digits, hyphens (2-49 chars).`);
    }
    const dirPath = path.join(this.pluginsDir, id);
    fs.mkdirSync(dirPath, { recursive: true });

    const manifest: DevAnvilPluginManifest = {
      id,
      name: id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
      version: '1.0.0',
      description: 'Zero-trust sandboxed local DevAnvil plugin',
      inputPlaceholder: 'Enter text or JSON input…',
      entry: 'handler.js',
    };
    const manifestPath = path.join(dirPath, 'plugin.json');
    const handlerPath = path.join(dirPath, 'handler.js');

    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    fs.writeFileSync(
      handlerPath,
      `// Runs inside DevAnvil's Zero-Trust VM Sandbox (no fs/process/network, 500ms CPU cap)\nfunction transform(input, options) {\n  const lines = String(input).split(/\\r?\\n/).filter(Boolean);\n  return {\n    plugin: ${JSON.stringify(id)},\n    lineCount: lines.length,\n    charCount: String(input).length,\n    preview: lines.slice(0, 5),\n    options,\n  };\n}\n`,
      'utf8',
    );
    return { dirPath, manifestPath, handlerPath };
  }
}

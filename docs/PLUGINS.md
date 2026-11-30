# DevAnvil Sandboxed Plugin Guide

DevAnvil lets you write lightweight local JavaScript transform plugins that run inside a **hardened two-layer sandbox** (`node:worker_threads` + `node:vm`) — zero `npm install`, zero host filesystem or network access, and zero main-thread blocking.

## Quick Start

### 1. Scaffold, List, and Run via CLI (or Web Studio → Plugins)

The default plugins root directory is **`~/.devanvil/plugins`** (override via `--dir <path>` on `devanvil plugins ...`, `--plugins-dir <path>` on `devanvil serve`, or the `DEVANVIL_PLUGINS_DIR` environment variable).

```bash
# Scaffold a new plugin directory (~/.devanvil/plugins/slugify/)
devanvil plugins scaffold slugify

# List discovered plugins
devanvil plugins list

# Execute the plugin against inline input or a file path
devanvil plugins run slugify "Hello DevAnvil v2.1!"

# Or use a custom project-local plugins directory
devanvil plugins scaffold slugify --dir ./.devanvil/plugins
devanvil plugins list --dir ./.devanvil/plugins
devanvil plugins run slugify "Hello DevAnvil!" --dir ./.devanvil/plugins
```

### 2. Directory & Manifest Structure (Manual Authoring)

`PluginLoader` discovers **subdirectories** inside the plugins root where each plugin lives in its own folder containing a JSON manifest (`plugin.json`) and an entry script (default: `handler.js`):

```text
~/.devanvil/plugins/
└── slugify/
    ├── plugin.json
    └── handler.js
```

#### `plugin.json` (max 32 KB, non-symlink)

```json
{
  "id": "slugify",
  "name": "URL Slugifier",
  "version": "1.0.0",
  "description": "Converts arbitrary text into a clean lowercase URL slug",
  "author": "Your Name",
  "inputPlaceholder": "Enter title text to slugify…",
  "entry": "handler.js"
}
```

Manifest validation rules enforced by `PluginLoader` (`src/server/plugin-loader.ts`):
- **`id`** *(required)*: Must match `/^[a-z0-9][a-z0-9-_]{1,48}$/` (2–49 lowercase alphanumeric, hyphen, or underscore characters).
- **`entry`** *(optional, default `"handler.js"`)*: Relative path inside the plugin folder; absolute paths, `..` traversal, and symlinks are rejected.
- **`name`**, **`version`**, **`description`**, **`author`**, **`inputPlaceholder`**: Optional metadata strings displayed in the Web Studio UI and `devanvil plugins list`.

#### `handler.js` (max 128 KB, non-symlink)

Every entry script **must define a top-level `function transform(input, options)`**:

```js
// Runs inside DevAnvil's Zero-Trust Worker + VM Sandbox
function transform(input, options) {
  const sep = (options && typeof options.separator === 'string' && options.separator) || '-';
  return String(input)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, sep)
    .replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');
}
```

- Return either a `string` (output verbatim) or any JSON-serializable object/array (automatically formatted with `JSON.stringify(result, null, 2)`).
- `input` and `options` cross the host-to-sandbox boundary strictly as JSON-parsed primitives (no host prototypes or `Function` constructors leak into the VM context).

## Sandbox Security Boundaries & Resource Limits

Every HTTP plugin execution (`POST /api/plugins/:id/run`) runs inside an ephemeral `node:worker_threads` worker hosting an isolated `node:vm` context:

| Control | Enforcement |
| --- | --- |
| **Runtime isolation** | Dedicated `Worker` with empty `env: {}` + `vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } })` |
| **Blocked APIs** | No `require`, `import`, `process`, `fs`, `http`, `Buffer`, `eval`, `new Function`, WebAssembly, or `constructor.constructor` escapes |
| **CPU timeout** | Default **`500 ms`** (`PLUGIN_TIMEOUT_MS`), capped at **`2000 ms`**, with a **`250 ms`** hard `worker.terminate()` kill buffer |
| **Memory limit** | **`48 MB`** V8 old-generation heap cap (`16 MB` young gen, `16 MB` code range) per worker |
| **Concurrency limit** | Maximum **`4`** concurrent plugin workers (`maxConcurrentWorkers = 4`) to prevent thread-pool exhaustion |
| **File size & path limits** | Manifest ≤ **`32 KB`**, handler source ≤ **`128 KB`**, strict `realpath` confinement inside `pluginsDir`, and zero symlinks |

## HTTP API Endpoints

When running `devanvil serve`, plugins can also be inspected and executed via the Studio API (protected by Host/Origin guards and optional `--auth-token`):

- `GET /api/plugins` — Lists all discovered plugins and the active `pluginsDir`.
- `POST /api/plugins/scaffold` — Body `{ "id": "my-plugin" }` creates `<pluginsDir>/my-plugin/{plugin.json,handler.js}`.
- `GET /api/plugins/:id/source` — Returns manifest metadata and handler source code.
- `POST /api/plugins/:id/run` — Body `{ "input": "...", "options": { ... }, "timeoutMs": 500 }` runs `transform(input, options)` asynchronously inside the Worker+VM sandbox and returns `{ pluginId, output, durationMs, isolation: "worker_threads+vm" }`.

# DevAnvil Sandboxed Plugin Guide

DevAnvil lets you write lightweight local JavaScript transform plugins that run inside a **hardened two-layer sandbox** (`worker_threads` + `node:vm`) — zero `npm install`, zero host filesystem or network access, and zero main-thread blocking.

## Quick Start

### 1. Scaffold a plugin via CLI (or Web Studio → Plugins)

```bash
# Default plugins directory is ./.devanvil/plugins (override with --plugins-dir or DEVANVIL_PLUGINS_DIR)
devanvil plugins scaffold slugify
devanvil plugins list
devanvil plugins run slugify "Hello DevAnvil v2.1!"
```

### 2. Plugin File Structure

Every plugin is a single `.js` file inside your plugins directory (filename = plugin ID, e.g. `.devanvil/plugins/slugify.js`):

```js
// @name URL Slugifier
// @description Converts arbitrary text into a clean lowercase URL slug
// @author Your Name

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

You can export your entry function using any of these patterns:
- Define a top-level `function transform(input, options) { ... }` (recommended)
- Assign `module.exports = function (input, options) { ... }`
- Assign `module.exports = { transform(input, options) { ... } }`

### 3. Metadata Comment Headers

Optional header comments at the top of the file populate the UI card and `devanvil plugins list`:

- `// @name Display Name`
- `// @description Short description of what the plugin transforms`
- `// @author Author handle or team name`

---

## Sandbox Security Boundaries

Plugins execute inside a dedicated Node.js Worker thread with a locked-down `node:vm` context:

| Control | Limit / Policy |
| --- | --- |
| **Execution Timeout** | **500 ms** hard wall-clock limit (worker terminated immediately on infinite loops) |
| **Memory Ceiling** | **48 MB** max old-generation heap (`resourceLimits.maxOldGenerationSizeMb: 48`) |
| **Concurrency Cap** | Max **4** concurrent plugin workers server-side |
| **Dynamic Codegen** | **Disabled** (`codeGeneration: { strings: false, wasm: false }` — blocks `eval`, `new Function`, and `constructor.constructor` escapes) |
| **Host APIs** | **None** — `process`, `require`, `fs`, `child_process`, `fetch`, `http`, `Buffer` are NOT exposed |
| **Input / Output Size** | Max **1 MB** source size & bounded serialized string/JSON output |
| **File Path Containment** | Plugin IDs must match `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`; files are strictly confined inside `pluginsDir` |

### Available Globals Inside Plugins

Pure ECMAScript built-ins only (`Object`, `Array`, `String`, `Number`, `Boolean`, `Math`, `Date`, `JSON`, `RegExp`, `Map`, `Set`, `URL`, `URLSearchParams`, `Intl`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`), plus safe `options` passed by the caller.

---

## Running Plugins via HTTP API

```bash
# List installed plugins
curl http://127.0.0.1:4321/api/plugins

# Execute a plugin
curl -X POST http://127.0.0.1:4321/api/plugins/slugify/run \
  -H "Content-Type: application/json" \
  -d '{"input": "Hello DevAnvil v2.1!", "options": {"separator": "_"}}'
```

> **Security Note:** When deploying DevAnvil on a non-loopback interface (`--host 0.0.0.0`), always configure `--auth-token` / `DEVANVIL_AUTH_TOKEN` so untrusted network clients cannot edit (`PUT /api/plugins/:id/source`) or run plugins.

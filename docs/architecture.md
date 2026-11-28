# DevAnvil v2.0 Architecture

<div align="center">
  <img src="architecture.png" alt="DevAnvil Clean 4-Layer Architecture" width="100%" />
</div>

DevAnvil v2.0 is structured into four strictly separated layers with **zero runtime dependencies** (`"dependencies": {}`), powering the **17-Studio Web UI**, **Pipeable CLI**, **14-Tool AI Agent MCP Server**, and **TypeScript ESM SDK** from one single source of truth.

## Layer Breakdown

1. **Core Engines (`src/core/`)** — Pure, deterministic, zero-dependency TypeScript modules:
   - Security & Validation: `security.ts` (SSRF IP/DNS pinning, null-prototype JSON, Origin guard), `secrets.ts` (18-rule + Shannon entropy + `--staged` + `.devanvilignore` + SARIF 2.1.0), `tls.ts` (offline PEM + live X.509 handshake), `jwt.ts`, `crypto.ts`.
   - API, Data & Performance: `openapi.ts`, `importers.ts` (Postman v2.1 / HAR 1.2 / `.http`), `runner.ts` (declarative assertions + `extract` Request Chaining + JUnit XML), `sql-explain.ts` (PostgreSQL JSON & SQLite plan bottleneck analyzer), `log-analyzer.ts` (NDJSON/text error fingerprinting + P95 latency + secret check).
   - Transforms & Ops: `converters.ts`, `diff.ts`, `encoding.ts`, `regex.ts` (static ReDoS + VM timeout), `cron.ts`, `network.ts`, `curl.ts`, `pipeline.ts`, `llm-tokens.ts`.
2. **Modular Local Server Runtime (`src/server/`)** — Built purely on `node:http`, `node:https`, `node:tls`, `node:vm`, and `node:worker_threads`:
   - `app.ts` & `http-utils.ts`: Lightweight core server handling Slowloris timeouts, strict CSP/Origin guards, `/mock/*`, `/hook/:channel`, and ETag + Gzip static UI serving (supports both disk and embedded **Node.js SEA** assets).
   - `routes/network-routes.ts`: CORS-free HTTP/SSE/GraphQL/WebSocket/TLS proxies, HTTP Load Benchmarker, Mock CRUD & OpenAPI mounting, and Webhook SSE streams.
   - `routes/workspace-routes.ts`: Git-native `devanvil.json` Workspaces (`{{env.VAR}}`, `devanvil.local.json`, `.anvil` AES-256-GCM bundles), Collection Request Assertions/Chaining CRUD, Importers, and Zero-Trust Plugin CRUD/Execution.
   - `routes/tools-routes.ts`: Offline studio APIs (SQL Explain, Log Analyzer, Secrets, JWT, Crypto, Data, Diff, Regex, Pipelines, LLM Tokens, Cron, Network).
   - `plugin-loader.ts`: Hardened **Zero-Trust Sandbox** executing `~/.devanvil/plugins/<id>/` inside an isolated `node:worker_threads` Worker (`env: {}`, 48MB heap cap, hard `worker.terminate()` on 500ms timeout) + no-codegen `node:vm` context with primitive-only JSON boundaries (blocking `constructor.constructor` escapes).
   - `load-tester.ts`, `http-proxy.ts`, `ws-probe.ts`, `mock-store.ts`, `webhook-store.ts`, `workspace-store.ts`, `mcp.ts` (JSON-RPC 2.0 stdio server exposing 14 offline tools).
3. **Web Studio (`src/ui/`)** — Vanilla zero-CDN SPA using strict DOM helpers (`DevAnvil.h`) and `textContent` exclusively (`0` `innerHTML`, `0` inline scripts/styles), 100% compliant with `Content-Security-Policy: script-src 'self'`.
4. **CLI & Standalone Distribution (`src/cli.ts`, `scripts/build-sea.mjs`)** — Zero-dependency argument parser with `stdin` piping, CI exit codes (`scan`, `env`, `run`, `load`, `explain`, `logs`, `plugins`, `tls`, `mcp`), plus a self-contained CommonJS packager and **Node.js SEA** single-binary builder with all UI assets embedded.

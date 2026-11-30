# DevAnvil v2.1 Architecture

DevAnvil is structured into four cleanly separated layers with **zero runtime third-party dependencies** (`"dependencies": {}`), strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), and defense-in-depth security across every boundary.

```text
+---------------------------------------------------------------------------------+
| 1. Delivery Layer (CLI, Standalone SEA Binaries, MCP Server, Browser Studio)    |
|    - src/cli.ts & src/cli/*  Unified CLI (serve, mcp, run, load, scan, drift…)  |
|    - src/server/mcp.ts       16-Tool MCP Server (stdio + Streamable HTTP /mcp)  |
|    - src/ui/*                Zero-build 18-Studio UI (strict CSP, 0 innerHTML)  |
|    - docs/playground.js      100% client-side GitHub Pages Playground           |
+---------------------------------------------------------------------------------+
                                         |
                                         v
+---------------------------------------------------------------------------------+
| 2. Server & Security Middleware Layer                                           |
|    - src/server/app.ts             HTTP server, Slowloris guard, Host & Origin  |
|                                    guards (/api, /mcp, /mock, /hook), Bearer /  |
|                                    X-DevAnvil-Token auth, clean SSE shutdown    |
|    - src/server/http-utils.ts      Typed JSON readers, body caps, security hdrs |
|    - src/server/routes/                                                         |
|        network-routes.ts           Proxy, SSE, WS, GraphQL, Load, TLS, Mocks,   |
|                                    OpenAPI mount, Webhooks + live SSE stream    |
|        workspace-routes.ts         Workspaces, Runner, Importers (25 MB HAR),   |
|                                    Traffic Recorder, Worker+VM Plugins          |
|        tools-routes.ts             Offline studios (crypto, data, regex, cron,  |
|                                    SQL EXPLAIN, log analysis, OAuth, Protobuf)  |
+---------------------------------------------------------------------------------+
                                         |
                                         v
+---------------------------------------------------------------------------------+
| 3. Stateful Stores & Network Execution Engines                                  |
|    - src/server/http-proxy.ts      SSRF + dual-stack IP-pinned HTTP/SSE proxy   |
|    - src/server/ws-probe.ts        RFC 6455 WebSocket client (dual-stack pin)   |
|    - src/server/load-tester.ts     Concurrent HTTP benchmarker (fail-fast SSRF) |
|    - src/server/mock-store.ts      Dynamic Mock routes (max 100, 256 KB body)   |
|    - src/server/webhook-store.ts   Bounded Webhook capture (64 KB / 8 MB cap)   |
|    - src/server/recorder-store.ts  Traffic Recorder with secret redaction       |
|    - src/server/workspace-store.ts Atomic Git-native devanvil.json + .anvil AES |
|    - src/server/plugin-loader.ts   Hardened worker_threads + node:vm sandbox    |
+---------------------------------------------------------------------------------+
                                         |
                                         v
+---------------------------------------------------------------------------------+
| 4. Pure Zero-Dependency Core Engines (re-exported via src/index.ts SDK)         |
|    - version.ts          Single source of truth for DEVANVIL_VERSION            |
|    - security.ts         SSRF IPv4/IPv6 classifier, dual-stack DNS, safe JSON   |
|    - encoding.ts         Base64/Base64URL, Hex, URL, HTML, Unicode, Gzip        |
|    - crypto.ts           SHA/HMAC, AES-256-GCM, UUIDv4/v7, ULID, NanoID         |
|    - jwt.ts              HS/RS/ES256-512 sign, verify, alg:none/PEM confusion   |
|    - converters.ts       Unified facade + src/core/converters/{yaml,toml,xml,   |
|                          csv-query,schema,jsonpath-sql,helpers}.ts              |
|    - diff.ts             Line diff & order-independent Semantic JSON diff       |
|    - regex.ts            Static ReDoS analyzer + 250ms isolated VM runner       |
|    - cron.ts             5/6-field Cron parser, macros, UTC next runs           |
|    - network.ts          IPv4 CIDR subnetting, chmod, WCAG contrast             |
|    - curl.ts             cURL importer & code generator (fetch/Python/Go/…)     |
|    - pipeline.ts         31-op Transform Pipelines (4 MB growth + trace caps)   |
|    - secrets.ts          19-rule Secret Scanner, .env drift, Git staged, SARIF  |
|    - openapi.ts          OpenAPI 3.0 YAML/JSON parser & mock synthesizer        |
|    - contract-drift.ts   OpenAPI 3.0 live response contract drift validator     |
|    - oauth-protobuf.ts   RFC 7636 PKCE generator + Protobuf wire decoder        |
|    - llm-tokens.ts       BPE token estimator, cost table & context compactor    |
|    - importers.ts        Postman v2.1, HAR 1.2 (up to 25 MB) & .http importers  |
|    - runner.ts           Chained API Collection Runner + assertions + JUnit XML |
|    - tls.ts              Offline PEM X.509 & SSRF-guarded live TLS inspector    |
|    - sql-explain.ts      PostgreSQL JSON & SQLite EXPLAIN plan analyzer         |
|    - log-analyzer.ts     NDJSON/text log clustering, P95 latency & secret count |
+---------------------------------------------------------------------------------+
```

## Key Design Decisions

1. **Zero Runtime Dependencies (`"dependencies": {}`)**: Eliminates supply-chain risk and keeps install size tiny (~200 KB on npm). Everything runs on standard Node.js 20+ built-ins (`node:http`, `node:https`, `node:tls`, `node:crypto`, `node:zlib`, `node:vm`, `node:worker_threads`, `node:dns`, `node:test`).
2. **Modular Route Architecture**: `src/server/app.ts` handles lifecycle, authentication, Host/Origin guards, and static assets, delegating domain routes to `network-routes.ts`, `workspace-routes.ts`, and `tools-routes.ts`.
3. **Dual-Stack DNS Pinning Without TOCTOU**: `validateProxyTargetUrl` resolves and validates all DNS records up front; `http-proxy.ts`, `ws-probe.ts`, and `tls.ts` pin each validated address directly in socket lookup callbacks and fall back cleanly from IPv6 to IPv4 on retryable connect errors.
4. **Defense-in-Depth Across All HTTP Surfaces**:
   - Loopback Host allowlist covers `/api/*`, `/mcp`, `/mock/*`, and `/hook/*`.
   - Browser `Origin` validation protects `/api/*`, `/mcp`, and browser-originated `/hook/*`.
   - HTTP MCP `devanvil_scan_directory` is confined to `workspaceRoot` via `realpathSync` and disabled on unauthenticated non-loopback binds.
   - `process.env` is isolated from HTTP `{{env.*}}` interpolation by default.
   - All in-memory stores (`MockStore`, `WebhookStore`, `RecorderStore`, `runPipeline`, `PluginLoader`) enforce strict memory, item, and execution-time ceilings.
5. **Single Version Source of Truth**: `src/core/version.ts` exports `DEVANVIL_VERSION`, verified against `package.json`, `action.yml`, and `docs/github-action/action.yml` via `node scripts/sync-version.mjs --check`.
6. **Zero-Build, Strict-CSP Web UI**: `src/ui/` runs directly in any modern browser without bundlers, external fonts, or `innerHTML` sinks, with `⌘K` palette, `⌘Enter` execution, URL `#hash` deep linking, and an in-app authentication modal when `--auth-token` is active.

## Verification

Every layer is verified by `tests/` (**103 automated tests** across 19 suites: `core`, `security`, `server`, `v12`, `v13`, `v20`, `v21`, `v214`, `audit`, `hardening`, `ui-contract`, `coverage`) plus Playwright browser E2E (`scripts/e2e-ui.mjs`) running on Node 20 and Node 22 across Linux, macOS, and Windows.

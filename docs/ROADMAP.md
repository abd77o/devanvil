# DevAnvil Roadmap

Our goal is to make **DevAnvil** the undisputed #1 offline-first, zero-dependency developer workbench while staying lean, fast, and fiercely private.

## v1.0 — Core Foundation (Shipped)
- Zero runtime dependencies (`dependencies: {}`) on Node.js 20+
- 10 Local Studios (API Studio, Live Mock & SSE Webhooks, JWT Studio, Crypto & IDs, Data Studio, Diff Studio, Regex & ReDoS Lab, Pipeline Lab, Cron & Time, Network/Chmod/Color)
- Hardened SSRF/DNS-pinning, CSP, ReDoS VM timeout & prototype-pollution defenses
- Pipeable CLI + TypeScript SDK + Multi-stage Dockerfile

## v1.1 — Pro Studios & Performance Polish (Shipped)
- **OpenAPI 3.x / Swagger -> 1-Click Live Mock Server** (Web UI + `devanvil openapi spec.yaml --serve`)
- **Offline Secret & Leak Scanner + 1-Click Redactor + `.env` Drift Validator** (Web UI + CI CLI Gate)
- **Offline LLM Token, Cost & Context Budget Studio + Context Compactor**
- API Studio Auth Helper Bar, persistent local request history & Webhook Replay -> API Studio
- Sub-millisecond optimizations: in-memory ETag/Gzip static caching, pre-compiled VM regex runner, prefix/suffix-trimmed LCS diff, jump-optimized Cron scheduler & Slowloris server timeouts
- Reproducible `npm run bench` benchmark suite & hardened `docker-compose.yml`

## v1.2 — AI Agent MCP, Git-Native Workspaces & Real-World Workflow Parity (Shipped)
- [x] **Zero-Dependency Local MCP Server (`devanvil mcp`)** exposing 11 offline tools to Claude Code, Claude Desktop, Cursor & Windsurf
- [x] **Git-Native Persistent Workspaces & Environments (`devanvil.json`)** (`devanvil serve --workspace ./devanvil.json` + `{{VAR}}` interpolation)
- [x] **Postman v2.1, HAR 1.2 & `.http` Importer** -> API Collections & Live `/mock/*` Routes
- [x] **Record & Replay Mock Proxy** (1-click capture of live responses as offline `/mock/*` stubs)
- [x] **Full-Repository Secret Scanner + SARIF 2.1.0** (`devanvil scan . --sarif` respecting `.gitignore`)
- [x] **Live SSE Stream Tester (with TTFT)** + **Interactive JSON Tree Explorer** (filter & 1-click Copy JSONPath)

## v1.3 — Workspace Security, Collection Runner, TLS/X.509, GraphQL & WebSocket (Shipped)
- [x] **Workspace Secret Safety**: `{{env.VAR}}` runtime interpolation, gitignored `devanvil.local.json` overrides, automated Secret Audit & **AES-256-GCM `.anvil` Encrypted Bundles**
- [x] **Production Secret Scanner**: `devanvil scan --staged`, `.devanvilignore`, inline `devanvil-ignore` & sequential alphabet false-positive filtering
- [x] **API Collection Runner + Assertions + JUnit XML** (`devanvil run devanvil.json --junit report.xml` + Studio #14 button)
- [x] **Studio #15 — TLS / X.509 Certificate Inspector (Offline PEM + Live TLS + MCP tool #12)**, **GraphQL Studio + Introspection** & **RFC 6455 WebSocket Live Tester**
- [x] **GitHub Pages Live Playground Sync**: Interactive JSON Tree Explorer & Postman/HAR/`.http` -> `devanvil.json` + MCP Config

## v2.0 — The Sovereign Developer Platform (Shipped!)
- [x] **Concurrent HTTP Load & Latency Benchmarker (`devanvil load`)** — RPS, P50/P90/P95/P99, throughput & histogram with SSRF guard
- [x] **PostgreSQL & SQLite EXPLAIN ANALYZE Visualizer (`devanvil explain` + MCP #13)** — Exclusive node heat tree & automatic bottleneck insights
- [x] **Structured Log Analyzer & Error Fingerprinting (`devanvil logs` + MCP #14)** — NDJSON/text log stats, P95 latency & leaked secret detection
- [x] **Zero-Trust Sandboxed Local Plugin API (`~/.devanvil/plugins`)** — Isolated `node:vm` execution (no `fs`/`process`/network, 500ms CPU cap) + `devanvil plugins scaffold`
- [x] **Collection Runner Request Chaining (`extract`)** — Chain auth tokens & headers across multi-step API test suites
- [x] **Single Executable Binary Builder (`npm run build:sea`)** + **Composite GitHub Action (`docs/github-action/action.yml`)**

## v2.1 — Contract, Auth & Wire Intelligence (Shipped!)
- [x] **OpenAPI Contract Drift Detector (`devanvil drift` + MCP #15)** — Detects breaking schema drift, missing required fields, enum/type/format mismatches with 0–100 score
- [x] **Live Traffic Recorder -> Inferred OpenAPI 3.0.3 / Mocks / Collections** — Auto-captures API Studio traffic with sensitive headers redacted
- [x] **OAuth 2.0 / OIDC PKCE (RFC 7636) Debugger (`devanvil pkce`)** — S256 verifier/challenge generator + CSRF state/nonce/JWT callback audit
- [x] **Zero-Dependency Protobuf Binary Wire Decoder (`devanvil proto` + MCP #16)** — Hex/Base64 wire inspector with optional `.proto` schema mapping
- [x] **Load Benchmarker CI Performance Thresholds (`--max-p95`, `--min-rps`, `--max-error-rate`)** + **Baseline Regression Diff**
- [x] **Hardened `node:worker_threads` + no-codegen `node:vm` Plugin Sandbox** + **In-Browser Plugin Editor** + **Visual Assertions/Chaining Builder** + **Real Single-File SEA Bundler**

## v2.2.0 — Control Center & Professional Release Polish (Shipped)
- [x] **Control Center landing dashboard** (`src/ui/tools-home.js`) opened by default: local-first hero, live `/api/health` runtime status, first-60-seconds launch path, featured Studio actions, trust badges (`0 deps`, `100% offline`, `MIT`, `SSRF Strict`) and command-palette entry point
- [x] **Molten Obsidian Refined UI layer** (`src/ui/styles.css`): elevated cards, clearer hierarchy, focus-visible rings, responsive grids, reduced-motion support, local-first topbar metadata and refined dark/light contrast
- [x] **Release/docs consistency**: README badges/tests (**111/111**), Studio screenshots, version pins and launch kit synchronized to `v2.2.0`; UI contract covers Control Center + 18 Studios
- [x] **Distribution maintained**: npm (`devanvil@2.2.0`), GitHub Release, GHCR/Docker and Homebrew tap

## v2.3+ — Distribution & Next Frontiers
- [x] **Publish to npm Registry (`npx devanvil serve`), Homebrew Tap & GHCR/Docker Hub** (`devanvil@2.2.0`, GitHub Release v2.2.0, GHCR & Homebrew tap)
- [ ] **Multi-file Git-Friendly Workspaces (`.devanvil/` per-request files)** for large engineering teams
- [ ] **Lightweight Native Desktop Tray Shell** (macOS / Windows / Linux)

Have an idea? Open a [Feature Request](https://github.com/abd77o/devanvil/issues/new?template=feature_request.md)!

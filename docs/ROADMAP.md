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

## v2.0 — Ecosystem (Contributions Welcome!)
- [ ] **Publish to npm, Homebrew & Docker Hub** (`npx devanvil serve`)
- [ ] **GitHub Actions CI Marketplace Action** (`devanvil-action` for zero-dep SARIF secret, `.env` & API Collection checks)
- [ ] **Zero-Trust Local Plugin API** (load community studios from `~/.devanvil/plugins`)
- [ ] **Standalone Single-Binary Releases** (Node SEA / Tauri lightweight desktop shell)
- [ ] **SQLite / Postgres Explain-Plan Visualizer** (paste `EXPLAIN ANALYZE` JSON -> interactive flame/tree chart)

Have an idea? Open a [Feature Request](https://github.com/abd77o/devanvil/issues/new?template=feature_request.md)!

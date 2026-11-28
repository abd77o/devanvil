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

## v1.2 — Next Up (Contributions Welcome!)
- [ ] **WebSocket & gRPC-Web Live Tester** (built on Node's native WebSocket support)
- [ ] **HAR & Postman v2.1 Collection Importer** -> API Studio & Mock Routes
- [ ] **Workspace Profiles & Encrypted Export/Import** (AES-256-GCM `.anvil` workspace bundles)
- [ ] **GitHub Actions CI Marketplace Action** (`devanvil-action` for zero-dep secret & `.env` checks)

## v2.0 — Ecosystem
- [ ] **Zero-Trust Local Plugin API** (load community studios from `~/.devanvil/plugins`)
- [ ] **Standalone Single-Binary Releases** (Node SEA / Tauri lightweight desktop shell)
- [ ] **SQLite / Postgres Explain-Plan Visualizer** (paste `EXPLAIN ANALYZE` JSON -> interactive flame/tree chart)

Have an idea? Open a [Feature Request](https://github.com/abd77o/devanvil/issues/new?template=feature_request.md)!

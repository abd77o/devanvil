# DevAnvil v2.0 Community Launch Kit

Ready-to-use launch templates for sharing **DevAnvil v2.0 — The Sovereign Developer Platform** with the developer community (Hacker News, Reddit, X/Twitter, Dev.to, npm & Homebrew).

---

## 1. Pre-Launch Checklist
1. **Enable GitHub Actions CI & Release Workflows**: Copy `docs/github-actions-ci.yml` -> `.github/workflows/ci.yml` and `docs/github-actions-release.yml` -> `.github/workflows/release.yml` (via GitHub UI or with a PAT that includes the `workflow` scope).
2. **Publish to npm** (`devanvil@2.0.0`, `176 kB`, 0 runtime deps):
   ```bash
   npm login
   npm publish --access public
   ```
3. **Homebrew Tap** (optional): Publish `docs/homebrew/devanvil.rb` to `abd77o/homebrew-tap` so macOS/Linux users can run `brew install abd77o/tap/devanvil`.
4. **Live Playground**: Verify `https://abd77o.github.io/devanvil/` loads all browser studios including **SQL EXPLAIN Visualizer** and **Log Analyzer**.

---

## 2. Hacker News (`Show HN`)

**Title:**
> Show HN: DevAnvil v2.0 – 17 offline dev studios, 14 MCP tools, k6-lite load bench & SQL EXPLAIN visualizer in 176 kB with 0 runtime deps

**Maker Comment:**
> Hi HN! I built DevAnvil because modern dev workflows force us to juggle 12 separate tools—cloud API clients requiring logins, ad-filled JWT/JSON/SQL sites, separate load testers, log parsers, and secret scanners.
>
> **DevAnvil v2.0** packs **17 local studios + a pipeable CLI + a 14-tool AI Agent MCP Server (`devanvil mcp`)** into one **176 kB** Node.js 20+ package with **zero runtime npm dependencies** (`"dependencies": {}`):
> - **HTTP Load Benchmarker (`devanvil load`)**: Concurrent RPS, throughput, P50/P90/P95/P99, 6-bucket histogram & Baseline Regression Diff—SSRF/DNS-pinning guarded.
> - **PostgreSQL & SQLite `EXPLAIN ANALYZE` Visualizer (`devanvil explain` + MCP tool #13)**: Exclusive node heat tree + automated detection of Seq Scans, Disk Sorts, and 10x+ Cardinality Drift (~125k plans/sec).
> - **Structured Log Analyzer (`devanvil logs` + MCP tool #14)**: NDJSON/app log error fingerprinting (normalizing UUIDs/IPs/durations), P95 latency & leaked secret detection.
> - **Zero-Trust Local Plugin Engine (`~/.devanvil/plugins`)**: Executes custom plugins inside isolated `node:worker_threads` + no-codegen `node:vm` (primitive-only JSON boundaries preventing `constructor.constructor` escapes, 48MB heap cap, hard terminate on 500ms timeout) with an in-browser code editor.
> - **Git-Native API Workspaces (`devanvil.json`) + Chained Collection Runner (`devanvil run --junit`)**: `{{env.VAR}}`, gitignored `devanvil.local.json`, AES-256-GCM `.anvil` bundles, Postman/HAR/`.http` import, and JSONPath/header Request Chaining.
> - **TLS/X.509 Inspector, GraphQL Studio, RFC 6455 WebSocket Probe, OpenAPI -> Live Mock Server, SSE Webhooks, and `--staged` SARIF Secret Guard.**
>
> Live zero-install browser demo: https://abd77o.github.io/devanvil/
> Repo: https://github.com/abd77o/devanvil — would love security reviews, feedback, and ideas!

---

## 3. Reddit (`r/selfhosted`, `r/programming`, `r/node`, `r/devops`)

**Title:**
> DevAnvil v2.0: 17 offline developer studios + 14-tool MCP server + k6-lite load bench + SQL EXPLAIN visualizer + Zero-Trust Worker plugins (0 runtime deps, 176 kB)

**Key Talking Points:**
- Zero telemetry, zero cloud login, zero external CDNs, `read_only: true` Docker image (~49MB RSS).
- Dedicated adversarial security suite (`npm test`): SSRF/DNS-pinning, ReDoS VM timeout, Worker+VM plugin escape tests (`constructor.constructor`), prototype pollution, JWT alg confusion, strict CSP.
- Reproducible benchmarks (`npm run bench`): 272k UUIDv7/s, 125k SQL EXPLAIN analyses/s, 52k secret scans/s, 47k MCP calls/s.

---

## 4. X / Twitter Launch Thread (4 Posts)

**Post 1:**
> Stop pasting production JWTs, `.env` secrets, SQL query plans, and server logs into random websites.
>
> **DevAnvil v2.0** is open-source, 100% offline, and has **ZERO runtime npm dependencies**.
>
> 17 studios · 14 AI Agent MCP tools · 176 kB · MIT.
> https://github.com/abd77o/devanvil

**Post 2:**
> New in v2.0:
> - `devanvil load` — Concurrent HTTP Load Bench (RPS, P95/P99, Histogram + Baseline Diff)
> - `devanvil explain` — Postgres & SQLite EXPLAIN ANALYZE bottleneck visualizer
> - `devanvil logs` — NDJSON error fingerprinting + leaked secret count
> - `devanvil plugins` — Zero-Trust Worker + VM sandboxed plugins

**Post 3:**
> Give Claude Code, Cursor, or Windsurf **14 deterministic offline tools** in 1 line:
>
> `devanvil mcp`
>
> Secret scanning, `.env` drift, SQL EXPLAIN analysis, Log fingerprinting, X.509 cert inspection, OpenAPI->Mock, JWT audit, ReDoS-safe Regex & more—zero cloud calls.

**Post 4:**
> Engineered for security & speed:
> - `"dependencies": {}` (zero supply-chain bloat)
> - `node:worker_threads` + no-codegen VM plugin isolation
> - Strict CSP (`0` `innerHTML`, `0` inline scripts)
> - SSRF + DNS-pinning on Proxy/Load/TLS/WebSocket
> - 45 automated & adversarial security tests
>
> Try live in your browser: https://abd77o.github.io/devanvil/

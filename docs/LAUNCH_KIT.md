# DevAnvil v2.2.0 — Master Launch Kit & Growth Playbook

Everything you need to launch **DevAnvil v2.2.0** across **Hacker News (Show HN)**, **Reddit**, **X / Twitter**, **LinkedIn**, **Product Hunt**, **Dev.to / Hashnode**, **MCP Directories**, and **Developer Newsletters** — written in **anti-hype, high-signal engineering prose** tailored to each community's rules.

> **Ready-to-attach visual assets already in `docs/`:**
> - **Social Preview / OpenGraph Card (1280×640, v2.2.0):** `docs/social-preview.png` (also upload in GitHub → Settings → General → Social Preview)
> - **Animated Studio Walkthrough GIF:** `docs/demo.gif`
> - **Hero Banner:** `docs/hero-banner.png`
> - **Studio Screenshots:** `docs/studio-openapi.png`, `docs/studio-secrets.png`, `docs/studio-llm.png`, `docs/architecture.png`
> - **MCP Registry Entries:** `docs/MCP_DIRECTORIES.md`

---

## One-Click Pre-Filled Submit Links

Click any link below while logged into your account — the title and URL are pre-filled automatically:

| Platform | Direct Action Link |
|---|---|
| **Hacker News (`Show HN`)** | [Submit Show HN (GitHub Repo)](https://news.ycombinator.com/submitlink?u=https%3A%2F%2Fgithub.com%2Fabd77o%2Fdevanvil&t=Show+HN%3A+DevAnvil+%E2%80%93+18+offline+dev+studios+%26+16-tool+MCP+server+%280+deps%2C+202+KB%29) |
| **Reddit `r/node`** | [Post to r/node](https://www.reddit.com/r/node/submit?title=I%20built%20an%2018-studio%20offline%20Developer%20Platform%20%2B%2016-tool%20MCP%20Server%20in%20Node.js%2020%2B%20with%20ZERO%20runtime%20dependencies%20%28~202%20KB%29) |
| **Reddit `r/selfhosted`** | [Post to r/selfhosted](https://www.reddit.com/r/selfhosted/submit?title=DevAnvil%20v2.1%3A%20100%25%20offline%2C%20zero-telemetry%20developer%20workbench%20%28API%20client%2C%20mocks%2C%20webhooks%2C%20JWT%2C%20SQL%20EXPLAIN%2C%20MCP%29%20in%20a%20tiny%20read-only%20container) |
| **Reddit `r/mcp`** | [Post to r/mcp](https://www.reddit.com/r/mcp/submit?title=DevAnvil%3A%20Zero-dependency%2C%20100%25%20offline%2016-tool%20MCP%20server%20%28stdio%20%26%20Streamable%20HTTP%29%20for%20secret%20scanning%2C%20SQL%20EXPLAIN%2C%20OpenAPI%20drift%2C%20JWT%20%26%20Protobuf) |
| **Reddit `r/webdev`** | [Post to r/webdev](https://www.reddit.com/r/webdev/submit?title=Showoff%20Saturday%3A%20I%20replaced%2015%20ad-filled%20dev%20sites%20with%20one%20offline%20202%20KB%20workbench%20%280%20runtime%20deps%20%2B%20live%20browser%20playground%29) |
| **X / Twitter** | [Compose Launch Tweet](https://x.com/intent/tweet?text=Stop%20pasting%20prod%20JWTs%2C%20.env%20secrets%2C%20SQL%20EXPLAIN%20plans%20%26%20logs%20into%20random%20websites.%0A%0AI%20built%20DevAnvil%20%E2%80%94%2018%20offline%20dev%20studios%20%2B%2016-tool%20MCP%20server%20%28stdio%20%26%20HTTP%29%20in%20~202%20KB%20with%20ZERO%20runtime%20deps.%0A%0ALive%20demo%3A%20https%3A%2F%2Fabd77o.github.io%2Fdevanvil%2F%0AGitHub%3A%20https%3A%2F%2Fgithub.com%2Fabd77o%2Fdevanvil) |
| **LinkedIn** | [Share Link on LinkedIn](https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgithub.com%2Fabd77o%2Fdevanvil) |

---

## 1. Hacker News (`Show HN`)

> **HN Rules & Tips:**
> - Submit the **GitHub Repo URL** (`https://github.com/abd77o/devanvil`) — HN readers inspect source code first.
> - Title is **78 characters** (under HN's 80-char limit), zero emojis, no marketing adjectives.
> - Post the **Maker Comment immediately** (within 60 seconds of submitting) and stay online for 2–3 hours to answer technical questions candidly.
> - **Best launch window:** Tuesday–Thursday, **13:30–15:30 UTC** (**15:30–17:30 Cairo time** / **08:30–10:30 US Eastern**).

### Title
```text
Show HN: DevAnvil – Control Center, 18 offline studios & 16-tool MCP (0 deps)
```

### URL
```text
https://github.com/abd77o/devanvil
```

### First Maker Comment (Post immediately after submission)
```text
Hi HN — I built DevAnvil because my day-to-day workflow kept forcing me to bounce between cloud API clients that require accounts, ad-heavy jwt/json/regex sites, separate load testers, log parsers, and secret scanners — all while accidentally tempting me to paste production tokens or .env files into third-party tabs.

DevAnvil packs 18 local browser studios, a pipeable CLI, and a 16-tool offline MCP server into one compact TypeScript/Node 20+ package with strictly zero runtime npm dependencies ("dependencies": {}).

Try it in 5 seconds:
- Zero-install browser demo (100% client-side, zero network calls): https://abd77o.github.io/devanvil/
- Local Studio + Mock Server + Streamable HTTP MCP (/mcp): npx devanvil
- 16-tool stdio MCP server for Claude Code / Cursor: npx -y devanvil mcp
- Homebrew (macOS/Linux): brew install abd77o/tap/devanvil
- Standalone SEA binaries (no Node needed) & GHCR Docker image are also in Releases.

What's inside (all built on Node built-ins: node:crypto, node:http, node:tls, node:vm, node:worker_threads):
1. API & Contract Engineering: CORS-free local proxy + Multipart Builder, Traffic Recorder (redacts secrets and exports OpenAPI 3.0 / live /mock/* routes / Collections), OpenAPI Contract Drift detector, Git-native workspaces (devanvil.json + gitignored devanvil.local.json + AES-256-GCM .anvil bundles), and a chained Collection Runner with JUnit XML.
2. Performance & Observability: Concurrent HTTP Load Benchmarker with P50/P90/P95/P99 latency histograms & CI thresholds (--max-p95, --min-rps), PostgreSQL/SQLite EXPLAIN ANALYZE bottleneck visualizer, and structured NDJSON/app log error fingerprinting.
3. Protocols & Security: Raw Protobuf binary wire decoder (Hex/Base64 + optional .proto mapping), offline OAuth 2.0/OIDC PKCE (RFC 7636) debugger, TLS/X.509 inspector, RFC 6455 WebSocket probe, GraphQL & SSE tester, JWT HS/RS/ES256 signer/auditor, .gitignore-aware SARIF 2.1.0 secret scanner (--staged pre-commit mode), and bidirectional JSON/YAML/TOML/CSV/XML/TypeScript/JSON Schema converters.
4. 16-Tool AI Agent MCP Server: Both stdio and Streamable HTTP (POST /mcp with batch JSON-RPC 2.0 & Origin Guard) so coding agents can deterministically run secret scans, SQL EXPLAIN analysis, contract drift checks, JWT audits, sandboxed regex tests, and Protobuf decoding completely offline.

Security design choices I'd especially love HN to poke holes in:
- Plugins (~/.devanvil/plugins) run inside an isolated node:worker_threads + no-codegen node:vm context with primitive-only JSON boundaries (blocking constructor.constructor escapes), a 48 MB heap cap, and hard worker termination on 500 ms timeout.
- Every network feature (HTTP Proxy, Load Bench, TLS probe, WebSocket probe) passes through a shared SSRF guard with DNS resolution pinning that blocks loopback, RFC 1918, CGNAT, cloud metadata (169.254.169.254), NAT64, Teredo, 6to4, and IPv4-mapped IPv6 by default.
- The XML parser rejects <!DOCTYPE> and <!ENTITY> declarations (XXE / Billion Laughs), caps nesting depth at 32, and strips __proto__/constructor/prototype keys (same for JSON/YAML/TOML).
- The Studio UI enforces a strict CSP with zero inline scripts and zero innerHTML sinks; Playwright Chromium E2E tests all 18 studios on every push alongside Linux/macOS/Windows Node 20/22 CI (111/111 tests).

Happy to answer questions on the zero-dependency trade-offs, the plugin sandbox, or any edge cases you spot in the codebase!
```

### Ready-to-Use Answers to Tough HN Questions
- **"Why Node.js instead of Rust/Go?"**
  > Because 90% of web/backend engineers already have `npx` on their machine (`npx devanvil` starts in ~1s with zero compile step), Node 20+ ships rock-solid OpenSSL-backed `node:crypto`, `node:tls`, `node:vm`, and `node:worker_threads` out of the box, and the same codebase doubles as a programmatic ESM library (`import { scanDirectory, parseXml, analyzeExplainPlan } from 'devanvil'`) plus standalone SEA binaries for environments without Node.
- **"Is `dependencies: {}` actually safer than vetted libraries?"**
  > Fair question! Writing your own crypto primitives would be a mistake — which is why DevAnvil delegates 100% of cryptography, hashing, TLS, and compression to Node's native OpenSSL/zlib bindings (`node:crypto`, `node:tls`, `node:zlib`). For formats (YAML/TOML/XML/Protobuf wire/SQL EXPLAIN), keeping parsers minimal, non-executing, depth-capped, and fuzz/adversarial-tested eliminates transitive supply-chain churn and keeps the entire package at ~477 KB.
- **"Why did macOS Gatekeeper / Windows SmartScreen warn on the SEA binary?"**
  > The GitHub Actions release binaries are built cleanly via Node SEA and verified with `SHA256SUMS.txt`, but are not yet signed with an Apple Developer ID / Windows EV cert. That's documented upfront in the README; if you prefer signed/verified package paths today, use `npx devanvil`, `brew install abd77o/tap/devanvil`, or the GHCR container.

---

## 2. Reddit Launch Posts (4 Tailored Angles — No Cross-Post Spam)

> **Reddit Tips:** Never paste the exact same body across subreddits. Space posts out over 24–48 hours and engage genuinely in the comments.

### A. `r/node` (Engineering & Native Node 20+ Primitives Angle)
**Title:**
```text
I built an 18-studio offline Developer Platform + 16-tool MCP Server in Node.js 20+ with ZERO runtime dependencies (~477 KB)
```
**Body:**
```markdown
Over the last few weeks I challenged myself to see how far modern **Node.js 20/22 built-ins alone** can go without pulling in Express, Axios, Zod, js-yaml, or a single runtime dependency (`"dependencies": {}`).

The result is **DevAnvil v2.2.0** — an MIT-licensed, 100% offline developer workbench (~477 KB on npm) that ships a 18-studio web UI, pipeable CLI, ESM library, and a 16-tool MCP server (`stdio` + Streamable HTTP `POST /mcp`).

### Interesting Node.js implementation details
- **Zero-Trust Plugin Sandbox (`src/server/plugin-loader.ts`)**: Runs user plugins inside `node:worker_threads` + `node:vm` (`codeGeneration: { strings: false, wasm: false }`) with JSON-serialized primitive boundaries to block `constructor.constructor` escapes, a 48 MB V8 resource limit, and `worker.terminate()` on timeout.
- **SSRF Guard + DNS Pinning (`src/core/security.ts`)**: Shared across the HTTP proxy, concurrent Load Benchmarker, TLS inspector, and raw RFC 6455 WebSocket probe — resolves DNS first, validates against private/CGNAT/metadata/NAT64/IPv4-mapped IPv6 ranges, and pins the resolved IP on the outbound socket.
- **Zero-Dep Parsers with Depth & Prototype Guards**: Bidirectional JSON / YAML / TOML / CSV / XXE-safe XML (`<!DOCTYPE>` & `<!ENTITY>` rejected), Protobuf binary wire decoder, OpenAPI 3.0 → live `/mock/*` generator, and PostgreSQL/SQLite `EXPLAIN ANALYZE` tree parser.
- **Native Test Runner & Coverage**: 64 unit/integration/adversarial security tests using only `node:test` and `node:assert`, plus cross-OS GitHub Actions CI (`ubuntu`, `macos`, `windows`, Node 20/22) and Playwright Chromium E2E across all 18 studios.
- **Single Executable Applications (SEA)**: `scripts/build-sea.mjs` builds standalone Linux/macOS/Windows binaries verified with SHA-256 checksums.

### Try it out
- **Quick run:** `npx devanvil`
- **16-tool MCP server:** `npx -y devanvil mcp` (or `POST http://127.0.0.1:4321/mcp` in serve mode)
- **Browser playground (no install):** https://abd77o.github.io/devanvil/
- **Repo:** https://github.com/abd77o/devanvil

Would love feedback from fellow Node engineers — especially on the `worker_threads` + `vm` plugin isolation model or any Windows/ESM edge cases!
```

---

### B. `r/selfhosted` (Privacy, Local-First & Docker Angle)
**Title:**
```text
DevAnvil v2.2: 100% offline, zero-telemetry developer workbench (API client, mocks, webhooks, JWT, SQL EXPLAIN, MCP) in a tiny read-only container
```
**Body:**
```markdown
If you're tired of cloud-only API clients forcing logins (Postman/Insomnia) and don't want to paste production JWTs, `.env` files, database query plans, or raw server logs into random online tools, I built **DevAnvil** as a single self-hostable replacement.

### Why it fits a self-hosted / privacy-first setup
- **100% Offline & Zero Telemetry:** No accounts, no analytics, no external CDN fonts/scripts, strict CSP.
- **Zero Runtime Dependencies:** Built solely on Node.js 20+ built-ins (~477 KB package, tiny Alpine container).
- **Hardened Container Ready:** Runs cleanly with `read_only: true`, non-root user, and SSRF protection blocking private/LAN IPs by default (opt-in flag when you want to test LAN services).
- **18 Built-in Studios in one UI:**
  - CORS-free API Client + Multipart Builder + Traffic Recorder (auto-redacts secrets & exports OpenAPI/Mocks)
  - Live Mock Server (`/mock/*`) & Real-time SSE Webhook Inspector (`/hook/*`)
  - OpenAPI Contract Drift Detector & Chained Collection Runner (JUnit XML)
  - HTTP Load Benchmarker (RPS, P50/P95/P99 histogram)
  - PostgreSQL & SQLite `EXPLAIN ANALYZE` Visualizer & Structured Log Error Fingerprinter
  - Secret & `.env` Drift Scanner (SARIF 2.1.0), TLS/X.509 Inspector, WebSocket/GraphQL/SSE, OAuth2 PKCE, Protobuf Wire Decoder, JWT/Crypto, Data Converter (JSON/YAML/TOML/CSV/XML), Semantic Diff, Regex/ReDoS Lab, Cron, CIDR & Chmod.
- **Bonus for Local AI users:** Includes a built-in **16-tool offline MCP server** on both `stdio` and Streamable HTTP (`POST /mcp`).

### Quick Docker Start
```bash
docker run --rm -p 4321:4321 --read-only ghcr.io/abd77o/devanvil:latest
```
Or try the in-browser static playground first (zero network calls): https://abd77o.github.io/devanvil/

Source (MIT): https://github.com/abd77o/devanvil
```

---

### C. `r/mcp` & `r/ClaudeAI` (AI Agent 16-Tool Offline MCP Angle)
**Title:**
```text
DevAnvil: Zero-dependency, 100% offline 16-tool MCP server (stdio & Streamable HTTP) for secret scanning, SQL EXPLAIN, OpenAPI drift, JWT & Protobuf
```
**Body:**
```markdown
LLMs are great at reasoning, but terrible at exact byte-level tasks: auditing JWT signatures, decoding raw Protobuf wire hex, checking `.gitignore`-aware repos for leaked secrets, analyzing Postgres `EXPLAIN ANALYZE` JSON trees, or safely testing untrusted regexes without freezing.

I built **DevAnvil** — an MIT-licensed, **zero-runtime-dependency**, 100% offline developer platform that exposes **16 deterministic MCP tools** to Claude Code, Cursor, Windsurf, and custom MCP clients over **both `stdio` and Streamable HTTP (`POST /mcp`)**.

### Add to Claude Code in 1 command
```bash
claude mcp add devanvil -- npx -y devanvil mcp
```

### Or connect via Streamable HTTP
```bash
npx -y devanvil serve
# Endpoint: http://127.0.0.1:4321/mcp (JSON-RPC 2.0 single/batch + Origin Guard)
```

### All 16 Offline MCP Tools
1. `devanvil_scan_secrets` — 24+ rules + Shannon entropy secret detection
2. `devanvil_scan_directory` — `.gitignore`-aware repo scan returning SARIF 2.1.0
3. `devanvil_check_env` — `.env` vs `.env.example` drift check
4. `devanvil_openapi_to_mocks` — OpenAPI 3.0 YAML/JSON → mock routes
5. `devanvil_check_contract_drift` — Compare live API payloads against OpenAPI schemas
6. `devanvil_jwt_audit` — Decode, verify & security-audit JWTs (blocks `alg:none` & HMAC key confusion)
7. `devanvil_regex_test` — Static ReDoS detection + 250 ms isolated VM execution
8. `devanvil_explain_sql` — PostgreSQL & SQLite `EXPLAIN ANALYZE` bottleneck detection
9. `devanvil_analyze_logs` — NDJSON/app log error fingerprinting, P95 latency & leaked secrets
10. `devanvil_decode_protobuf` — Raw Protobuf wire decoder (Hex/Base64 + optional `.proto` mapping)
11. `devanvil_inspect_cert` — Offline PEM X.509 & SSRF-guarded live TLS certificate inspection
12. `devanvil_convert_data` — JSON ⇄ YAML ⇄ TOML ⇄ CSV ⇄ XXE-safe XML → TypeScript / JSON Schema
13. `devanvil_semantic_diff` — Order-independent structural JSON diff
14. `devanvil_llm_tokens` — Offline BPE token & cost estimator + context compactor
15. `devanvil_generate_id` — CSPRNG UUIDv4, RFC 9562 UUIDv7, ULID, NanoID & API keys
16. `devanvil_cron_explain` — Cron humanizer + exact UTC next runs

Zero cloud calls, zero telemetry, 477 KB package, 111/111 tests passing across Linux/macOS/Windows.
- GitHub: https://github.com/abd77o/devanvil
- Browser Demo: https://abd77o.github.io/devanvil/
```

---

### D. `r/webdev` (Showoff Saturday) / `r/SideProject`
**Title:**
```text
Showoff Saturday: I replaced 15 ad-filled dev sites with one offline 477 KB workbench (0 runtime deps + live browser playground)
```
**Body:**
```markdown
Every week I found myself opening jwt.io, CyberChef, regex101, Postman, Webhook.site, random YAML/XML converters, and SQL EXPLAIN viewers — half of them full of ads or requiring logins.

So I built **DevAnvil** — a single, 100% offline local web studio (+ CLI + 16-tool AI MCP server) with **zero runtime dependencies** (`"dependencies": {}`) and **zero build bloat** (plain HTML/CSS/vanilla JS UI with strict CSP, `#hash` deep-linking, `Ctrl+K` palette, and `Ctrl+Enter` instant execution).

You can test the client-side studios right in your browser with zero install or sign-up:
👉 **Live Playground:** https://abd77o.github.io/devanvil/

Or spin up the full local server (with CORS-free API proxy, Multipart Builder, `/mock/*` server, SSE Webhooks, Load Bench, and `POST /mcp`) in one command:
```bash
npx devanvil
```

Source (MIT, 111/111 tests + Chromium E2E across all 18 studios): https://github.com/abd77o/devanvil

Curious which studio you'd use most — and what's still missing from your daily toolbox!
```

---

## 3. X / Twitter Launch Threads

### English Thread (6 Posts — Attach Visuals!)

**Post 1** *(Attach `docs/social-preview.png`)*
```text
Stop pasting prod JWTs, .env secrets, SQL EXPLAIN plans, and server logs into random ad-filled websites.

I built DevAnvil — 18 offline developer studios + a 16-tool AI Agent MCP server in ~477 KB with ZERO runtime npm dependencies.

Try it live in your browser (0 network calls): https://abd77o.github.io/devanvil/
GitHub (MIT): https://github.com/abd77o/devanvil

🧵 Here's what's inside:
```

**Post 2** *(Attach `docs/demo.gif`)*
```text
1/ One command gives you a full local Developer Studio on localhost:4321:

`npx devanvil`

• CORS-free API Studio + Multipart Builder + Traffic Recorder
• OpenAPI → Live `/mock/*` Server & Contract Drift Detector
• Real-time SSE Webhook Inspector (`/hook/*`)
• URL `#hash` deep-linking, `Ctrl+K` palette & `Ctrl+Enter` run
```

**Post 3** *(Attach `docs/studio-openapi.png`)*
```text
2/ Built-in Performance, Protocols & Observability — zero extra installs:

• `devanvil load` — Concurrent HTTP Load Bench (RPS, P95/P99 + CI gates)
• `devanvil explain` — Postgres & SQLite EXPLAIN ANALYZE bottleneck visualizer
• `devanvil logs` — NDJSON error fingerprinting + leaked secret count
• `devanvil proto` — Raw Protobuf binary wire decoder + `.proto` mapping
• Offline OAuth2/OIDC PKCE (RFC 7636) & TLS/X.509 Inspector
```

**Post 4** *(Attach `docs/studio-secrets.png`)*
```text
3/ Give Claude Code, Cursor, or Windsurf 16 deterministic OFFLINE MCP tools in 1 line:

`claude mcp add devanvil -- npx -y devanvil mcp`

Supports BOTH `stdio` and Streamable HTTP (`POST /mcp`).
Secret/SARIF scanning, SQL EXPLAIN, OpenAPI drift, JWT audit, ReDoS-safe Regex, Protobuf decode & XML/YAML/TOML/JSON conversion — zero cloud calls.
```

**Post 5**
```text
4/ Hardened like a security tool, not a toy:

• `"dependencies": {}` (0 supply-chain bloat)
• Zero-Trust Plugins in `worker_threads` + no-codegen `vm` (blocks `constructor.constructor` escapes)
• SSRF + DNS pinning across Proxy, Load Bench, TLS & WebSockets
• XXE-safe XML parser (`<!DOCTYPE>`/`<!ENTITY>` blocked)
• 111/111 tests + Playwright 18-studio Chromium E2E across Linux, macOS & Windows
```

**Post 6**
```text
5/ Install however you like:

• `npx devanvil`
• `brew install abd77o/tap/devanvil`
• `docker run --rm -p 4321:4321 --read-only ghcr.io/abd77o/devanvil:latest`
• Standalone binaries (no Node.js required) in GitHub Releases

Star / try / break it here:
https://github.com/abd77o/devanvil
```

---

### الخيط العربي على X / Twitter (5 تغريدات — أرفق `docs/social-preview.png` و `docs/demo.gif`)

**تغريدة 1** *(أرفق `docs/social-preview.png`)*
```text
توقف عن لصق توكنات JWT، وملفات .env، وخطط SQL EXPLAIN، وسجلات السيرفر في مواقع عشوائية مليئة بالإعلانات أو تطبيقات تطلب تسجيل دخول!

أطلقت DevAnvil v2.2.0 — منصة مطورين مفتوحة المصدر (MIT) تعمل 100% أوفلاين وبـ 0 مكتبات خارجية وقت التشغيل، في ~477 KB فقط!

18 ستوديو محلي + 16 أداة MCP للذكاء الاصطناعي + CLI كامل.
جرّبها الآن في المتصفح بدون تثبيت: https://abd77o.github.io/devanvil/
GitHub: https://github.com/abd77o/devanvil

🧵 تفاصيل المنصة:
```

**تغريدة 2** *(أرفق `docs/demo.gif`)*
```text
1/ بأمر واحد فقط (`npx devanvil`) تحصل على 18 ستوديو محلي في المتصفح:
• API Studio + Multipart Builder + تسجيل الترافيك وتحويله لـ OpenAPI وموكس تلقائيًا
• كشف انحراف العقود (OpenAPI Contract Drift)
• خادم Mock حي (`/mock/*`) + Webhook Inspector (`/hook/*`)
• اختصارات Ctrl+K و Ctrl+Enter وروابط مباشرة `#hash` لكل ستوديو
```

**تغريدة 3**
```text
2/ أدوات أداء وتشخيص وبروتوكولات بدون تثبيت 10 أدوات منفصلة:
• اختبار ضغط HTTP مع P95/P99 وبوابات CI (`devanvil load`)
• محلّل خطط PostgreSQL & SQLite EXPLAIN ANALYZE
• محلّل Logs مع Error Fingerprinting وكشف التسريبات
• فك تشفير Protobuf Wire الخام + OAuth2 PKCE + فاحص شهادات TLS/X.509
• تحويل ثنائي الاتجاه JSON ⇄ YAML ⇄ TOML ⇄ CSV ⇄ XML (محمي ضد XXE)
```

**تغريدة 4**
```text
3/ امنح Claude Code أو Cursor أو Windsurf عدد 16 أداة أوفلاين حتمية بسطر واحد:

`claude mcp add devanvil -- npx -y devanvil mcp`

وتدعم أيضًا Streamable HTTP MCP مباشرة على `POST /mcp`!
فحص أسرار Git (SARIF 2.1.0)، تحليل SQL EXPLAIN، فحص JWT، Regex محمي ضد ReDoS، وProtobuf — كل شيء على جهازك فقط.
```

**تغريدة 5**
```text
4/ مبنية بعقلية أمنية صارمة:
• `dependencies: {}` (صفر مكتبات خارجية)
• عزل الإضافات داخل `worker_threads + VM`
• حماية SSRF + DNS Pinning لكل أدوات الشبكة
• 111/111 اختبار ناجح + اختبار Playwright Chromium لجميع الـ 18 ستوديو على Linux و macOS و Windows

ثبّتها عبر npm أو Homebrew أو Docker أو Binary مستقل:
https://github.com/abd77o/devanvil
```

---

## 4. LinkedIn Launch Posts (English & Arabic)

### LinkedIn (English) *(Attach `docs/social-preview.png` or `docs/demo.gif`)*
```text
How many tabs and cloud accounts does it take just to debug an API, inspect a JWT, check an EXPLAIN ANALYZE plan, decode a Protobuf payload, and scan a repo for leaked secrets?

Too many — and most of them tempt engineers into pasting sensitive production payloads into third-party sites.

Today I'm sharing DevAnvil v2.2.0 — an open-source (MIT), 100% offline Developer Workbench, CLI, and 16-tool AI Agent MCP Server built in TypeScript/Node 20+ with strictly ZERO runtime npm dependencies (~477 KB).

What's packed inside:
• 18 Local Studios: CORS-free API Client + Multipart Builder, Traffic Recorder (redacts secrets → OpenAPI/Mocks), OpenAPI Contract Drift Detector, Live Mock & SSE Webhook Server, HTTP Load Benchmarker with P95/P99 CI gates, PostgreSQL/SQLite EXPLAIN Visualizer, Log Error Fingerprinting, Protobuf Binary Wire Decoder, Offline OAuth2/OIDC PKCE, TLS/X.509 Inspector, SARIF 2.1.0 Secret Guard, and XXE-safe XML/YAML/TOML/JSON/CSV converters.
• 16-Tool Offline MCP Server (stdio & Streamable HTTP POST /mcp): Gives Claude Code, Cursor, and Windsurf deterministic local tooling without leaking credentials to the cloud.
• Defense-in-Depth Engineering: Zero-Trust plugins isolated in worker_threads + no-codegen VM, SSRF + DNS pinning across all network tools, strict CSP (zero innerHTML), 111/111 automated & adversarial tests, and Playwright Chromium E2E across all 18 studios on Linux, macOS, and Windows.

Try the zero-install browser demo (100% client-side, 0 network calls):
👉 https://abd77o.github.io/devanvil/

Explore the repo, run `npx devanvil`, or install via Homebrew (`brew install abd77o/tap/devanvil`):
👉 https://github.com/abd77o/devanvil

I'd love to hear which local tools you still keep open every day!

#OpenSource #SoftwareEngineering #DevTools #MCP #AppSec #NodeJS #DeveloperExperience #Backend
```

### LinkedIn (بالعربية) *(أرفق `docs/social-preview.png` أو `docs/demo.gif`)*
```text
كم موقعًا وأداة وتطبيقًا سحابيًا يفتح المطور يوميًا فقط لكي يختبر API، يفحص JWT، يحلّل خطة SQL EXPLAIN، يفك تشفير Protobuf، أو يفحص مستودعه بحثًا عن أسرار مسرّبة؟

الأخطر أن كثيرًا من هذه الأدوات إما مليئة بالإعلانات، أو تطلب تسجيل دخول ومزامنة سحابية، أو تدفعنا لنسخ بيانات إنتاج حساسة إلى مواقع طرف ثالث.

لهذا طوّرت وأطلقت اليوم **DevAnvil v2.2.0** — منصة مطورين مفتوحة المصدر (MIT) تعمل **100% أوفلاين** و بـ **صفر مكتبات خارجية وقت التشغيل (`0 runtime dependencies`)** في حزمة خفيفة بحجم ~477 KB فقط!

أهم ما تجمعه DevAnvil في مكان واحد:
• **18 ستوديو محلي متكامل:** عميل API بدون CORS مع Multipart Builder، مسجّل ترافيك يحجب الأسرار ويولّد OpenAPI وموكس بضغطة زر، كاشف انحراف عقود OpenAPI (Contract Drift)، خادم Mock و Webhooks فوري، أداة اختبار ضغط HTTP ببوابات P95/P99 للـ CI، محلّل خطط PostgreSQL & SQLite EXPLAIN، محلّل Logs مع Error Fingerprinting، مفكّك Protobuf Wire الخام، OAuth2/OIDC PKCE أوفلاين، فاحص شهادات TLS/X.509، فاحص أسرار Git بمعيار SARIF 2.1.0، ومحول بيانات شامل (JSON/YAML/TOML/CSV/XML محمي ضد XXE).
• **خادم MCP أوفلاين بـ 16 أداة لوكلاء الذكاء الاصطناعي (`stdio` و `POST /mcp`):** يمنح Claude Code و Cursor و Windsurf أدوات دقيقة تعمل بالكامل على جهازك (`claude mcp add devanvil -- npx -y devanvil mcp`).
• **أمان وهندسة مُختبرة بعمق:** إضافات معزولة داخل `worker_threads + VM`، حماية SSRF + DNS Pinning لكل أدوات الشبكة، `111/111` اختبار آلي وهجومي، واختبارات متصفح حقيقية بـ Playwright Chromium لجميع الـ 18 ستوديو على Linux و macOS و Windows.

جرّب النسخة الحية مباشرة في متصفحك بدون تثبيت (0 اتصال شبكة):
👉 https://abd77o.github.io/devanvil/

المستودع المفتوح والتثبيت الفوري (`npx devanvil` أو `brew install abd77o/tap/devanvil` أو Docker أو Binary مستقل):
👉 https://github.com/abd77o/devanvil

يسعدني جدًا سماع رأيكم وتجربتكم — ما الأداة التي تتمنون إضافتها في الإصدار القادم؟

#OpenSource #SoftwareEngineering #Backend #DevTools #CyberSecurity #MCP #NodeJS #البرمجة
```

---

## 5. Product Hunt Launch Copy

- **Name:** `DevAnvil`
- **Tagline (59 chars — max 60):**
  ```text
  18 offline dev studios & 16-tool MCP server in ~477 KB (0 deps)
  ```
- **Topics:** `Developer Tools`, `Open Source`, `Artificial Intelligence`, `API`, `Security`
- **Description (<= 260 chars):**
  ```text
  DevAnvil is a 100% offline, zero-dependency developer platform packing 18 local studios, a pipeable CLI, and a 16-tool MCP server (stdio & HTTP) into ~477 KB. Debug APIs, mocks, JWTs, Protobuf, SQL EXPLAIN, logs, load tests & leaked secrets without cloud logins.
  ```
- **Gallery Upload Order:**
  1. `docs/social-preview.png` (Thumbnail / Cover)
  2. `docs/demo.gif` (Interactive walkthrough)
  3. `docs/studio-openapi.png`
  4. `docs/studio-secrets.png`
  5. `docs/studio-llm.png`
  6. `docs/architecture.png`
- **First Maker Comment:** Reuse the Hacker News Maker Comment above with a warmer opening (`Hey Product Hunt! 👋`) and include the live zero-install Playground link (`https://abd77o.github.io/devanvil/`).

---

## 6. Dev.to / Hashnode / Medium Launch Article (Copy-Paste Ready)

```markdown
---
title: "I Built an 18-Studio Offline Developer Platform & 16-Tool MCP Server in ~477 KB with Zero Runtime Dependencies"
published: true
tags: opensource, node, mcp, webdev
cover_image: https://abd77o.github.io/devanvil/social-preview.png
---

Every developer knows the tab explosion: one cloud app for API requests (requiring a login), another website for JWT decoding, another for regex testing, another for YAML/TOML/XML conversion, another for Postgres `EXPLAIN ANALYZE`, a CLI for load testing, and a separate scanner for `.env` leaks.

Worse: half of those sites are ad-heavy, and all of them invite us to paste sensitive tokens, credentials, and production logs into someone else's browser tab.

So I built **DevAnvil** — an MIT-licensed, **100% offline**, **zero-runtime-dependency** developer platform that fits **18 browser studios, a pipeable CLI, an ESM library, and a 16-tool AI Agent MCP server** into **~477 KB**.

👉 **Try it live right now (100% client-side, 0 network calls):** https://abd77o.github.io/devanvil/
👉 **GitHub Repo:** https://github.com/abd77o/devanvil

---

## Why `"dependencies": {}`?

Most developer tools ship hundreds of megabytes of Electron and transitive npm packages just to parse JSON or send HTTP requests. Modern Node.js (20+) already ships everything a serious developer workbench needs natively:
- `node:crypto` & `node:tls` (OpenSSL-backed AES-256-GCM, RSA/ECDSA JWT signing, X.509 certificate inspection)
- `node:http` / `node:https` / `node:net` (CORS-free proxy, `/mock/*` server, SSE webhooks, RFC 6455 WebSocket probe, concurrent HTTP load benchmarker)
- `node:worker_threads` + `node:vm` (Zero-Trust local plugin isolation & ReDoS-safe regex execution)
- `node:test` (native test runner + coverage across Linux, macOS, and Windows)

Result: `npx devanvil` starts in ~1 second with zero supply-chain bloat.

---

## What's Inside the 18 Studios

1. **API Studio & Multipart Builder**: CORS-free local proxy, `{{env.VAR}}` interpolation, Postman/HAR/`.http` import, and chained Collection Runner with JUnit XML.
2. **Traffic Recorder & OpenAPI Contract Drift**: Record live traffic (auto-redacting secrets) → export OpenAPI 3.0 / live `/mock/*` routes / Collections, and catch breaking contract drift.
3. **Live Mock Server & SSE Webhooks**: `/mock/*` routes synthesized directly from OpenAPI + real-time `/hook/<channel>` inspection.
4. **HTTP Load Benchmarker (`devanvil load`)**: Concurrent RPS, P50/P90/P95/P99 histograms, Baseline Regression Diff, and CI failure gates (`--max-p95`, `--min-rps`).
5. **SQL `EXPLAIN ANALYZE` Visualizer (`devanvil explain`)**: Exclusive-time heat tree for PostgreSQL JSON & SQLite plans with automated Seq Scan / Disk Sort / Cardinality Drift warnings.
6. **Structured Log Analyzer (`devanvil logs`)**: NDJSON & app-log Error Fingerprinting, P95 latency, and leaked-secret detection.
7. **Protobuf Binary Wire Decoder (`devanvil proto`)**: Decode raw Hex/Base64 wire payloads with optional `.proto` field mapping.
8. **OAuth 2.0 / OIDC PKCE (`devanvil pkce`)**: RFC 7636 S256 verifier/challenge generator + callback state/nonce validator.
9. **Secret & `.env` Guard (`devanvil scan --staged`)**: 24+ rules, Shannon entropy, `.gitignore` support, and GitHub Code Scanning **SARIF 2.1.0** export.
10. **TLS/X.509 Inspector, GraphQL Studio, WebSocket Probe, JWT HS/RS/ES256 Studio, Crypto & UUIDv7, JSON/YAML/TOML/CSV/XXE-safe XML Converter, Semantic Diff, ReDoS-safe Regex Lab, Cron/CIDR/Chmod, LLM Token Estimator & Zero-Trust Worker+VM Plugins.**

---

## 16 Offline MCP Tools for Claude Code, Cursor & Windsurf

Coding agents shouldn't hallucinate JWT signatures, Protobuf wire decoding, or Postgres query bottlenecks — and you shouldn't send private secrets to remote MCP endpoints.

Add all 16 offline tools in one line:

```bash
claude mcp add devanvil -- npx -y devanvil mcp
```

Or connect any Streamable HTTP MCP client directly to `POST http://127.0.0.1:4321/mcp` while running `devanvil serve`.

---

## Security & Cross-OS Verification

- **Plugin Sandbox**: `node:worker_threads` + no-codegen `node:vm`, primitive-only JSON boundary (blocking `constructor.constructor` escapes), 48 MB heap cap, 500 ms hard termination.
- **SSRF Guard + DNS Pinning**: Blocks private/loopback/CGNAT/metadata/NAT64/Teredo/IPv4-mapped IPv6 across all network features.
- **XXE & Prototype Pollution Protection**: XML rejects `<!DOCTYPE>`/`<!ENTITY>` with depth cap 32; all parsers strip `__proto__`, `constructor`, and `prototype`.
- **CI Verified**: `111/111` tests across Linux (Node 20/22), macOS, and Windows + headless Playwright Chromium E2E clicking through all 18 studios with zero console errors.

Give it a try (`npx devanvil` or `brew install abd77o/tap/devanvil`) and let me know in the comments what you'd like to see in v2.2!
```

---

## 7. Developer Newsletters & Curated Submissions (High-ROI, Low-Effort)

Send this 5-line pitch to editorial teams (they actively look for crisp zero-dep open-source tools):
- **Node Weekly** (`nodeweekly.com` — Submit a link)
- **JavaScript Weekly** (`javascriptweekly.com` — Submit a link)
- **TLDR Dev** (`tldr.tech` — tips / submissions)
- **Console.dev** (`console.dev/submit`)
- **Bytes.dev** (`bytes.dev`)
- **MCP Directories:** See `docs/MCP_DIRECTORIES.md` for copy-paste entries for **Awesome MCP Servers**, **Smithery**, **Glama**, and **PulseMCP**.

### Short Newsletter Pitch
```text
Subject: Open-source submission: DevAnvil – 18 offline dev studios + 16-tool MCP server (0 deps, ~477 KB)

Hi team,

Sharing DevAnvil (MIT) for your upcoming issue: a 100% offline, zero-runtime-dependency Node.js 20+ developer workbench (~477 KB) bundling 18 browser studios (API proxy, OpenAPI-to-Mock & Contract Drift, Load Benchmarker, SQL EXPLAIN visualizer, Protobuf wire decoder, SARIF secret scanner, XML/YAML/TOML converter) plus a 16-tool offline MCP server (stdio & Streamable HTTP).

- GitHub: https://github.com/abd77o/devanvil
- Live zero-install browser playground: https://abd77o.github.io/devanvil/
- Quick start: `npx devanvil`

Thanks for curating great developer tools!
```

---

## 8. 48-Hour Launch Execution Playbook

1. **Before posting (2 minutes):**
   - Upload `docs/social-preview.png` in GitHub → **Settings → General → Social Preview** so every link share on X, LinkedIn, Reddit, and Slack renders the crisp v2.2.0 card.
   - Check that GitHub Pages (`https://abd77o.github.io/devanvil/`) shows the updated v2.2.0 playground and OpenGraph card.
2. **Day 1 — Morning (13:30–15:30 UTC / 15:30–17:30 Cairo):**
   - Submit **Show HN** + post Maker Comment immediately.
   - Post **English + Arabic X/Twitter threads** with `docs/social-preview.png` and `docs/demo.gif`.
   - Post **LinkedIn** (Arabic or English).
   - Stay active for 2–3 hours replying to every comment on HN (early technical replies directly boost front-page ranking).
3. **Day 1 — Evening:**
   - Post to **`r/node`** and **`r/mcp`** (distinct tailored bodies).
   - Submit to **Awesome MCP Servers** PR, **Smithery**, **Glama**, and **PulseMCP** (`docs/MCP_DIRECTORIES.md`).
4. **Day 2:**
   - Post to **`r/selfhosted`** (Docker/privacy angle) and publish the **Dev.to / Hashnode** article.
   - Submit to **Node Weekly**, **JavaScript Weekly**, **Console.dev**, and **TLDR Dev**.
   - On Saturday: post to **`r/webdev`** (Showoff Saturday).
5. **Avoid common pitfalls:**
   - Never ask friends/groups to directly upvote your HN/Reddit link (voting rings trigger automatic ranking penalties). Share the link organically instead.
   - Always answer criticism with curiosity and code references — HN and Reddit reward transparent engineering trade-offs more than salesmanship.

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
> - 50 automated & adversarial security tests (18 studios · 16 MCP tools)
>
> Try live in your browser: https://abd77o.github.io/devanvil/

---

## 5. Arabic Launch Posts (LinkedIn & X / Twitter)

### LinkedIn (بالعربية)

> أطلقت اليوم **DevAnvil v2.1.0** — منصة مطورين مفتوحة المصدر (MIT) تعمل **100% أوفلاين** و بـ **صفر مكتبات خارجية وقت التشغيل (`0 runtime dependencies`)**!
>
> الفكرة ببساطة: لماذا نلصق JWTs الإنتاج، وملفات `.env`، وخطط `SQL EXPLAIN`، وسجلات الخادم في 15 موقعًا عشوائيًا أو تطبيقات سحابية تطلب تسجيل دخول؟
>
> **ماذا تقدّم DevAnvil v2.1 في 198 kB فقط؟**
> - **18 ستوديو محلي كامل:** HTTP Client + Traffic Recorder (يحوّل الترافيك إلى OpenAPI وموكس بضغطة زر)، فحص انحراف العقود (OpenAPI Contract Drift)، فك تشفير Protobuf الخام (`.proto` + Binary Wire)، OAuth 2.0/OIDC PKCE، اختبار ضغط HTTP مع بوابات CI (`--max-p95` / `--min-rps`)، محلّل خطط PostgreSQL/SQLite EXPLAIN، محلّل Logs مع Error Fingerprinting، فاحص أسرار Git (`SARIF 2.1.0`)، فاحص شهادات TLS/X.509، WebSocket/SSE/GraphQL، وإضافات معزولة عبر `worker_threads + VM`.
> - **16 أداة MCP أوفلاين لوكلاء الذكاء الاصطناعي** (`Claude Code`, `Cursor`, `Windsurf`) عبر `devanvil mcp`.
> - **تثبيت فوري بسطر واحد:** `brew install abd77o/tap/devanvil` أو تحميل ملف تنفيذي مستقل `devanvil-linux-x64` بدون Node.js!
> - **أمان صارم مُختبر:** 50 اختبارًا آليًا وهجوميًا (SSRF/DNS Pinning، عزل Plugins ضد الهروب، Strict CSP بدون `innerHTML`).
>
> جرّب الـ Playground التفاعلي في المتصفح الآن: https://abd77o.github.io/devanvil/
> المستودع على GitHub: https://github.com/abd77o/devanvil
>
> #OpenSource #DevTools #Backend #Security #MCP #NodeJS #DeveloperExperience

### X / Twitter Thread (بالعربية — 3 تغريدات)

**تغريدة 1:**
> أطلقت **DevAnvil v2.1** — منصة مطورين كاملة تعمل **100% أوفلاين** وبـ **0 مكتبات خارجية**!
>
> 18 ستوديو محلي + 16 أداة MCP لوكلاء الذكاء الاصطناعي + CLI كامل في حزمة 198 kB (MIT).
>
> جرّبها فورًا في المتصفح: https://abd77o.github.io/devanvil/
> الكود المفتوح: https://github.com/abd77o/devanvil

**تغريدة 2:**
> أبرز ما في v2.1:
> - كشف OpenAPI Contract Drift + تسجيل الترافيك وتوليد OpenAPI/Mocks بضغطة زر
> - فك تشفير Protobuf Wire الخام (Hex/Base64 + `.proto`)
> - OAuth2/OIDC PKCE (RFC 7636) أوفلاين
> - اختبار ضغط HTTP (`devanvil load`) + محلّل SQL EXPLAIN + محلّل Logs
> - إضافات معزولة داخل `worker_threads + VM`

**تغريدة 3:**
> ثبّتها فورًا على macOS/Linux عبر Homebrew:
> `brew install abd77o/tap/devanvil`
>
> أو شغّل 16 أداة أوفلاين لـ Claude Code / Cursor بأمر واحد:
> `devanvil mcp`
>
> صفر تتبع · صفر سحابة · 50/50 اختبار ناجح.


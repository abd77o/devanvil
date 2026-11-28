<div align="center">

**English** · [العربية](README.ar.md)

<img src="docs/hero-banner.png" alt="DevAnvil — Zero-Dependency Local Developer Studio & CLI" width="100%" />

<br />

[![Live Playground](https://img.shields.io/badge/Live_Playground-Try_in_Browser-f59e0b?style=for-the-badge)](https://abd77o.github.io/devanvil/)
[![GitHub Release](https://img.shields.io/github/v/release/abd77o/devanvil?style=for-the-badge&color=10b981)](https://github.com/abd77o/devanvil/releases)
[![Zero Runtime Deps](https://img.shields.io/badge/Runtime_Deps-0-10b981?style=for-the-badge)](package.json)

[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?style=flat-square)](https://nodejs.org)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square)](tsconfig.json)
[![Tests Passing](https://img.shields.io/badge/tests-29%2F29%20passing-10b981?style=flat-square)](tests/)
[![License: MIT](https://img.shields.io/badge/license-MIT-f59e0b?style=flat-square)](LICENSE)
[![Offline First](https://img.shields.io/badge/privacy-100%25%20offline%20%7C%200%20telemetry-0f172a?style=flat-square)](SECURITY.md)

**Stop pasting production JWTs, `.env` secrets, OpenAPI specs, and logs into ad-filled websites.**  
**DevAnvil** is a self-hosted, **zero-runtime-dependency**, **100% offline** developer studio + pipeable CLI + TypeScript SDK combining **13 high-craft tools** in one blazing-fast local runtime.

[Try Live Demo](https://abd77o.github.io/devanvil/) · [Quickstart](#30-second-quickstart) · [Studio Gallery](#studio-gallery) · [13 Studios](#13-built-in-studios) · [Benchmarks](#performance-benchmarks) · [CLI & Examples](#cli-and-examples) · [Security](#security-by-design) · [Roadmap](docs/ROADMAP.md)

<br />

<img src="docs/demo.gif" alt="DevAnvil Interactive CLI & Studio Walkthrough" width="92%" />

</div>

---

## Why DevAnvil?

Developers routinely juggle 15+ browser tabs and heavy Electron apps for JWT inspection, JSON/YAML conversion, Regex debugging, API testing, OpenAPI mocking, Webhook catching, Secret redaction, and LLM token budgeting—often leaking sensitive company data to third-party websites.

Static browser toolkits cannot bypass CORS, cannot run a real HTTP Mock server, cannot stream live Webhooks over SSE, and cannot act as CI gates. **DevAnvil solves all of it with `0` runtime npm dependencies.**

| Capability | **DevAnvil v1.1** | Static Dev-Tool Sites | CyberChef | Cloud API Clients |
| :--- | :---: | :---: | :---: | :---: |
| **Zero runtime npm dependencies** | **Yes (`0`)** | No | No | No |
| **100% Offline & Zero Telemetry** | **Yes** | Varies | Yes | No (cloud/login) |
| **Zero-Install Browser Playground** | **[Live Demo](https://abd77o.github.io/devanvil/)** | Yes | Yes | No |
| **OpenAPI 3.x / Swagger -> Instant Mock Server** | **Yes (1-Click + CLI)** | No | No | Paid / Heavy |
| **CORS-Free API Client + Auth + History + Codegen** | **Yes** | No | No | Yes |
| **Real-Time SSE Webhook Catcher + Replay** | **Yes** | No | No | Separate SaaS |
| **Offline Secret Scanner + 1-Click Redactor + `.env` Diff** | **Yes (Web + CI Gate)** | No | No | No |
| **Offline LLM Token, Cost & Context Compactor** | **Yes** | No | No | No |
| **Composable Pipelines ("Recipes")** | **Yes (31 ops)** | No | Yes | No |
| **ReDoS Static Analyzer + Isolated VM Timeout** | **Yes** | No | No | No |
| **SSRF + DNS-Pinning + Strict CSP + Slowloris Defense** | **Yes** | N/A | N/A | Varies |

---

## 30-Second Quickstart

### Option 1: Try Instantly in Your Browser (Zero Install)
👉 **[Open DevAnvil Live Playground](https://abd77o.github.io/devanvil/)** — 100% client-side, zero network calls, zero login.

### Option 2: 1-Line Install (Linux / macOS — Node.js 20+)

```bash
curl -fsSL https://raw.githubusercontent.com/abd77o/devanvil/main/install.sh | bash
devanvil serve
```

<details>
<summary>Windows PowerShell 1-Line Install</summary>

```powershell
irm https://raw.githubusercontent.com/abd77o/devanvil/main/install.ps1 | iex
devanvil serve
```
</details>

### Option 3: Hardened Docker Compose (`read_only` + `cap_drop: ALL`)

```bash
git clone https://github.com/abd77o/devanvil.git && cd devanvil
docker compose up -d
```

Open **`http://127.0.0.1:4321`** — press **`⌘K`** (macOS) or **`Ctrl+K`** (Windows/Linux) to jump across all 13 studios.

---

## Studio Gallery

### 1. OpenAPI 3.x / Swagger -> Instant Live Mock Server
Paste any YAML/JSON OpenAPI spec, resolve `$ref` schemas safely, and mount every endpoint live to `/mock/*` in one click.

<div align="center">
  <img src="docs/studio-openapi.png" alt="DevAnvil OpenAPI to Live Mock Server Studio" width="100%" />
</div>

### 2. Offline Secret & `.env` Guard (18 Providers + 1-Click Redactor)
Detect leaked credentials & high-entropy keys completely offline, redact logs before sharing, and catch missing `.env` variables vs `.env.example`.

<div align="center">
  <img src="docs/studio-secrets.png" alt="DevAnvil Offline Secret Scanner and .env Guard Studio" width="100%" />
</div>

### 3. Offline LLM Token, Cost & Context Budget Studio
Estimate BPE tokens across English, Arabic, CJK & code for Claude, GPT, Gemini & Llama — and strip redundant tokens offline.

<div align="center">
  <img src="docs/studio-llm.png" alt="DevAnvil Offline LLM Token and Context Budget Studio" width="100%" />
</div>

---

## 13 Built-In Studios

### Network & API
1. **API Studio** — CORS-free HTTP/HTTPS client with DNS/TTFB/Total timings, auto gzip/deflate/brotli decompression, Auth Helper (Bearer / API Key / Basic), persistent local request history, cURL importer, and 4-language codegen (**cURL**, **JS `fetch`**, **Python `requests`**, **Go `net/http`**).
2. **Mock & Live SSE Webhooks** — Dynamic Mock API server (`/mock/*`) with `:param` routes, custom headers/status/latency, template variables (`{{param.id}}`, `{{query.q}}`, `{{timestamp}}`, `{{uuid}}`), JSON Export/Import, plus a real-time **SSE Webhook Inspector** (`/hook/:channel`) with 1-click **Replay -> API Studio**.
3. **OpenAPI -> Instant Mock Server** — Paste OpenAPI 3.x or Swagger 2.0 YAML/JSON specs, resolve `$ref` schemas safely (circular-ref guarded), preview synthesized responses + cURL, and **mount every route live at `/mock/*` in one click**.

### Security & Identity
4. **JWT Studio** — Decode, run automated **JWT Security Audits** (`alg: none`, expired, missing `exp`, sensitive claims), sign & verify **HS256 / HS384 / HS512 / RS256 / ES256**, and generate **RSA-2048** & **EC P-256** keypairs locally.
5. **Secret & `.env` Guard** — 100% offline secret scanner detecting **18 provider patterns** (GitHub PAT/OAuth, AWS, OpenAI, Anthropic, Google, Stripe, Slack, Discord, SendGrid, npm, PyPI, PEM private keys, DB connection passwords, JWTs) + Shannon entropy anomalies, **1-click Safe Redaction**, and a **`.env` vs `.env.example` drift validator**.
6. **Crypto, Encoding & IDs** — Authenticated **AES-256-GCM** encryption (scrypt KDF + random salt/IV), SHA-256/384/512/BLAKE2b/HMAC digests, unbiased CSPRNG Password Studio with entropy meter, batch **RFC 9562 UUIDv7 / UUIDv4 / ULID / NanoID / API Keys**, and 10 codecs (Base64/Base64URL/Hex/URL/HTML/Unicode/Gzip/Deflate/Binary/ROT13).

### Data & Code
7. **Data Studio** — Bidirectional **JSON ↔ YAML ↔ TOML ↔ CSV ↔ URL Query** converter, **JSON -> TypeScript Interfaces**, **JSON -> JSON Schema (Draft 2020-12)**, **JSONPath** evaluator, and literal-preserving **SQL Formatter**.
8. **Diff Studio** — Prefix/suffix-trimmed LCS line diff + order-independent **Semantic JSON Structural Diff**.
9. **Regex & ReDoS Lab** — Live highlighted matches, named capture groups, replace preview, token explanation, presets, static **ReDoS detector**, and pre-compiled isolated `node:vm` 250ms timeout sandbox.
10. **Pipeline Lab ("Recipes")** — Chain up to 25 transformations (31 operations including `redact_secrets`, `jsonpath`, `gzip_base64`, `jwt_decode`, `json_to_yaml`) with starter recipes and step-by-step trace.
11. **LLM Token & Context Budget Studio** — Offline BPE-calibrated tokenizer supporting English, Arabic, CJK & code, multi-model cost & context gauges (Claude 4, GPT-4o/4.1, Gemini 2.5, Llama 3.3), and a **Smart Context Compactor**.

### Scheduling & Ops
12. **Cron & Time Studio** — Jump-optimized 5/6-field Cron parser (`@monthly`, `MON-FRI`, `*/15`), plain-English description, next-10 UTC runs, and auto-detecting Epoch (s/ms/ns) ↔ ISO-8601 ↔ RFC-2822 converter.
13. **Network, Chmod & Color** — IPv4 CIDR subnet & binary calculator, interactive Linux `chmod` matrix, HEX/RGB/HSL + **WCAG 2.1 AA/AAA** contrast checker, and searchable HTTP Status Code reference.

---

## Performance Benchmarks

Measured locally on **Node.js v20.20.2** with zero runtime dependencies. Reproduce anytime via `npm run bench`:

| Operation | Throughput (Ops/sec) | Avg Latency |
| :--- | ---: | ---: |
| RFC 9562 UUIDv7 generation | **279,031 /s** | **3.6 µs** |
| Secret Scanner + Redaction (18 rules + entropy) | **60,189 /s** | **16.6 µs** |
| JWT HS256 cryptographic verify (timing-safe) | **44,396 /s** | **22.5 µs** |
| JSON -> YAML conversion | **21,704 /s** | **46.1 µs** |
| Semantic JSON Structural Diff | **18,030 /s** | **55.5 µs** |
| OpenAPI 3.0 YAML -> Mock synthesis | **17,482 /s** | **57.2 µs** |
| Cron next-5 (sparse leap-day `0 0 29 2 *`) | **13,826 /s** | **72.3 µs** |
| 3-step Data Pipeline (`trim -> sort -> yaml`) | **11,858 /s** | **84.3 µs** |
| 1,500-line LCS Diff (prefix/suffix optimized) | **3,964 /s** | **252.2 µs** |
| VM-guarded Regex match + ReDoS analysis | **1,521 /s** | **657.6 µs** |
| Live HTTP Mock Endpoint (`/mock/health`) | **1,118 /s** | **894.6 µs** |

Static UI assets are served from an in-memory cache with **SHA-256 `ETag` (`304 Not Modified`)** and **pre-compressed Gzip**.

---

## CLI and Examples

Explore the ready-to-run files in [`examples/`](examples/):

```bash
# 1. Spin up a live Mock API server straight from an OpenAPI YAML spec
devanvil openapi examples/petstore-openapi.yaml --serve --port 4321

# 2. Detect missing keys, duplicates & syntax issues in .env vs .env.example
devanvil env examples/sample.env --example examples/sample.env.example

# 3. Redact leaked secrets before pasting logs into Slack or an LLM
cat deploy.log | devanvil scan --redact

# 4. Drop-in Git pre-commit Secret Leak Gate (0 deps!)
cp examples/pre-commit-secret-gate.sh .git/hooks/pre-commit

# 5. Estimate LLM tokens & compact context files offline
devanvil tokens README.md --compact --strip-comments

# 6. Programmatic ESM SDK quickstart
node examples/sdk-quickstart.mjs

# 7. Pipeable CLI transformations & crypto
echo '{"service":"anvil","deps":0}' | devanvil convert --from json --to yaml
devanvil id uuidv7 --count 5
echo "  hello world  " | devanvil pipe trim,uppercase,base64_encode
```

---

## Architecture

<div align="center">
  <img src="docs/architecture.png" alt="DevAnvil Clean 4-Layer Architecture" width="100%" />
</div>

See [docs/architecture.md](docs/architecture.md) for full details.

---

## Security by Design

Verified continuously by our dedicated adversarial security test suite (`tests/security.test.ts` — **29/29 tests passing**). Full threat model in [SECURITY.md](SECURITY.md).

- **Zero Runtime Dependencies (`"dependencies": {}`)**: `npm audit` reports **0 vulnerabilities** and zero transitive supply-chain surface.
- **SSRF & DNS-Rebinding Guard**: Blocks loopback, RFC1918, `169.254.169.254` (Cloud IMDS), CGNAT, NAT64, IPv4-mapped IPv6, and non-HTTP schemes by default; pins validated IPs on sockets; strips `Authorization`/`Cookie` on cross-origin redirects.
- **Strict CSP & Zero `innerHTML`**: Served with `default-src 'self'; script-src 'self'; object-src 'none'` — zero inline scripts, zero external CDNs, zero unsafe DOM sinks.
- **Prototype Pollution & Circular `$ref` Defense**: Null-prototype parsers across JSON, YAML, TOML, CSV, QueryString, JSONPath, OpenAPI & `.env`.
- **ReDoS, Zip-Bomb & Slowloris Guards**: Every built-in secret regex is verified ReDoS-safe; user regex runs inside an isolated `node:vm` 250ms sandbox; decompression capped at 10 MB; strict HTTP timeouts (`headersTimeout`, `requestTimeout`, `maxHeadersCount`).

---

## Roadmap & Contributing

Check out our [Public Roadmap](docs/ROADMAP.md) and open [`good first issue`](https://github.com/abd77o/devanvil/labels/good%20first%20issue) tickets! Contributions of new studios, benchmarks, docs, and security audits are warmly welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

<div align="center">
  <img src="docs/logo.png" alt="DevAnvil Official Emblem" width="84" />
  <br />
  <sub>If <strong>DevAnvil</strong> replaces 15 browser tabs and keeps your secrets off random websites, give it a <strong>★ Star</strong>!</sub>
</div>

---

## License

Released under the [MIT License](LICENSE) © 2026 [abd77o](https://github.com/abd77o).

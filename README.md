<div align="center">

<img src="docs/banner.svg" alt="DevAnvil v1.1 — Local-First Zero-Dependency Developer Studio & CLI" width="100%" />

<br />

[![Zero Runtime Dependencies](https://img.shields.io/badge/runtime%20deps-0-10b981?style=flat-square)](package.json)
[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.json)
[![Tests Passing](https://img.shields.io/badge/tests-29%2F29%20passing-10b981?style=flat-square)](tests/)
[![License: MIT](https://img.shields.io/badge/license-MIT-f59e0b?style=flat-square)](LICENSE)
[![Offline First](https://img.shields.io/badge/privacy-100%25%20offline%20%7C%200%20telemetry-0f172a?style=flat-square)](SECURITY.md)

**Stop pasting production JWTs, `.env` secrets, OpenAPI specs, and payloads into ad-filled websites.**  
**DevAnvil** is a self-hosted, **zero-runtime-dependency**, **100% offline** developer studio + pipeable CLI + TypeScript SDK combining **13 high-craft tools** in one blazing-fast local runtime.

[Quickstart](#-30-second-quickstart) · [13 Built-In Studios](#-13-built-in-studios) · [Benchmarks](#-performance-benchmarks) · [CLI](#-first-class-cli) · [Security](#-security-by-design) · [Roadmap](docs/ROADMAP.md)

<br />

<img src="docs/preview-studio.svg" alt="DevAnvil Web Studio Interface Preview" width="100%" />

</div>

---

## Why DevAnvil?

Developers routinely juggle 15+ browser tabs and heavy Electron apps for JWT inspection, JSON/YAML conversion, Regex debugging, API requests, OpenAPI mocking, Webhook catching, Secret redaction, and LLM token budgeting—often leaking sensitive company data to third-party web tools.

Static browser toolkits cannot bypass CORS, cannot run a real Mock API server, cannot stream live Webhooks over SSE, and cannot run in CI pipelines. **DevAnvil solves all of it with `0` runtime npm dependencies.**

| Capability | **DevAnvil v1.1** | Static Dev-Tool Sites | CyberChef | Cloud API Clients |
| :--- | :---: | :---: | :---: | :---: |
| **Zero runtime npm dependencies** | **Yes (`0`)** | No | No | No |
| **100% Offline & Zero Telemetry** | **Yes** | Varies | Yes | No (cloud/login) |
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

### Option 1: Node.js 20+ (Zero Runtime Dependencies)

```bash
git clone https://github.com/abd77o/devanvil.git
cd devanvil
npm install
npm run build
npm start
```

Open **`http://127.0.0.1:4321`** — hit **`⌘K`** (macOS) or **`Ctrl+K`** (Windows/Linux) to jump instantly between all 13 studios.

### Option 2: Hardened Docker Compose (`read_only` + `cap_drop: ALL`)

```bash
docker compose up -d
```

### Option 3: Instant OpenAPI Mock Server from CLI (1 Command!)

```bash
# Parse ANY OpenAPI 3.x / Swagger YAML or JSON spec and mount every endpoint live at /mock/*
node dist/cli.js openapi petstore.yaml --serve --port 4321
```

---

## 13 Built-In Studios

### Network & API
1. **API Studio** — CORS-free HTTP/HTTPS client with DNS/TTFB/Total timing breakdown, auto gzip/deflate/brotli decompression, Auth Helper (Bearer / API Key / Basic), persistent local request history, cURL importer, and 4-language codegen (**cURL**, **JS `fetch`**, **Python `requests`**, **Go `net/http`**).
2. **Mock & Live SSE Webhooks** — Dynamic Mock API server (`/mock/*`) with Express-style `:param` routes, custom headers/status/latency, template variables (`{{param.id}}`, `{{query.q}}`, `{{timestamp}}`, `{{uuid}}`), JSON import/export, plus a real-time **SSE Webhook Inspector** (`/hook/:channel`) with 1-click **Replay -> API Studio**.
3. **OpenAPI -> Instant Mock Server** *(New in v1.1)* — Paste any OpenAPI 3.x or Swagger 2.0 YAML/JSON spec, resolve `$ref` schemas (with circular-ref protection), preview synthesized responses + cURL snippets, and **mount every route live at `/mock/*` in one click**.

### Security & Identity
4. **JWT Studio** — Decode, inspect timestamps, run automated **JWT Security Audits** (`alg: none`, expired, missing `exp`, sensitive plaintext claims), sign & verify **HS256 / HS384 / HS512 / RS256 / ES256**, and generate **RSA-2048** & **EC P-256** keypairs locally.
5. **Secret & `.env` Guard** *(New in v1.1)* — 100% offline secret scanner detecting **18 provider patterns** (GitHub PAT/OAuth, AWS, OpenAI, Anthropic, Google, Stripe, Slack, Discord, SendGrid, npm, PyPI, PEM private keys, DB connection passwords, JWTs) + Shannon entropy anomalies, **1-click Safe Redaction**, and a **`.env` vs `.env.example` drift validator**.
6. **Crypto, Encoding & IDs** — Authenticated **AES-256-GCM** encryption (scrypt KDF + random salt/IV), SHA-256/384/512/BLAKE2b/HMAC digests, unbiased CSPRNG Password Studio with entropy & crack-time meter, batch **RFC 9562 UUIDv7 / UUIDv4 / ULID / NanoID / API Keys**, and 10 codecs (Base64/Base64URL/Hex/URL/HTML/Unicode/Gzip/Deflate/Binary/ROT13).

### Data & Code
7. **Data Studio** — Bidirectional **JSON ↔ YAML ↔ TOML ↔ CSV ↔ URL Query** converter, **JSON -> TypeScript Interfaces**, **JSON -> JSON Schema (Draft 2020-12)**, **JSONPath** evaluator, and literal-preserving **SQL Formatter**.
8. **Diff Studio** — High-speed prefix/suffix-trimmed LCS line-by-line diff + order-independent **Semantic JSON Structural Diff**.
9. **Regex & ReDoS Lab** — Highlighted live matches, named/numbered capture groups, replace preview, token-by-token explanation, curated presets, static **ReDoS detector**, and pre-compiled isolated `node:vm` 250ms timeout sandbox.
10. **Pipeline Lab ("Recipes")** — Chain up to 25 transformations (31 operations including `redact_secrets`, `jsonpath`, `gzip_base64`, `jwt_decode`, `json_to_yaml`) with starter recipes and step-by-step execution trace.
11. **LLM Token & Context Budget Studio** *(New in v1.1)* — Offline BPE-calibrated tokenizer supporting English, Arabic, CJK & code, multi-model cost & context-window gauges (Claude 4, GPT-4o/4.1, Gemini 2.5, Llama 3.3), and a **Smart Context Compactor**.

### Scheduling & Ops
12. **Cron & Time Studio** — Fast jump-optimized 5/6-field Cron parser (`@monthly`, `MON-FRI`, `*/15`), plain-English description, next-10 UTC runs, and auto-detecting Epoch (s/ms/ns) ↔ ISO-8601 ↔ RFC-2822 converter.
13. **Network, Chmod & Color** — IPv4 CIDR subnet & binary calculator, interactive Linux `chmod` matrix, HEX/RGB/HSL + **WCAG 2.1 AA/AAA** contrast checker, and searchable HTTP Status Code reference.

---

## Performance Benchmarks

Measured locally on **Node.js v20.20.2** with zero runtime dependencies. Reproduce on your machine anytime via `npm run bench`:

| Operation | Throughput (Ops/sec) | Avg Latency |
| :--- | ---: | ---: |
| RFC 9562 UUIDv7 generation | **279,965 /s** | **3.6 µs** |
| Secret Scanner + Redaction (18 rules + entropy) | **54,652 /s** | **18.3 µs** |
| JWT HS256 cryptographic verify (timing-safe) | **42,282 /s** | **23.7 µs** |
| JSON -> YAML conversion | **18,230 /s** | **54.9 µs** |
| Semantic JSON Structural Diff | **17,271 /s** | **57.9 µs** |
| Cron next-5 (sparse leap-day `0 0 29 2 *`) | **11,505 /s** | **86.9 µs** |
| OpenAPI 3.0 YAML -> Mock synthesis | **11,231 /s** | **89.0 µs** |
| 3-step Data Pipeline (`trim -> sort -> yaml`) | **12,100 /s** | **82.6 µs** |
| 1,500-line LCS Diff (prefix/suffix optimized) | **3,812 /s** | **262.3 µs** |
| VM-guarded Regex match + ReDoS analysis | **1,513 /s** | **661.1 µs** |
| Live HTTP Mock Endpoint (`/mock/health`) | **1,099 /s** | **910.0 µs** |

Static UI assets are served from an in-memory cache with **SHA-256 `ETag` (`304 Not Modified`)** and **pre-compressed Gzip** encoding.

---

## First-Class CLI

Every engine works directly in terminal scripts and CI pipelines with `stdin` piping:

```bash
# Instant live Mock Server straight from an OpenAPI YAML/JSON file
devanvil openapi api-spec.yaml --serve --port 4321

# CI Secret Leak Gate (exits code 1 if leaks found) or redact logs safely
cat deploy.log | devanvil scan --redact
devanvil scan .env

# Validate .env against .env.example in CI
devanvil env .env --example .env.example

# Offline LLM token & cost estimation (or compact prompts to save tokens)
devanvil tokens README.md
devanvil tokens prompt.txt --compact --strip-comments

# Generate sortable RFC 9562 UUIDv7 IDs
devanvil id uuidv7 --count 5

# Convert JSON -> YAML via stdin
echo '{"service":"anvil","deps":0}' | devanvil convert --from json --to yaml

# Sign & verify JWTs
TOKEN=$(devanvil jwt sign '{"sub":"usr_42"}' --secret "$SECRET" --exp 3600)
devanvil jwt verify "$TOKEN" --secret "$SECRET"

# Authenticated AES-256-GCM encryption
CIPHER=$(devanvil aes encrypt "secret-value" --key "passphrase")
devanvil aes decrypt "$CIPHER" --key "passphrase"

# Pipeable transformations
echo "  hello world  " | devanvil pipe trim,uppercase,base64_encode
```

---

## Architecture

<div align="center">
  <img src="docs/architecture.svg" alt="DevAnvil Clean 4-Layer Architecture" width="100%" />
</div>

See [docs/architecture.md](docs/architecture.md) for the full design breakdown.

---

## Security by Design

Verified continuously by our dedicated adversarial security test suite (`tests/security.test.ts` — **29/29 tests passing**). Full details in [SECURITY.md](SECURITY.md).

- **Zero Runtime Dependencies (`"dependencies": {}`)**: `npm audit` reports **0 vulnerabilities** and zero transitive supply-chain surface.
- **SSRF & DNS-Rebinding Guard**: Blocks `127.0.0.0/8`, RFC1918, `169.254.169.254` (Cloud IMDS), CGNAT, NAT64, IPv4-mapped IPv6, and non-HTTP schemes by default; pins validated IPs on sockets; re-validates redirects and strips `Authorization`/`Cookie` on cross-origin hops.
- **Strict CSP & Zero `innerHTML`**: Served with `default-src 'self'; script-src 'self'; object-src 'none'` — zero inline scripts, zero external CDNs, zero unsafe DOM sinks.
- **Prototype Pollution Defense**: All parsers (JSON, YAML, TOML, CSV, QueryString, JSONPath, OpenAPI, `.env`) use null-prototype objects and reject `__proto__`, `constructor`, and `prototype`.
- **ReDoS, Zip-Bomb & Slowloris Defenses**: Every built-in regex is verified ReDoS-safe; user regex runs in an isolated `node:vm` 250ms sandbox; decompression caps output at 10 MB; HTTP server enforces strict `headersTimeout`, `requestTimeout`, `maxHeadersCount`, and 2 MB body caps.
- **Cryptographic Best Practices**: Rejects JWT `alg: none` and PEM-key-as-HMAC confusion attacks; constant-time signature checks (`crypto.timingSafeEqual`); AES-256-GCM with scrypt KDF.

---

## Development & Verification

```bash
npm run typecheck   # Strict TypeScript check (strict + noUncheckedIndexedAccess)
npm test            # Full unit, adversarial security, HTTP/SSE integration & CLI E2E tests
npm run bench       # Run reproducible local performance benchmarks
npm audit           # Verify 0 vulnerabilities
```

---

## Roadmap & Contributing

Check out [docs/ROADMAP.md](docs/ROADMAP.md) to see what's coming in **v1.2 & v2.0** (WebSocket/SSE Client, Plugin API, HAR/Postman Collection Importer, Native Desktop Wrapper). Contributions are warmly welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

If **DevAnvil** saves you tabs and keeps your secrets off sketchy websites, consider giving it a **Star**!

---

## License

Released under the [MIT License](LICENSE) © 2026 [abd77o](https://github.com/abd77o).

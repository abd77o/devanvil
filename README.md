<div align="center">

**English** · [العربية](README.ar.md)

<img src="docs/hero-banner.png" alt="DevAnvil — Zero-Dependency Local Developer Studio & CLI" width="100%" />

<br />

[![Live Playground](https://img.shields.io/badge/Live_Playground-Try_in_Browser-f59e0b?style=for-the-badge)](https://abd77o.github.io/devanvil/)
[![GitHub Release](https://img.shields.io/github/v/release/abd77o/devanvil?style=for-the-badge&color=10b981)](https://github.com/abd77o/devanvil/releases)
[![Zero Runtime Deps](https://img.shields.io/badge/Runtime_Deps-0-10b981?style=for-the-badge)](package.json)

[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?style=flat-square)](https://nodejs.org)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square)](tsconfig.json)
[![Tests Passing](https://img.shields.io/badge/tests-39%2F39%20passing-10b981?style=flat-square)](tests/)
[![MCP Server](https://img.shields.io/badge/MCP_Server-12_Offline_Tools-38bdf8?style=flat-square)](#ai-agent-mcp-server)
[![License: MIT](https://img.shields.io/badge/license-MIT-f59e0b?style=flat-square)](LICENSE)
[![Offline First](https://img.shields.io/badge/privacy-100%25%20offline%20%7C%200%20telemetry-0f172a?style=flat-square)](SECURITY.md)

**Stop pasting production JWTs, `.env` secrets, OpenAPI specs, SSL certs, and logs into ad-filled websites.**  
**DevAnvil** is a self-hosted, **zero-runtime-dependency**, **100% offline** developer studio + pipeable CLI + **AI Agent MCP Server** + **API Test Runner** + TypeScript SDK combining **15 high-craft tools** in one blazing-fast local runtime.

[Try Live Demo](https://abd77o.github.io/devanvil/) · [Quickstart](#30-second-quickstart) · [MCP Server](#ai-agent-mcp-server) · [Studio Gallery](#studio-gallery) · [15 Studios](#15-built-in-studios) · [Benchmarks](#performance-benchmarks) · [CLI & Examples](#cli-and-examples) · [Security](#security-by-design) · [Roadmap](docs/ROADMAP.md)

<br />

<img src="docs/demo.gif" alt="DevAnvil Interactive CLI & Studio Walkthrough" width="92%" />

</div>

---

## Why DevAnvil?

Developers routinely juggle 15+ browser tabs and heavy Electron apps for JWT inspection, JSON/YAML conversion, Regex debugging, API testing, OpenAPI mocking, Webhook catching, Secret redaction, and LLM token budgeting—often leaking sensitive company data to third-party websites.

Static browser toolkits cannot bypass CORS, cannot run a real HTTP Mock server, cannot stream live Webhooks over SSE, and cannot act as CI gates. **DevAnvil solves all of it with `0` runtime npm dependencies.**

| Capability | **DevAnvil v1.3** | Static Dev-Tool Sites | CyberChef | Cloud API Clients |
| :--- | :---: | :---: | :---: | :---: |
| **Zero runtime npm dependencies** | **Yes (`0`)** | No | No | No |
| **100% Offline & Zero Telemetry** | **Yes** | Varies | Yes | No (cloud/login) |
| **Built-In AI Agent MCP Server (12 Tools)** | **Yes (`devanvil mcp`)** | No | No | No |
| **Git-Native `devanvil.json` + `{{env.VAR}}` + `.anvil` AES-256** | **Yes (`--workspace`)** | No | No | Cloud / Paid |
| **CLI Collection Runner + Assertions + JUnit XML** | **Yes (`devanvil run`)** | No | No | Heavy (Newman) |
| **TLS/X.509 Inspector + GraphQL + RFC 6455 WebSocket** | **Yes (Zero Deps)** | No | No | Partial |
| **Postman v2.1 / HAR 1.2 / `.http` Importer** | **Yes (+ Live Mocks)** | No | No | Partial |
| **Zero-Install Browser Playground** | **[Live Demo](https://abd77o.github.io/devanvil/)** | Yes | Yes | No |
| **OpenAPI 3.x / Swagger -> Instant Mock Server** | **Yes (1-Click + CLI)** | No | No | Paid / Heavy |
| **CORS-Free API Client + Record-as-Mock + SSE TTFT** | **Yes** | No | No | Partial |
| **Real-Time SSE Webhook Catcher + Replay** | **Yes** | No | No | Separate SaaS |
| **Full-Repo & `--staged` Secret Scanner + SARIF + `.devanvilignore`** | **Yes (Web + CI Gate)** | No | No | No |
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

Open **`http://127.0.0.1:4321`** — press **`⌘K`** (macOS) or **`Ctrl+K`** (Windows/Linux) to jump across all 15 studios. Want Git-native persistence for your team's Collections, Environments & Mock routes? Run `devanvil serve --workspace ./devanvil.json` (use `{{env.SECRET}}` or gitignored `devanvil.local.json` to keep secrets out of Git!).

---

## AI Agent MCP Server

Give **Claude Code**, **Claude Desktop**, **Cursor**, or **Windsurf** **12 blazing-fast offline tools** (Secret Scanner + SARIF, `.env` Drift Validator, OpenAPI -> Mock, JWT Audit, X.509 Certificate Inspector, ReDoS-safe Regex VM, Data Converter, Semantic JSON Diff, LLM Token Estimator, UUIDv7/ULID Generator, and Cron Explainer) with **zero dependencies**:

```bash
# Claude Code (1-line setup)
claude mcp add devanvil -- devanvil mcp
```

Or drop this into your Claude Desktop / Cursor / Windsurf MCP JSON config:

```json
{
  "mcpServers": {
    "devanvil": {
      "command": "devanvil",
      "args": ["mcp"]
    }
  }
}
```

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

## 15 Built-In Studios

### Network & API
1. **API Studio** — CORS-free HTTP/HTTPS client with DNS/TTFB/Total timings, `{{VAR}}` & `{{env.SECRET}}` interpolation, **Record response -> Live `/mock/*`**, **Live SSE Stream Tester (with TTFT)**, Auth Helper (Bearer / API Key / Basic), Save-to-Collection, cURL importer, and 4-language codegen (**cURL**, **JS `fetch`**, **Python `requests`**, **Go `net/http`**).
2. **Workspaces, Import & MCP** — Git-native `devanvil.json` Collections & Environments manager with **Workspace Secret Audit**, gitignored `devanvil.local.json` overrides, **AES-256-GCM `.anvil` Encrypted Backups**, 1-click **Collection Test Runner**, **Postman v2.1 / HAR 1.2 / `.http` Importer**, and copy-ready **AI Agent MCP Server** configs.
3. **TLS, GraphQL & WebSocket** — **X.509 / SSL Certificate Inspector** (100% offline PEM + live SSRF-guarded TLS handshake), **GraphQL Studio** (queries, variables & 1-click Schema Introspection), and zero-dependency **RFC 6455 WebSocket Live Tester**.
4. **Mock & Live SSE Webhooks** — Dynamic Mock API server (`/mock/*`) with `:param` routes, custom headers/status/latency, template variables (`{{param.id}}`, `{{query.q}}`, `{{timestamp}}`, `{{uuid}}`), auto-sync to `devanvil.json`, plus a real-time **SSE Webhook Inspector** (`/hook/:channel`) with 1-click **Replay -> API Studio**.
5. **OpenAPI -> Instant Mock Server** — Paste OpenAPI 3.x or Swagger 2.0 YAML/JSON specs, resolve `$ref` schemas safely (circular-ref guarded), preview synthesized responses + cURL, and **mount every route live at `/mock/*` in one click**.

### Security & Identity
6. **JWT Studio** — Decode, run automated **JWT Security Audits** (`alg: none`, expired, missing `exp`, sensitive claims), sign & verify **HS256 / HS384 / HS512 / RS256 / ES256**, and generate **RSA-2048** & **EC P-256** keypairs locally.
7. **Secret & `.env` Guard** — 100% offline secret scanner detecting **18 provider patterns** + Shannon entropy anomalies (with sequential alphabet filtering, `.devanvilignore`, `devanvil-ignore`, `--staged` Git index scanning & **SARIF 2.1.0**), **1-click Safe Redaction**, and a **`.env` vs `.env.example` drift validator**.
8. **Crypto, Encoding & IDs** — Authenticated **AES-256-GCM** encryption (scrypt KDF + random salt/IV), SHA-256/384/512/BLAKE2b/HMAC digests, unbiased CSPRNG Password Studio with entropy meter, batch **RFC 9562 UUIDv7 / UUIDv4 / ULID / NanoID / API Keys**, and 10 codecs (Base64/Base64URL/Hex/URL/HTML/Unicode/Gzip/Deflate/Binary/ROT13).

### Data & Code
9. **Data Studio** — Bidirectional **JSON ↔ YAML ↔ TOML ↔ CSV ↔ URL Query** converter, **Interactive JSON Tree Explorer** (filter + 1-click Copy JSONPath), **JSON -> TypeScript Interfaces**, **JSON -> JSON Schema (Draft 2020-12)**, **JSONPath** evaluator, and literal-preserving **SQL Formatter**.
10. **Diff Studio** — Prefix/suffix-trimmed LCS line diff + order-independent **Semantic JSON Structural Diff**.
11. **Regex & ReDoS Lab** — Live highlighted matches, named capture groups, replace preview, token explanation, presets, static **ReDoS detector**, and pre-compiled isolated `node:vm` 250ms timeout sandbox.
12. **Pipeline Lab ("Recipes")** — Chain up to 25 transformations (31 operations including `redact_secrets`, `jsonpath`, `gzip_base64`, `jwt_decode`, `json_to_yaml`) with starter recipes and step-by-step trace.
13. **LLM Token & Context Budget Studio** — Offline BPE-calibrated tokenizer supporting English, Arabic, CJK & code, multi-model cost & context gauges (Claude 4, GPT-4o/4.1, Gemini 2.5, Llama 3.3), and a **Smart Context Compactor**.

### Scheduling & Ops
14. **Cron & Time Studio** — Jump-optimized 5/6-field Cron parser (`@monthly`, `MON-FRI`, `*/15`), plain-English description, next-10 UTC runs, and auto-detecting Epoch (s/ms/ns) ↔ ISO-8601 ↔ RFC-2822 converter.
15. **Network, Chmod & Color** — IPv4 CIDR subnet & binary calculator, interactive Linux `chmod` matrix, HEX/RGB/HSL + **WCAG 2.1 AA/AAA** contrast checker, and searchable HTTP Status Code reference.

---

## Performance Benchmarks

Measured locally on **Node.js v20.20.2** with zero runtime dependencies. Reproduce anytime via `npm run bench`:

| Operation | Throughput (Ops/sec) | Avg Latency |
| :--- | ---: | ---: |
| RFC 9562 UUIDv7 generation | **277,846 /s** | **3.6 µs** |
| Postman v2.1 Import -> Requests + Mocks | **63,609 /s** | **15.7 µs** |
| Secret Scanner + Redaction (18 rules + entropy) | **59,088 /s** | **16.9 µs** |
| MCP JSON-RPC Tool Call (UUIDv7 batch) | **48,280 /s** | **20.7 µs** |
| JWT HS256 cryptographic verify (timing-safe) | **39,846 /s** | **25.1 µs** |
| JSON -> YAML conversion | **20,884 /s** | **47.9 µs** |
| Semantic JSON Structural Diff | **17,379 /s** | **57.5 µs** |
| OpenAPI 3.0 YAML -> Mock synthesis | **17,057 /s** | **58.6 µs** |
| Cron next-5 (sparse leap-day `0 0 29 2 *`) | **14,055 /s** | **71.1 µs** |
| 3-step Data Pipeline (`trim -> sort -> yaml`) | **11,384 /s** | **87.8 µs** |
| 1,500-line LCS Diff (prefix/suffix optimized) | **3,881 /s** | **257.7 µs** |
| VM-guarded Regex match + ReDoS analysis | **1,504 /s** | **664.8 µs** |
| Live HTTP Mock Endpoint (`/mock/health`) | **1,244 /s** | **804.0 µs** |

Static UI assets are served from an in-memory cache with **SHA-256 `ETag` (`304 Not Modified`)** and **pre-compressed Gzip**.

---

## CLI and Examples

Explore the ready-to-run files in [`examples/`](examples/):

```bash
# 1. Start Local Studio with Git-native workspace persistence (Collections + Envs + Mocks)
devanvil serve --workspace ./devanvil.json

# 2. Run API Collection Tests with Assertions + JUnit XML report in CI (0-dep Newman alternative!)
devanvil run ./devanvil.json --env Staging --junit test-results.xml

# 3. Inspect SSL/TLS certificates (live domain OR local .pem file)
devanvil tls example.com
devanvil tls ./cert.pem

# 4. Run DevAnvil as a zero-dependency MCP Server (12 tools) for Claude Code / Cursor / Windsurf
devanvil mcp

# 5. Scan Git staged changes (pre-commit) or full repo -> SARIF 2.1.0
devanvil scan --staged
devanvil scan . --sarif > devanvil-secrets.sarif

# 6. Import Postman v2.1, browser HAR 1.2, or .http files -> devanvil.json workspace
devanvil import postman collection.json --out devanvil.json

# 7. Spin up a live Mock API server straight from an OpenAPI YAML spec
devanvil openapi examples/petstore-openapi.yaml --serve --port 4321

# 8. Detect missing keys, duplicates & syntax issues in .env vs .env.example
devanvil env examples/sample.env --example examples/sample.env.example

# 9. Redact leaked secrets before pasting logs into Slack or an LLM
cat deploy.log | devanvil scan --redact

# 10. Estimate LLM tokens & compact context files offline
devanvil tokens README.md --compact --strip-comments

# 11. Pipeable CLI transformations & crypto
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

Verified continuously by our dedicated adversarial security & integration test suite (`tests/` — **39/39 tests passing**). Full threat model in [SECURITY.md](SECURITY.md).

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

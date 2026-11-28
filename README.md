<div align="center">

<img src="docs/banner.svg" alt="DevAnvil — Local-First Zero-Dependency Developer Workbench" width="100%" />

<br />

[![Zero Runtime Dependencies](https://img.shields.io/badge/runtime%20deps-0-10b981?style=flat-square)](package.json)
[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-f59e0b?style=flat-square)](LICENSE)
[![Offline First](https://img.shields.io/badge/privacy-100%25%20offline%20%7C%200%20telemetry-0f172a?style=flat-square)](SECURITY.md)

**Stop pasting production JWTs, API keys, and payloads into ad-filled random websites.**  
**DevAnvil** is a blazing-fast, self-hosted, **zero-runtime-dependency** developer studio + CLI + TypeScript SDK combining a CORS-free API Client, Live Mock Server, Real-Time SSE Webhook Catcher, JWT Sign/Verify Studio, Visual Regex & ReDoS Lab, Data Converters & Semantic Diff, Authenticated Crypto, Cron Scheduler, and Composable Data Pipelines.

[Quickstart](#-quickstart) · [10 Built-In Studios](#-10-built-in-studios) · [CLI Reference](#-first-class-cli) · [Security Architecture](#-security-by-design) · [Why DevAnvil?](#-why-devanvil)

</div>

---

## Why DevAnvil?

Every developer keeps 15 browser tabs open for JWT decoding, JSON/YAML conversion, Regex debugging, API testing, Mock servers, Webhook inspection, and Crypto helpers—often pasting sensitive tokens into third-party sites with analytics and trackers.

Existing open-source utility collections are usually **static client-side pages only**—they cannot bypass CORS, cannot run a real Mock API server, cannot capture live incoming webhooks over SSE, and cannot be piped in your terminal CLI.

| Capability | **DevAnvil** | Static Tool Sites | CyberChef | Cloud API Clients |
| :--- | :---: | :---: | :---: | :---: |
| **Zero runtime npm dependencies** | **Yes (`0`)** | No | No | No |
| **100% Offline & Zero Telemetry** | **Yes** | Varies | Yes | No (account/cloud) |
| **CORS-Free API Client + Timings + Codegen** | **Yes** | No | No | Yes |
| **Live Dynamic Mock API Server (`/mock/*`)** | **Yes** | No | No | Paid / Heavy |
| **Real-Time SSE Webhook Catcher (`/hook/*`)** | **Yes** | No | No | Separate tool |
| **Composable Transformation Pipelines** | **Yes** | No | Yes | No |
| **ReDoS Static Analyzer + VM Timeout Guard** | **Yes** | No | No | No |
| **First-Class Pipeable CLI + TypeScript SDK** | **Yes** | No | No | Partial |
| **Built-in SSRF, DNS-Pinning & CSP Hardening** | **Yes** | N/A | N/A | Varies |

---

## Quickstart

### Run Locally (Node.js 20+)

```bash
git clone https://github.com/abd77o/devanvil.git
cd devanvil
npm install
npm run build
npm start
```

Open **`http://127.0.0.1:4321`** — press **`⌘K`** (or **`Ctrl+K`**) anywhere to jump instantaneously between tools.

### Run with Docker

```bash
docker build -t devanvil .
docker run --rm -p 4321:4321 devanvil
```

### Server CLI Options

```bash
# Default: binds safely to 127.0.0.1:4321 with strict SSRF guard
devanvil serve

# Custom port & bind to 0.0.0.0 (e.g., Docker / remote dev box)
devanvil serve --host 0.0.0.0 --port 8080

# Allow the API Studio proxy to call local microservices (localhost / RFC1918)
devanvil serve --allow-private-proxy

# Enforce strict X-Frame-Options: DENY & frame-ancestors 'none'
devanvil serve --deny-iframe
```

---

## 10 Built-In Studios

### Network & API
1. **API Studio** — Send real CORS-free HTTP/HTTPS requests (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) with DNS/TTFB/Total timing breakdown, automatic gzip/deflate/brotli decompression, redirect tracking, **cURL importer**, and live code snippet generation (**cURL**, **JS `fetch`**, **Python `requests`**, **Go `net/http`**).
2. **Live Mock API & SSE Webhook Catcher** — Spin up dynamic mock endpoints under `/mock/*` supporting Express-style `:param` routes, custom status codes, headers, latency simulation, and template variables (`{{param.id}}`, `{{query.q}}`, `{{timestamp}}`, `{{uuid}}`, `{{method}}`). Simultaneously inspect live incoming webhooks at `/hook/:channel` streamed over **Server-Sent Events (SSE)**.

### Security & Identity
3. **JWT Studio** — Decode & inspect headers, payloads, and live timestamp status (`iat`, `nbf`, `exp`); run automated **JWT Security Audits** (`alg: none`, missing `exp`, expired token, overly long TTL, sensitive claims in plaintext payload); sign & verify **HS256 / HS384 / HS512 / RS256 / ES256** using Node's native `crypto`, plus one-click **RSA-2048** and **EC P-256** keypair generation.
4. **Crypto, Encoding & IDs Studio** —
   - **AES-256-GCM** authenticated encryption/decryption (scrypt KDF + random 128-bit salt + 96-bit IV + 128-bit auth tag).
   - **SHA-256 / SHA-384 / SHA-512 / BLAKE2b / BLAKE2s / HMAC** digest generator + weak-algorithm warnings.
   - **CSPRNG Password Studio** (unbiased `crypto.randomInt`, entropy bits, offline GPU crack-time estimate).
   - **Sortable & Random ID Batch Generator**: **RFC 9562 UUIDv7**, **UUIDv4**, **ULID**, **NanoID**, and prefixed **API Keys**.
   - **10-Codec Encoder/Decoder**: Base64, Base64URL, Hex, URL Percent, HTML Entities, Unicode `\uXXXX`, Gzip+Base64, Deflate+Base64, 8-bit Binary, and ROT13.

### Data & Code
5. **Data Studio** — Bidirectional conversion across **JSON ↔ YAML ↔ TOML ↔ CSV ↔ URL Query**, plus **JSON → TypeScript Interfaces**, **JSON → JSON Schema (Draft 2020-12)**, **JSONPath** evaluator (`$.items[*].name`, `$..id`), and a literal-preserving **SQL Formatter**.
6. **Diff Studio** — Exact LCS line-by-line text diff alongside an order-independent **Semantic JSON Structural Diff** pinpointing added, removed, changed, and type-changed JSON paths.
7. **Regex & ReDoS Lab** — Highlighted live matches, named/numbered capture groups, live replace preview, **AST-style token-by-token explanation**, curated presets, **static ReDoS catastrophic-backtracking analyzer**, and isolated `node:vm` timeout execution.
8. **Pipeline Lab ("Recipes")** — Chain up to 25 transformations sequentially (e.g., `Base64 Decode → JSON Sort → JSON to YAML`) with step-by-step execution timing & trace.

### Scheduling & Ops
9. **Cron & Timestamp Studio** — 5-field & 6-field Cron parser (`@daily`, `@monthly`, `MON-FRI`, `*/15`), plain-English description, exact next-10 UTC run calculator, and auto-detecting Unix Seconds / Milliseconds / Nanoseconds / ISO-8601 / RFC-2822 converter.
10. **Network, Chmod & Color Utilities** — IPv4 CIDR subnet & binary mask calculator, interactive Linux `chmod` permission matrix, HEX/RGB/HSL converter with **WCAG 2.1 AA/AAA** contrast checker, and searchable HTTP Status Code reference.

---

## First-Class CLI

Every core engine works directly in your terminal and supports `stdin` piping:

```bash
# Generate 5 time-ordered RFC 9562 UUIDv7 identifiers
devanvil id uuidv7 --count 5

# Convert JSON from stdin directly to YAML
echo '{"service":"api","port":4321,"tags":["fast","local"]}' | devanvil convert --from json --to yaml

# Sign & verify JWTs from shell scripts
TOKEN=$(devanvil jwt sign '{"sub":"usr_42","role":"admin"}' --secret "$JWT_SECRET" --exp 3600)
devanvil jwt verify "$TOKEN" --secret "$JWT_SECRET"

# Authenticated AES-256-GCM encryption
CIPHER=$(devanvil aes encrypt "db_url=postgres://..." --key "my-passphrase")
devanvil aes decrypt "$CIPHER" --key "my-passphrase"

# Explain a cron schedule & preview next 5 UTC runs
devanvil cron "*/15 9-17 * * 1-5" --next 5

# Calculate IPv4 subnet boundaries
devanvil cidr 10.24.0.15/20

# Run a multi-step transformation pipeline
echo "  hello world  " | devanvil pipe trim,uppercase,base64_encode

# Semantic JSON diff between two config files
devanvil diff config.prod.json config.staging.json --json
```

---

## Programmatic TypeScript SDK

```ts
import {
  decodeJwt,
  convertData,
  encryptAesGcm,
  decryptAesGcm,
  runPipeline,
  createDevAnvilServer,
} from 'devanvil';

const yaml = convertData('{"tool":"DevAnvil","deps":0}', 'json', 'yaml');
const sealed = encryptAesGcm('secret payload', 'passphrase');
const plain = decryptAesGcm(sealed, 'passphrase');

const pipeline = runPipeline('  {"b":2,"a":1}  ', [
  { op: 'trim' },
  { op: 'json_sort' },
  { op: 'json_minify' },
]);
console.log(pipeline.output); // '{"a":1,"b":2}'
```

---

## Security by Design

Security is treated as a first-class feature, verified by an automated adversarial test suite (`tests/security.test.ts`). See [SECURITY.md](SECURITY.md) for the full threat model.

- **Zero Runtime Dependencies**: `"dependencies": {}` — eliminates transitive npm supply-chain risk (`npm audit`: 0 vulnerabilities).
- **SSRF & DNS-Rebinding Protection**: The API Studio proxy validates URL schemes (`http:`/`https:` only), resolves DNS ahead of connection, blocks loopback/RFC1918/link-local/cloud-IMDS (`169.254.169.254`)/CGNAT/NAT64/IPv4-mapped IPv6 targets by default, pins the validated IP on the socket (eliminating TOCTOU DNS rebinding), re-validates every redirect hop, and strips `Authorization`/`Cookie` headers across cross-origin redirects.
- **Strict CSP & Zero `innerHTML`**: Served with `default-src 'self'; script-src 'self'; object-src 'none'`. All UI rendering uses safe DOM nodes and `textContent`—zero inline scripts, zero external CDNs.
- **ReDoS & Zip-Bomb Guards**: Regex tests run inside an isolated `node:vm` context with a hard 250ms timeout; gzip/deflate decompression caps output size to stop zip bombs.
- **Prototype Pollution Defense**: JSON, YAML, TOML, CSV, QueryString, and JSONPath engines strip `__proto__`, `constructor`, and `prototype` at parse time using null-prototype containers.
- **Cryptographic Rigor**: Rejects JWT `alg: none` and RSA-PEM-as-HMAC algorithm confusion attacks; uses `crypto.timingSafeEqual` for HMAC verification; AES-256-GCM uses scrypt KDF + CSPRNG salt and 96-bit IV.
- **Local-First & CSRF Origin Guard**: Binds to `127.0.0.1` by default and validates same-origin headers on mutating `/api/*` endpoints.

---

## Testing & Verification

```bash
# Typecheck strictly (strict + noUncheckedIndexedAccess)
npm run typecheck

# Run full unit, adversarial security, server integration, SSE & CLI E2E test suites
npm test
```

---

## Contributing

Contributions, new tool modules, and security reviews are warmly welcome! Check out [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/architecture.md](docs/architecture.md) to get started.

---

## License

Released under the [MIT License](LICENSE) © 2026 [abd77o](https://github.com/abd77o).

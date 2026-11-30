# DevAnvil HTTP API Reference

When you run `devanvil serve` (default `http://127.0.0.1:4321`), DevAnvil exposes a JSON REST API, a Streamable HTTP MCP endpoint, dynamic mock routes, and live webhook capture endpoints.

## Security, Authentication & Limits

- **Loopback Host Guard**: When bound to loopback (`127.0.0.1`, `localhost`, `::1`), `/api/*`, `/mcp`, `/mock/*`, and `/hook/*` validate the `Host` header against loopback hosts plus any `--allow-host` entries.
- **Origin Guard**: Browser requests with an `Origin` header to `/api/*`, `/mcp`, and `/hook/*` must match the validated `Host` header.
- **Optional Token Auth (`--auth-token` / `DEVANVIL_AUTH_TOKEN`)**:
  - Send `Authorization: Bearer <token>` or `X-DevAnvil-Token: <token>` on all `/api/*` routes (except `GET /api/health`) and `POST /mcp`.
  - For `GET /api/webhooks/:channel/stream` (`EventSource`), pass `?token=<token>`.
  - `GET /mcp` returns public discovery metadata only.
- **Body Size Limits**:
  - Standard `/api/*` JSON routes: **2 MB**
  - `POST /api/import/collection` (HAR 1.2 archives): **26 MB** (25 MB raw HAR)
  - `ALL /hook/:channel/*` webhook ingestion: **64 KB** per event (8 MB global store cap)
  - Mock route response body: **256 KB**
- **Error Format**:
  - Validation / client errors return `400` (`401` unauthorized, `403` blocked host/origin, `404` not found, `413` payload too large, `503` SSE listener cap) with `{ "error": "..." }`.
  - Unexpected internal failures return `500` with a sanitized message (pass `--verbose` or `DEVANVIL_VERBOSE=1` to log full details to `stderr`).

---

## Core & Health

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Server version, uptime, active feature flags, route/webhook/mock counters (`webhookBytesStored`, `totalMockHits`, `authRequired`, `allowPrivateProxy`, `allowProcessEnv`). Always accessible without token. |
| `GET` | `/mcp` | Streamable HTTP MCP server discovery metadata (version, transport, tool count). |
| `POST` | `/mcp` | Streamable HTTP MCP JSON-RPC 2.0 endpoint (supports single messages, batches, notifications; 16 tools). |

---

## Network, Proxy, Contract, Recorder, Mock & Webhook Routes

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/proxy` | SSRF-guarded & dual-stack IP-pinned HTTP/HTTPS proxy with env interpolation, timings, cross-origin & HTTPS→HTTP stripping of standard + custom credential headers (`Authorization`, `Cookie`, `X-API-Key`, `*-Token`, `*-Secret`, plus configurable `sensitiveRedirectHeaders` / opt-in `forwardAuthHeadersOnCrossOriginRedirect`), `warnings`, and optional `recordAsMock: true` (redacted & 256 KB capped). |
| `POST` | `/api/proxy/sse` | Live Server-Sent Events (SSE) stream inspector with TTFT and event capture. |
| `POST` | `/api/proxy/ws` | Live RFC 6455 WebSocket probe (send/receive frames, dual-stack pinned). |
| `POST` | `/api/graphql` | GraphQL query execution & schema introspection helper over the SSRF-guarded proxy. |
| `POST` | `/api/load-test` | Concurrent HTTP load & latency benchmarker (P50/P90/P95/P99 histogram + CI threshold evaluation). |
| `POST` | `/api/tls/inspect-pem` | Offline X.509 PEM certificate parser & expiry/SAN inspector. |
| `POST` | `/api/tls/inspect-remote` | Live SSRF-guarded TLS handshake & certificate chain inspector (dual-stack fallback). |
| `POST` | `/api/contract/check` | Validate a live API response against an OpenAPI 3.0 contract for breaking drift. |
| `GET` / `DELETE` | `/api/recorder` | List or clear recorded HTTP traffic captures (secrets auto-redacted, 128 KB body cap). |
| `POST` | `/api/recorder/toggle` | Enable or pause automatic proxy traffic recording. |
| `POST` | `/api/recorder/export` | Export recorded traffic as an OpenAPI 3.0 spec, Mock routes, or Workspace Collection. |
| `POST` | `/api/curl/parse` | Parse a `cURL` command into structured request fields. |
| `POST` | `/api/curl/generate` | Generate runnable code snippets (`curl`, `fetch`, `python`, `go`). |
| `POST` | `/api/openapi/parse` | Parse OpenAPI 3.0 YAML/JSON specs and inspect resolved endpoints & schemas. |
| `POST` | `/api/openapi/mount` | Parse OpenAPI 3.0 spec and mount synthesized routes into `MockStore` (returns `mountedCount`, `skippedCount`, `truncated`). |
| `GET` | `/api/mocks` | List all active mock routes. |
| `POST` | `/api/mocks` | Create a dynamic mock route (`method`, `path`, `status`, `delayMs`, `headers`, `body`, `enabled`). |
| `POST` | `/api/mocks/import` | Bulk import mock routes (`routes[]`, `replace?: boolean`; returns `importedCount`, `skippedCount`, `truncated`). |
| `GET` / `PATCH` / `PUT` / `DELETE` | `/api/mocks/:id` | Read, update, or delete an individual mock route. |
| `ALL` | `/mock/*` | Live dynamic mock responder (supports `:param` capture, `{{param}}`, `{{uuid}}`, `{{now}}`, simulated latency). |
| `GET` | `/api/webhooks` | List active webhook channels and event counts. |
| `GET` / `DELETE` | `/api/webhooks/:channel` | List or clear captured webhook events for a channel. |
| `GET` | `/api/webhooks/:channel/stream` | Live Server-Sent Events (`text/event-stream`) feed for incoming webhooks (supports `?token=` when auth is enabled). |
| `ALL` | `/hook/:channel/*` | Capture incoming webhook requests (max 64 KB body) and broadcast to connected SSE subscribers. |

---

## Workspace, Collection Runner, Importers & Plugins

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/workspace` | Read current workspace (environments, collections, mocks, audit summary, file path). |
| `POST` | `/api/workspace/environments` | Create or upsert an environment (`name`, `variables`, `active`). |
| `POST` | `/api/workspace/environments/active` | Switch the active environment. |
| `DELETE` | `/api/workspace/environments/:id` | Delete an environment. |
| `POST` | `/api/workspace/collections` | Create a collection with validated `SavedApiRequest[]`. |
| `PUT` / `DELETE` | `/api/workspace/collections/:id/requests/:reqId` | Update or delete a saved request (including assertions & chaining `extract` rules). |
| `DELETE` | `/api/workspace/collections/:id` | Delete a collection. |
| `POST` | `/api/workspace/run` | Execute a collection with request chaining, assertions, and optional JUnit XML output. |
| `POST` | `/api/workspace/import` | Import a plaintext workspace JSON file. |
| `POST` | `/api/workspace/export-encrypted` | Export an AES-256-GCM encrypted `.anvil` workspace bundle. |
| `POST` | `/api/workspace/import-encrypted` | Decrypt and import an `.anvil` workspace bundle. |
| `POST` | `/api/import/collection` | Import Postman v2.1, HAR 1.2 (up to 25 MB), or `.http`/`.rest` files (supports `format: "auto"`). |
| `GET` | `/api/plugins` | List discovered local plugins and their metadata. |
| `POST` | `/api/plugins/scaffold` | Scaffold a new starter plugin inside the configured plugins directory. |
| `GET` / `PUT` | `/api/plugins/:id/source` | Read or save a plugin's JavaScript source file (path-contained). |
| `DELETE` | `/api/plugins/:id` | Delete a plugin file from the plugins directory. |
| `POST` | `/api/plugins/:id/run` | Execute a plugin inside the isolated `worker_threads` + `node:vm` sandbox. |

---

## Offline Developer Studio Tools

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/encode` | Encode or decode text (`base64`, `base64url`, `hex`, `url`, `html`, `unicode`, `binary`, `rot13`, `gzip-base64`, `deflate-base64`). |
| `POST` | `/api/crypto/hash` | Compute cryptographic hashes & HMACs (`md5`, `sha1`, `sha256`, `sha384`, `sha512`, `blake2b512`, `blake2s256`). |
| `POST` | `/api/crypto/aes` | Encrypt or decrypt text using AES-256-GCM + scrypt KDF. |
| `POST` | `/api/crypto/kdf` | Derive keys using `scrypt` or `pbkdf2`. |
| `POST` | `/api/crypto/password` | Generate CSPRNG passwords with pool guarantees & entropy scoring. |
| `POST` | `/api/crypto/ids` | Generate UUIDv4, UUIDv7, ULID, NanoID, or API keys. |
| `POST` | `/api/jwt/decode` | Decode and security-audit a JWT (flags `alg: none`, missing `exp`, sensitive claims). |
| `POST` | `/api/jwt/sign` | Sign a JWT (`HS256/384/512`, `RS256/384/512`, `ES256/384/512`). |
| `POST` | `/api/jwt/verify` | Verify a JWT signature & claims (blocks `alg: none` & PEM-as-HMAC confusion). |
| `POST` | `/api/jwt/keypair` | Generate RSA (`2048`-bit) or ECDSA (`prime256v1` / `secp384r1` / `secp521r1` via `curve`) PEM key pairs for local testing. |
| `POST` | `/api/convert` | Convert between JSON, YAML, TOML, XML, CSV, Query, TypeScript interfaces, and JSON Schema. |
| `POST` | `/api/jsonpath` | Evaluate JSONPath queries against JSON payloads. |
| `POST` | `/api/sql/format` | Format SQL queries while preserving string literals and comments. |
| `POST` | `/api/sql/explain` | Analyze PostgreSQL JSON or SQLite `EXPLAIN` plans for bottlenecks & seq scans. |
| `POST` | `/api/diff` | Compute line diff or order-independent semantic JSON diff. |
| `GET` | `/api/regex/presets` | List built-in ReDoS-safe regex presets. |
| `POST` | `/api/regex/test` | Static ReDoS analysis + 250ms sandboxed regex matcher, replacer & explainer. |
| `GET` | `/api/pipeline/ops` | List all available transform pipeline operations & recipes. |
| `POST` | `/api/pipeline/run` | Run multi-step transform pipelines (4 MB per-step growth cap). |
| `POST` | `/api/cron` | Describe 5/6-field Cron expressions and calculate upcoming UTC runs. |
| `POST` | `/api/timestamp` | Parse Unix/ISO/RFC timestamps across formats and timezones. |
| `POST` | `/api/utils/cidr` | Calculate IPv4 CIDR network, broadcast, mask, and host ranges. |
| `POST` | `/api/utils/chmod` | Convert between octal (`755`) and symbolic (`rwxr-xr-x`) Unix permissions. |
| `POST` | `/api/utils/color` | Convert HEX/RGB/HSL colors and compute WCAG AA/AAA contrast ratios. |
| `GET` | `/api/utils/http-statuses` | Reference catalog of standard HTTP status codes. |
| `POST` | `/api/secrets/scan` | Scan text for leaked credentials & high-entropy strings (optional redaction & SARIF). |
| `POST` | `/api/secrets/env` | Validate `.env` files against `.env.example` for missing/extra keys and exposed secrets. |
| `POST` | `/api/llm/analyze` | Estimate BPE token counts & model costs across Claude/GPT/Gemini/Llama. |
| `POST` | `/api/llm/compact` | Compact verbose prompts/context while preserving semantic content. |
| `POST` | `/api/logs/analyze` | Fingerprint NDJSON/text logs, compute P95 latency, and count leaked secrets. |
| `POST` | `/api/oauth/pkce` | Generate RFC 7636 PKCE (`S256`) verifier/challenge, `state`, `nonce` & authorize URL. |
| `POST` | `/api/oauth/analyze-callback` | Audit OAuth2/OIDC callback URLs for CSRF `state` & `id_token` `nonce` mismatches. |
| `POST` | `/api/protobuf/decode` | Decode raw Hex/Base64 Protobuf binary wire payloads (with optional `.proto` mapping). |

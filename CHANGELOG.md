# Changelog

All notable changes to **DevAnvil** are documented in this file.

## [2.2.0] - 2026-12-01

### Added
- **Control Center (`#control-center`, default route)** (`src/ui/tools-home.js`): A local-first landing dashboard with live `/api/health` runtime status, first-60-seconds onboarding (OpenAPI mock, Secret Guard redaction, MCP wire-up), featured Studio actions, trust badges, and ⌘K/Ctrl+K command-menu entry — without removing or changing any existing Studio
- **Molten Obsidian Refined design system** (`src/ui/styles.css`, `src/ui/index.html`, `src/ui/app.js`): refreshed topbar/sidebar/cards/buttons, local-first `127.0.0.1 · 0 deps` status badge, stronger keyboard `:focus-visible` rings, responsive Control Center grids, light-theme parity, and `prefers-reduced-motion` support

### Changed
- **Professional release polish**: README/README.ar badges and test counts updated to **111/111 passing**, Studio screenshots and all synchronized version pins moved to `v2.2.0`, LAUNCH_KIT/ROADMAP/SECURITY/Homebrew docs aligned, and the UI DOM contract now asserts **Control Center + 18 Studios**
- **No breaking changes**: zero runtime dependencies remain; all 18 Studios, CLI commands, HTTP routes, MCP tools, security guards and workspace formats are unchanged

## [2.1.5] - 2026-11-28

### Security & Storage Integrity Fixes
- **Request Update Sanitization & Serialized Import Persistence** (`src/server/workspace-store.ts`): Routed `updateRequestInCollection()` (`PUT/PATCH /api/workspace/collections/:id/requests/:reqId`) through `sanitizeSavedRequest()` with strict HTTP method validation and prototype-key stripping on `extract`/`assertions`, and unified `importWorkspaceJson()` through the serialized persistence queue so concurrent HTTP writes cannot race against synchronous disk writes.
- **Hardened `openapi --serve` & Plugin Management** (`src/cli.ts`, `src/server/plugin-loader.ts`): Wired `--auth-token`, `--allow-host`, `--deny-iframe`, `--verbose`, and non-loopback warnings into `devanvil openapi --serve`; switched `devanvil plugins run` to the isolated `worker_threads+vm` runner (`runPluginAsync`); prevented `scaffoldPlugin()` from silently overwriting existing plugins unless explicitly opted in; and added `lstatSync`/`realpathSync` containment checks to `deletePlugin()`.

### Core Engine, Protocol & UI Fixes
- **YAML Block Scalars (`|` / `>`) Fidelity** (`src/core/converters/yaml.ts`): Scanned raw lines inside block scalars so `#` characters, relative indentation, and blank lines are preserved accurately in multiline descriptions and embedded OpenAPI examples.
- **HTTP Proxy & SSE Streaming Robustness** (`src/server/http-proxy.ts`, `src/server/app.ts`): Preserved multiple `Set-Cookie` headers individually (`setCookies` array + `\n`-joined header value without corrupting comma-delimited `Expires` dates); switched SSE decoding to `StringDecoder('utf8')` for split multi-byte UTF-8 chunks, added redirect following, `http-error` short-circuiting on `>= 400`, and non-SSE `Content-Type` warnings; fixed IPv6 bracket formatting (`http://[::1]:port`) and duplicate query-parameter preservation in `/mock/*` and `/hook/*`.
- **Collection Runner & LLM Compactor Accuracy** (`src/core/runner.ts`, `src/core/llm-tokens.ts`): Tightened `jsonPathEquals` to fail on 0 matches and avoid loose `String()` coercion (`[]` vs `""`, `"true"` vs `true`), tightened default status pass check to `2xx`, and restricted `compactContextText()` indentation halving to 4-space-only files so 2-space Python/YAML structures are never merged.
- **Studio UI & CI/Release Pipeline Polish** (`src/ui/tools-security.js`, `src/ui/tools-network.js`, `action.yml`, `.github/workflows/{ci,release}.yml`, `scripts/sync-version.mjs`, `docs/`): Exposed all 9 JWT algorithms (`HS/RS/ES 256/384/512`) with curve-aware EC keygen in JWT Studio; URL-encoded webhook channel names on `Replay -> API Studio`; wired `extra-args` across all 5 `action.yml` modes and ensured SARIF reports emit & upload even on scan failures (`if: always()`); pinned `postject@1.0.0-alpha.6` and tag-vs-`package.json` verification in `release.yml`; extended `sync-version.mjs` to `docs/index.html`, `README*.md`, and `release.yml`; added `tests/v215.test.ts` (**109 / 109 tests passing** across 20 suites).

## [2.1.4] - 2026-11-30

### Security & Validation Fixes
- **Fail-Closed Incomplete Secret Scans (`--fail-on-incomplete`)** (`src/core/secrets.ts`, `src/cli.ts`, `examples/pre-commit-secret-gate.sh`, `.github/workflows/{ci,release}.yml`): Exposed explicit `incomplete` and `incompleteReasons` (`oversized`, `unreadable`, `unreadableDirectory`, `maxFiles`, `maxDepth`) on `scanDirectory` and `scanGitStaged`, added `--fail-on-incomplete` / `--strict` fail-closed CLI exit mode, and enabled it in CI, Release, and the pre-commit hook template.
- **Strict Numeric Validation in Crypto Core & CLI** (`src/core/crypto.ts`, `src/cli/args.ts`, `src/cli.ts`): Replaced unchecked `Number()` coercion with `parseStrictIntFlag` / `parseStrictNumberFlag` and explicit finite positive-integer guards in `generatePassword` and `generateNanoId`, rejecting `NaN`, negative, fractional, and out-of-range arguments with a non-zero exit code instead of producing empty credentials or empty output.
- **Custom Credential Header Protection on Cross-Origin & HTTPS→HTTP Redirects** (`src/server/http-proxy.ts`, `src/server/routes/network-routes.ts`): Extended cross-origin and HTTPS→HTTP downgrade redirect stripping beyond `Authorization`/`Cookie`/`Proxy-Authorization` to cover custom credential headers (`X-API-Key`, `X-Auth-Token`, `X-Access-Token`, `X-Secret-Key`, `*-Token`/`*-Secret`/`*-Api-Key`, plus configurable `sensitiveRedirectHeaders`) with explicit opt-in (`forwardAuthHeadersOnCrossOriginRedirect: true`) and clear developer warnings.

### Protocol, Consistency, Async I/O & Docs Fixes
- **Complete JWT Algorithm Support (`RS384/512`, `ES384/512`)** (`src/core/jwt.ts`, `src/core/crypto.ts`, `src/server/routes/tools-routes.ts`): Implemented `RS384`, `RS512`, `ES384`, and `ES512` alongside `HS256/384/512`, `RS256`, and `ES256`, plus EC curve selection (`prime256v1`, `secp384r1`, `secp521r1`) on `/api/jwt/keypair`, achieving 100% parity with `docs/API_REFERENCE.md`.
- **Consistent Hash Algorithms Across Core, CLI & API** (`src/core/crypto.ts`, `src/cli.ts`, `src/cli/help.ts`, `docs/API_REFERENCE.md`): Exported `HASH_ALGORITHMS` as a single source of truth so `blake2b512` and `blake2s256` work consistently across SDK, CLI (`devanvil hash`), HTTP API (`/api/crypto/hash`), and documentation.
- **RFC 9110 `Accept-Encoding` Quality-Value Negotiation** (`src/server/app.ts`): Added `acceptsGzipEncoding()` to parse quality values (`q=0` explicitly rejects gzip even when `*` is present) for static UI assets and added `Vary: Accept-Encoding` to `304 Not Modified` responses.
- **Non-Blocking Async Static Assets & HTTP Workspace Persistence** (`src/server/app.ts`, `src/server/workspace-store.ts`, `src/server/routes/{network,workspace}-routes.ts`): Replaced synchronous disk reads and `gzipSync` in `serveStaticUi` with `fs/promises` + async `gzip`, and added serialized async workspace flushing (`flushAsync()`) on HTTP mutation routes while keeping synchronous `WorkspaceStore` API backward-compatible for CLI/SDK callers.
- **Accurate Plugin Authoring Guide & Verified Quick Start** (`docs/PLUGINS.md`, `tests/v214.test.ts`): Rewrote `docs/PLUGINS.md` to match `PluginLoader`'s actual `<pluginsDir>/<id>/{plugin.json,handler.js}` structure, `~/.devanvil/plugins` default path, and sandbox limits; added `tests/v214.test.ts` (8 comprehensive contract/security tests — **103 / 103 passing** across 19 suites).

## [2.1.3] - 2026-11-30

### Security Hardening
- **Expanded DNS-Rebinding & CSRF Defenses on `/mock/*` and `/hook/*`** (`src/server/app.ts`): Extended loopback `Host` allowlist validation (`isHostAllowed` / `--allow-host`) to `/mock/*` and `/hook/*`, and enforced browser `Origin` validation on `/hook/*` while preserving non-browser webhook provider delivery.
- **HTTP `/mcp` Filesystem Scan Containment** (`src/server/mcp.ts`, `src/server/app.ts`): Confined `devanvil_scan_directory` over Streamable HTTP `/mcp` strictly within the server's `workspaceRoot` via `realpathSync`, and disabled it completely on unauthenticated non-loopback binds (`0.0.0.0` without `--auth-token`).
- **Dual-Stack DNS Pinning with Safe Fallback (`IPv6 -> IPv4`)** (`src/core/security.ts`, `src/server/http-proxy.ts`, `src/server/ws-probe.ts`, `src/core/tls.ts`): Preserved all validated `resolvedAddresses` per DNS lookup and pinned each candidate on socket connections with automatic fallback on retryable connect errors (`ECONNREFUSED`/`ENETUNREACH`) — eliminating dual-stack failures without re-introducing DNS rebinding (TOCTOU).
- **RFC 9110 Cross-Origin Redirect Warnings** (`src/server/http-proxy.ts`, `src/ui/tools-network.js`): Retained strict stripping of `Authorization`, `Cookie`, and `Proxy-Authorization` headers across origin changes while surfacing explicit developer `warnings[]` in the proxy response and API Studio UI.
- **Record-as-Mock Redaction & Mock Body Cap** (`src/server/mock-store.ts`, `src/server/recorder-store.ts`, `src/server/routes/network-routes.ts`): Enforced a `256 KB` body cap on `MockStore.create`/`update`, redacted credentials via `truncateAndRedactBody` before persisting `recordAsMock` captures, and returned `skippedCount`/`truncated` on `POST /api/mocks/import` and `POST /api/openapi/mount`.
- **Sanitized HTTP `500` Responses, `--verbose` Logging & URI Guards** (`src/server/app.ts`, `src/server/routes/workspace-routes.ts`, `src/cli.ts`): Classified internal storage/runtime failures as sanitized `500` responses without leaking absolute filesystem paths (with full stderr logging via `--verbose` / `DEVANVIL_VERBOSE=1`), and guarded all `decodeURIComponent` calls in plugin routes with clean `400` responses.

### Reliability, Performance & Stability
- **Bounded `WebhookStore` Memory & Prompt SSE Teardown** (`src/server/webhook-store.ts`, `src/server/app.ts`, `src/cli.ts`): Enforced `64 KB` per-webhook body limits (`413` on overflow) and an `8 MB` global cap with oldest-event eviction; added `closeAllStreams()` to tear down active SSE subscribers/heartbeats immediately on `app.stop()`, plus idempotent `shuttingDown` signal guards on `SIGINT`/`SIGTERM`.
- **Pipeline Expansion & Trace Preview Caps** (`src/core/pipeline.ts`): Added a `4 MB` per-step output growth cap (neutralizing exponential expansion DoS) and `16 KB` intermediate trace preview truncation while keeping full final outputs below `4 MB` intact.
- **Worker Leak Fix & LoadTester Fail-Fast** (`src/server/plugin-loader.ts`, `src/server/load-tester.ts`, `src/server/http-proxy.ts`): Guarded `new Worker()` initialization with idempotent `release()` so `activeWorkers` never leaks; added a shared `aborted` fail-fast flag and `discardBody: true` in `executeLoadTest`.
- **SQL Formatter Multi-Word Join Fix** (`src/core/converters/jsonpath-sql.ts`): Replaced sequential clause-breaking loop with a single longest-match alternation regex so `LEFT OUTER JOIN` / `INNER JOIN` / `UNION ALL` are never split across lines.

### UX, CLI, Modularity & Documentation
- **In-App Auth Modal & Authenticated Webhook SSE (`?token=`)** (`src/ui/app.js`, `src/ui/tools-network.js`): Replaced native `window.prompt` with a zero-`innerHTML` in-app modal (deduplicating concurrent `401` prompts via a shared promise) and appended `?token=` to Webhook `EventSource` URLs when session authentication is active.
- **Aligned Secret Scanner Limits & Playground Parity** (`src/core/secrets.ts`, `docs/playground.js`): Aligned `DEFAULT_SCAN_MAX_CHARS = 512 KB` across `scanDirectory` and `scanSecrets`, added structured `skippedReasons` & `skippedDetails`, and synchronized all 17 `SECRET_RULES` in `docs/playground.js`.
- **Large HAR 1.2 Imports (Up to `25 MB`) & Request Validation** (`src/core/importers.ts`, `src/server/http-utils.ts`, `src/server/routes/workspace-routes.ts`, `src/server/workspace-store.ts`, `src/core/runner.ts`): Raised HAR archive import support to `25 MB`, validated `SavedApiRequest` objects on collection creation/import, and added defensive checks in `runner.ts`.
- **Single Version Source of Truth & CLI DX** (`src/core/version.ts`, `scripts/sync-version.mjs`, `src/cli.ts`, `src/cli/{args,help}.ts`): Centralized `DEVANVIL_VERSION` with automated drift checking (`scripts/sync-version.mjs --check`), added repeatable `--header` / `-H` on `devanvil load`, pre-validated `devanvil hash` algorithms before reading `stdin`, and added missing-file-path warnings in `readTextOrFile`.
- **Modular Refactoring**: Split `src/core/converters.ts` (1,193 lines) into clean sub-modules under `src/core/converters/{helpers,yaml,toml,csv-query,schema,xml,jsonpath-sql}.ts` and extracted `src/cli/{args,help}.ts` with zero breaking API changes.
- **Docs & Testing**: Added [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) and [`docs/PLUGINS.md`](docs/PLUGINS.md); updated `README.md`, `README.ar.md`, `SECURITY.md`, `CONTRIBUTING.md`, `docs/architecture.md`, `docker-compose.yml`, `ci.yml`, `release.yml`, and `scripts/e2e-ui.mjs`; added `tests/hardening.test.ts`, `tests/ui-contract.test.ts` (18-studio zero-dep DOM verification), and `tests/coverage.test.ts` — reaching **95 / 95 passing tests** across 18 suites.

## [2.1.2] - 2026-11-29

### Security Hardening
- **HTTP `process.env` Isolation by Default** (`src/server/http-utils.ts`, `routes/network-routes.ts`, `routes/workspace-routes.ts`, `cli.ts`): Disabled host `process.env` interpolation for `{{env.*}}` on all HTTP routes (`/api/proxy`, `/api/proxy/sse`, `/api/proxy/ws`, `/api/graphql`, `/api/load-test`, `/api/workspace/run`) by default. Added explicit opt-in via `--allow-process-env` and optional key allowlist `--env-allow K1,K2` (`DEVANVIL_ENV_ALLOW`). Local CLI `devanvil run` retains host `process.env` access.
- **DNS-Rebinding `Host` Allowlist & Expanded Origin Guard** (`src/core/security.ts`, `src/server/app.ts`): Enforced strict `Host` header validation (`isHostAllowed` / `--allow-host`) on loopback binds across all `/api/*` and `/mcp` routes (including `GET /api/workspace`, `GET /api/recorder`, `GET /api/plugins`), and extended `Origin` checking to sensitive `GET` routes.
- **Optional Constant-Time Token Authentication** (`src/server/app.ts`, `src/cli.ts`, `src/ui/app.js`, `Dockerfile`): Added `--auth-token <token|auto>` / `DEVANVIL_AUTH_TOKEN` protecting `/api/*` (including plugin write/run endpoints) and `POST /mcp` via `Authorization: Bearer` or `X-DevAnvil-Token` using SHA-256 + `crypto.timingSafeEqual`. Emits a clear startup warning when binding non-loopback (`0.0.0.0`) without an auth token.
- **Traffic Recorder Body Truncation & Secret Redaction** (`src/server/recorder-store.ts`): Bounded `requestBody` to `128 KB` (matching `responseBody`) and applied pattern-based + JSON-field secret redaction to both `requestBody` and `responseBody`.

### Fixed & Improved
- **Data Converter Key Fidelity** (`src/core/security.ts`, `src/core/converters.ts`): Preserved legitimate `constructor` and `prototype` own-data keys via `Object.defineProperty` across JSON/YAML/TOML/CSV/XML/Query conversions while continuing to block `__proto__` prototype pollution.
- **Non-Mutating `WorkspaceStore` Loads** (`src/server/workspace-store.ts`): Stopped `loadFromDisk()` from writing back on startup (supports read-only `devanvil.json` files cleanly) and preserved unknown custom top-level fields (e.g. `$schema`) across saves.
- **6-Field Cron Descriptions** (`src/core/cron.ts`): Fixed `describeCron()` to describe the seconds field accurately (e.g. `*/5 * * * * *` -> `"Every 5 seconds"`).
- **CLI `jwt sign` Empty Payload & Complete `--help`** (`src/cli.ts`): Fixed `devanvil jwt sign --secret <key>` without a payload argument and added all 9 missing commands (`run`, `load`, `drift`, `pkce`, `proto`, `explain`, `logs`, `plugins`, `tls`) plus security flags to `--help`.
- **Clean SSE `503` Capacity Check** (`src/server/webhook-store.ts`, `routes/network-routes.ts`): Checked `webhookStore.canSubscribe()` before `res.writeHead(200)` to return clean HTTP `503` JSON when `MAX_SSE_CLIENTS` is reached.
- **CI, Action, Scanning & DX**: Narrowed `.devanvilignore` using inline `devanvil-ignore-next-line` so 100% of `src/`, `scripts/`, and `docs/` are secret-scanned; pinned `action.yml` default version and added quote-safe `extra-args` parsing; replaced `waitForTimeout` sleeps in `scripts/e2e-ui.mjs` with deterministic Playwright waits; enabled `"sourceMap": true` + `"inlineSources": true` in `tsconfig.json`; updated `README.md`, `README.ar.md`, `SECURITY.md`, and `CONTRIBUTING.md`.
- **Verification**: **74 / 74 tests passing** across 15 suites, `0` runtime dependencies, clean SARIF scan across 101 files, Glama MCP Quality Score **A**.

## [2.1.1] - 2026-11-28

### Security & Stability Hardening (Two-Pass Full Line-by-Line Audit)
- **SSRF & Network Hardening** (`src/core/security.ts`, `src/core/tls.ts`, `src/server/ws-probe.ts`, `src/server/load-tester.ts`, `src/server/http-proxy.ts`):
  - Blocked additional reserved ranges (`TEST-NET-2/3`, `6to4`, `RFC 8215 NAT64`, `Discard`, `Teredo`) and trailing-dot hostnames.
  - Rejected embedded URL credentials in TLS/WebSocket probes, capped WebSocket buffer at `2 MB`, added upfront SSRF checks in the Load Benchmarker, enforced RFC 7230/CRLF/NUL header validation, bounded SSE proxy streams, and made TLS certificate date parsing `NaN`-safe.
- **Server, Mock, Webhook & Persistence Hardening** (`src/server/app.ts`, `http-utils.ts`, `mock-store.ts`, `webhook-store.ts`, `recorder-store.ts`, `workspace-store.ts`, `routes/*.ts`):
  - Blocked Mock routes from overriding CSP/security/hop-by-hop headers and re-applied strict security headers after mock execution.
  - Hardened URL normalization, `decodeURIComponent`, finite `status`/`delayMs` checks (`400` on `NaN`), `asStringMap` prototype-key filtering, `readBody` `aborted` handling, `/api/pipeline/run` step validation, SSE `res.write` error handling, expanded recorder header redaction, and `0o600` atomic workspace writes.
- **Sandbox, Parser, MCP & CLI Fixes** (`plugin-loader.ts`, `regex.ts`, `crypto.ts`, `jwt.ts`, `oauth-protobuf.ts`, `contract-drift.ts`, `secrets.ts`, `converters.ts`, `diff.ts`, `encoding.ts`, `cron.ts`, `curl.ts`, `mcp.ts`, `cli.ts`):
  - Capped concurrent Worker+VM plugins at 4 with symlink/`realpath` checks, disabled VM `codeGeneration`, capped Regex replacement length at `10,000`, and blocked `BEGIN CERTIFICATE` HMAC confusion & overflow timestamps in JWT.
  - Eliminated prototype-chain lookups across Diff, HTML entity decoding, Cron macros, cURL headers, Contract Drift (`isIP` IPv4/IPv6 check), and Protobuf (`BigInt` varint + `Object.create(null)`), and enforced nesting depth limits in YAML/TOML/JSONPath parsers.
  - Aligned SARIF rule IDs (`HIGH_ENTROPY_TOKEN`), added MCP `json-schema`/`json-minified` aliases + `4 MB` parse cap, and fixed CLI `--max-error-rate` exit logic and `--port` validation.
- **Studio UI, Browser Playground & Installers** (`src/ui/*`, `docs/playground.{js,css}`, `install.{sh,ps1}`, `action.yml`):
  - Fixed missing `.finding.fail` and `.finding.warn` styles, fixed Unicode Basic Auth encoding (`utf8ToBase64`), guarded all `localStorage` and async `api()`/`fetch()` handlers across all 18 studios, capped JSON Tree depth, hardened browser Protobuf decoding, and enforced fail-closed SHA-256 checksum verification in `install.sh` and `install.ps1`.
- **Verification**: Expanded test suite to **61 / 61 passing tests** across 15 suites (including 11 dedicated security & audit regression tests in `tests/audit.test.ts`), `0` runtime dependencies, clean secret scan.

## [2.1.0] - 2026-11-28

### Added — Contract, Auth & Wire Intelligence (18 Studios · 16 MCP Tools · 0 Runtime Deps)
- **Studio #18 — Contract, Auth & Protobuf (`src/ui/tools-v21.js`)**:
  - **OpenAPI Contract Drift Detector** (`src/core/contract-drift.ts`, `POST /api/contract/check`, `devanvil drift`, **MCP Tool #15 `devanvil_check_contract_drift`**): Resolves `$ref`/`allOf` schemas and validates real API responses against OpenAPI 3.x / Swagger contracts — detecting breaking drift (`MISSING_REQUIRED_FIELD`, `TYPE_MISMATCH`, `ENUM_VIOLATION`, `UNDOCUMENTED_STATUS`, `NULLABLE_VIOLATION`) and warnings (`UNDOCUMENTED_FIELD`, `FORMAT_MISMATCH`) with a 0–100 compatibility score and CI exit code `1`.
  - **Live API Traffic Recorder -> OpenAPI 3.0.3 / Mocks / Collection** (`src/server/recorder-store.ts`, `/api/recorder*`): Automatically captures proxied API Studio traffic (redacting sensitive `Authorization`/`Cookie`/`X-API-Key` headers) and exports it in 1 click as an inferred OpenAPI 3.0.3 spec, Live `/mock/*` routes, or a Workspace Collection.
  - **OAuth 2.0 / OIDC PKCE (RFC 7636) Debugger** (`src/core/oauth-protobuf.ts`, `/api/oauth/pkce`, `/api/oauth/analyze-callback`, `devanvil pkce`): Generates CSPRNG `code_verifier` + `S256` `code_challenge`, `state`, `nonce`, and Authorization URL, and audits redirect callbacks for CSRF `state` mismatch, PKCE challenge integrity, implicit-flow warnings, and JWT `id_token` `nonce` replay protection.
  - **Zero-Dependency Protobuf Binary Wire Decoder & `.proto` Mapper** (`src/core/oauth-protobuf.ts`, `POST /api/protobuf/decode`, `devanvil proto`, **MCP Tool #16 `devanvil_decode_protobuf`**): Decodes raw Protobuf Hex/Base64 wire payloads (varint, ZigZag `sint`, fixed32/float, fixed64/double, UTF-8/nested messages) with optional `.proto` message schema mapping — also added to the GitHub Pages browser playground (`docs/playground.js`).
- **Load Benchmarker CI Performance Thresholds (`src/server/load-tester.ts`, `devanvil load`)**: Added k6-style `--max-p95`, `--min-rps`, and `--max-error-rate` thresholds returning `thresholdsPassed` / `thresholdViolations` and CI exit code `1` on performance regressions.
- **Verification**: **50 / 50 tests passing**, `0` runtime dependencies, strict CSP clean, SEA standalone bundle + blob verified (`14` embedded UI assets).

## [2.0.0] - 2026-11-28

### Added — The Sovereign Developer Platform (17 Studios · 14 MCP Tools · 0 Runtime Deps)
- **Studio #16 — HTTP Load Benchmarker (k6-lite) & SQL EXPLAIN Visualizer**:
  - **Concurrent HTTP Load & Latency Benchmarker** (`src/server/load-tester.ts`, `POST /api/load-test`, `devanvil load <url> -c 10 -n 100`): Measures RPS, throughput (KB/s), Min/Mean/P50/P90/P95/P99/Max latency, status code breakdown, and 6-bucket visual histogram — fully protected by **SSRF & DNS-Pinning**.
  - **PostgreSQL & SQLite EXPLAIN ANALYZE Visualizer** (`src/core/sql-explain.ts`, `POST /api/sql/explain`, `devanvil explain`, **MCP Tool #13 `devanvil_explain_sql`**): Computes node exclusive times (`%` heat bars) and automatically flags **Full Table Seq Scans**, **Disk Sorts**, **Cardinality Misestimates (10x+)**, **High Nested Loops**, and **SQLite Temp B-Tree Sorts**.
- **Studio #17 — Structured Log Analyzer & Zero-Trust Local Plugins**:
  - **Structured Log & Error Fingerprint Analyzer** (`src/core/log-analyzer.ts`, `POST /api/logs/analyze`, `devanvil logs`, **MCP Tool #14 `devanvil_analyze_logs`**): Parses NDJSON/JSONL/Pino/Winston/Nginx/Syslog logs offline, normalizes UUIDs/IPs/timestamps/durations to deduplicate error fingerprints, calculates latency P50/P95/P99, and counts accidentally logged secrets.
  - **Zero-Trust Sandboxed Local Plugin API** (`src/server/plugin-loader.ts`, `~/.devanvil/plugins`, `/api/plugins*`, `devanvil plugins <list|scaffold|run>`): Build custom local plugins executed inside an isolated `node:vm` sandbox (NO `require`, NO `fs`, NO `process`, NO network, 500ms CPU timeout).
- **Collection Runner Request Chaining (`extract`)**: Extract values via `jsonPath` or response `header` from step N (e.g. `POST /auth/login` -> `TOKEN`) and automatically inject `{{TOKEN}}` into subsequent requests in `devanvil run`!
- **Ecosystem & Distribution**:
  - Added Node.js Single Executable Application builder (`scripts/build-sea.mjs` / `npm run build:sea`).
  - Added drop-in composite GitHub Action (`docs/github-action/action.yml`) for zero-dep Secret SARIF, `.env` drift, and Collection Runner CI checks.
  - Synced GitHub Pages Live Playground (`docs/`) with an interactive **SQL EXPLAIN Visualizer** (`v2.0`).
- **Hardening & Refactoring**:
  - Upgraded the Plugin Sandbox (`src/server/plugin-loader.ts`) to **`node:worker_threads` + no-codegen `node:vm`** with primitive-only JSON boundaries (blocking `constructor.constructor` prototype escapes, empty worker `env`, 48MB heap cap, hard `worker.terminate()` on timeout so runaway plugins never stall the server) plus full CRUD (`GET/PUT /api/plugins/:id/source`, `DELETE /api/plugins/:id`) and an in-browser code editor in Studio #17.
  - Refactored `src/server/app.ts` into modular routers (`src/server/http-utils.ts`, `src/server/routes/{network,workspace,tools}-routes.ts`) with embedded **Node.js SEA** asset loading support.
  - Added Visual Assertions & Request Chaining Builder + Copy JUnit XML in Studio #2 (`tools-v12.js`), Load Test **Baseline Regression Diff** in Studio #16 (`tools-v20.js`), and browser **Log Analyzer** in `docs/playground.js`.
  - Upgraded `scripts/build-sea.mjs` with a zero-dependency CommonJS single-file packager (`sea-build/devanvil-bundle.cjs`) embedding all 13 UI assets into `sea-build/devanvil-sea.blob`, plus ready-to-enable CI/Release workflows (`docs/github-actions-ci.yml`, `docs/github-actions-release.yml`) and Homebrew Formula (`docs/homebrew/devanvil.rb`).
- **Verification**: **45 / 45 tests passing** (including adversarial Worker+VM `constructor.constructor` escape tests, non-blocking event-loop concurrency proof, Plugin/Request Rules CRUD & CLI v2.0 E2E), `0` runtime dependencies.

## [1.3.0] - 2026-11-28

### Added — Phase 1 (Gap Fixes & Production Hardening)
- **Workspace Secret Safety**:
  - Runtime system-env placeholders (`{{env.VAR_NAME}}`) so real API tokens never have to be committed inside `devanvil.json`.
  - Gitignored companion overrides (`devanvil.local.json`) auto-merged into active environments in memory and never written back to `devanvil.json`.
  - Automated **Workspace Secret Audit** (`auditWorkspaceSecrets()`) surfacing plaintext credential warnings directly in Studio #14.
  - **Encrypted `.anvil` Workspace Bundles** (`AES-256-GCM + scrypt`) via `POST /api/workspace/export-encrypted` & `POST /api/workspace/import-encrypted`.
- **Production Secret Scanner Upgrades (`devanvil scan`)**:
  - `devanvil scan --staged [--sarif]`: scans ONLY blobs currently staged in the Git index (`git show :<file>`), wired into `examples/pre-commit-secret-gate.sh`.
  - `.devanvilignore` file support + inline suppression comments (`devanvil-ignore` / `devanvil-ignore-next-line`).
  - Sequential charset/alphabet detection (`isLikelySequentialAlphabet`) eliminating false positives on NanoID/Base64/Hex alphabet constants.
- **Live Playground Sync (`docs/`)**: Added **Interactive JSON Tree Explorer** and **Postman/HAR/`.http` -> `devanvil.json` Converter + 12-Tool MCP Config** directly to the zero-install GitHub Pages demo.
- **npm Publish Readiness**: Verified clean 69-file tarball (`159.9 kB` packed, `0` runtime dependencies) via `npm pack --dry-run`.

### Added — Phase 2 (Postman/Bruno & DevOps Parity)
- **API Collection Runner + Assertions + JUnit XML (`devanvil run`)**:
  - Zero-dependency Newman alternative executing `devanvil.json` collections sequentially with `status`, `maxLatencyMs`, `headerContains`, `bodyContains`, and `jsonPathEquals` assertions.
  - CLI (`devanvil run devanvil.json --env Staging --junit report.xml`), API (`POST /api/workspace/run`), and 1-click **"Run Tests"** in Studio #14.
- **Studio #15 — TLS / X.509 Certificate Inspector, GraphQL Studio & RFC 6455 WebSocket Tester**:
  - **X.509 / TLS Inspector**: 100% offline PEM parser (`crypto.X509Certificate`), live SSRF/DNS-pinned TLS handshake probe (`devanvil tls example.com`), plus **MCP Tool #12 (`devanvil_inspect_cert`)**.
  - **GraphQL Studio**: Execute queries & JSON variables with `{{VAR}}`/`{{env.VAR}}` headers and 1-click **Schema Introspection** (`POST /api/graphql`).
  - **RFC 6455 WebSocket Live Tester**: Zero-dependency `ws://` / `wss://` client probe with SSRF/DNS-pinning, masked frames, Ping/Pong handling, and millisecond frame timeline (`POST /api/proxy/ws`).
- **Expanded Verification**: **39 / 39 tests passing** (`0` warnings, `0` failures, `0` runtime dependencies).

## [1.2.0] - 2026-11-28

### Added
- **Zero-Dependency Local MCP Server (`devanvil mcp`)**: Built-in Model Context Protocol JSON-RPC 2.0 stdio server exposing **11 offline DevAnvil tools** (`devanvil_scan_secrets`, `devanvil_scan_directory`, `devanvil_check_env`, `devanvil_openapi_to_mocks`, `devanvil_jwt_audit`, `devanvil_regex_test`, `devanvil_convert_data`, `devanvil_semantic_diff`, `devanvil_llm_tokens`, `devanvil_generate_id`, `devanvil_cron_explain`) for **Claude Code**, **Claude Desktop**, **Cursor**, and **Windsurf**.
- **Git-Native Persistent Workspaces & Environments (`devanvil.json`)**: Launch with `devanvil serve --workspace ./devanvil.json` to atomically save API Collections, Environments (`{{VAR}}` interpolation), and Live Mock Routes right in your repository — zero accounts, zero cloud lock-in.
- **Postman v2.1, HAR 1.2 & `.http` Importer**: Import existing Postman collections, browser DevTools HAR captures, and VS Code `.http` files via Web UI (Studio #14) or CLI (`devanvil import <postman|har|http> <file>`) — with 1-click live mounting of captured responses onto `/mock/*`.
- **Record & Replay Mock Proxy**: Check **"Record response -> Live /mock/*"** in API Studio (`POST /api/proxy` with `recordAsMock: true`) to automatically capture live upstream responses as persistent offline `/mock/*` routes.
- **Full-Repository Secret Scanner + SARIF 2.1.0**: Run `devanvil scan . --sarif` to recursively scan an entire repository (respecting `.gitignore`, skipping binaries & `node_modules`) and emit GitHub Code Scanning-ready **SARIF 2.1.0** reports with CI exit codes.
- **Live SSE Stream Tester (with TTFT)**: Test LLM & real-time Server-Sent Events endpoints (`POST /api/proxy/sse`) with **Time-To-First-Token (TTFT)**, per-event delta timing, and full SSRF/DNS-pinning protection.
- **Interactive JSON Tree Explorer**: Searchable, expandable `<details>` tree view in Data Studio with **1-click Copy JSONPath** on any key or value.
- **Studio #14 — Workspaces, Import & MCP**: Unified studio for Collections, Environments, Postman/HAR/`.http` import, and 1-click copyable MCP client configs.
- **Test & Benchmark Coverage**: Expanded test suite to **35/35 passing tests** (including CLI MCP stdio E2E, SARIF 2.1.0 validation, Record-as-Mock replay, SSRF-guarded SSE proxy, and atomic `WorkspaceStore` persistence).

## [1.1.0] - 2026-11-28

### Added
- **OpenAPI 3.x / Swagger -> Instant Mock Server Studio**: Parse YAML/JSON specs, resolve `$ref` schemas with circular-reference protection, preview synthesized responses & cURL, and mount all endpoints live to `/mock/*` in 1 click (or via CLI `devanvil openapi spec.yaml --serve`).
- **Offline Secret & `.env` Guard Studio**: 18 linear-time provider secret detectors + Shannon entropy scanner, 1-click safe redaction, `.env` vs `.env.example` drift validator, plus `redact_secrets` Pipeline step and CI CLI commands (`devanvil scan`, `devanvil env`).
- **LLM Token & Context Budget Studio**: Offline BPE-calibrated multi-script tokenizer (English/Arabic/CJK/code), multi-model cost & context gauges, and Smart Context Compactor (`devanvil tokens`).
- **API Studio & Webhook Upgrades**: Auth Helper Bar (Bearer / API Key / Basic), persistent local request history, Export Mocks JSON, and 1-click **Replay -> API Studio** from captured Webhooks and OpenAPI endpoints.
- **Pipeline Starter Recipes**: 4 instant one-click recipes for common encoding, redaction, and conversion chains.
- **Benchmarking & Deployment**: Reproducible `npm run bench` suite (`scripts/bench.mjs`), hardened `docker-compose.yml` (`read_only`, `cap_drop: ALL`), Retina vector UI showcase (`docs/preview-studio.svg`), Architecture SVG, Roadmap & Community Launch Kit.

### Performance & Security Improvements
- **In-memory static asset cache** with SHA-256 `ETag` (`304 Not Modified`) and pre-compressed Gzip transfer.
- **Pre-compiled `node:vm` `Script`** for Regex Lab (~4x lower per-call overhead with identical 250ms timeout isolation).
- **Common prefix/suffix trimming** in LCS `diffText` (1,500-line localized diffs complete in ~260 µs).
- **Jump-optimized Cron scheduler** (sparse leap-day cron runs in ~87 µs).
- **Slowloris hardening**: `headersTimeout`, `requestTimeout`, `keepAliveTimeout`, and `maxHeadersCount` enforced on `http.Server`.
- **Strict runtime type guards** on all `/api/*` payloads returning clean `400 Bad Request` on malformed field types.
- **Dogfood ReDoS test**: Automated test verifies every built-in secret detector regex is ReDoS-safe; test suite expanded to **29/29 passing tests**.

## [1.0.0] - 2026-11-28

### Added
- Initial release with 10 local-first zero-dependency developer studios, CLI, TypeScript SDK, SSRF/DNS-pinning proxy, Live Mock & SSE Webhook server, strict CSP, prototype-pollution defenses, and multi-stage Dockerfile.

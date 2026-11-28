# Changelog

All notable changes to **DevAnvil** are documented in this file.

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

# Changelog

All notable changes to **DevAnvil** are documented in this file.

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

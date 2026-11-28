# Changelog

All notable changes to **DevAnvil** are documented in this file.

## [1.0.0] - 2026-11-28

### Added
- **Zero-dependency core architecture** built purely on Node.js 20+ stdlib & strict TypeScript.
- **10 Built-in Local Web Studios** with Obsidian Forge dark & Atelier light themes and `⌘K` Spotlight Command Palette:
  - CORS-Free API Studio with DNS/TTFB/Total timings, cURL import & cURL/Fetch/Python/Go codegen.
  - Live Dynamic Mock API Server (`/mock/*`) with `:param` matching, latency simulation & template variables.
  - Real-Time SSE Webhook Inspector (`/hook/:channel`) with live event streaming.
  - JWT Studio supporting decode, automated security audits, HS256/384/512 + RS256/ES256 sign/verify & RSA/EC keypair generation.
  - Crypto, Encoding & IDs Studio (AES-256-GCM + scrypt, SHA/BLAKE2b/HMAC, CSPRNG Password entropy meter, RFC 9562 UUIDv7, UUIDv4, ULID, NanoID, API Keys, 10-codec encoder/decoder).
  - Data Studio (JSON ↔ YAML ↔ TOML ↔ CSV ↔ URL Query ↔ TypeScript Interfaces ↔ JSON Schema, JSONPath, SQL Formatter).
  - Diff Studio (LCS line-by-line diff + Semantic JSON structural diff).
  - Visual Regex & ReDoS Lab (match highlighting, AST token explanation, static ReDoS risk detector, `node:vm` timeout sandbox).
  - Composable Pipeline Lab ("Recipes") with 30 chainable operations and step-by-step trace.
  - Cron & Timestamp Studio + IPv4 CIDR Calculator, interactive Linux `chmod` matrix, WCAG 2.1 Color Contrast Checker & HTTP Status Reference.
- **First-Class CLI (`devanvil`)** with `stdin` piping and TypeScript SDK exports.
- **Hardened Security Layer**: SSRF/DNS-pinning guard, cross-origin redirect credential stripping, strict CSP, prototype-pollution-free parsers, zip-bomb caps, path-traversal + symlink containment, and 25 automated tests across unit, security, server, SSE & CLI suites.
- **Hardened multi-stage Dockerfile** running non-root with `HEALTHCHECK`.

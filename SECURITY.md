# Security Policy

DevAnvil is designed from day one for developers handling sensitive payloads (JWTs, API keys, `.env` files, OpenAPI specs, webhooks, encrypted configs) locally.

## Supported Versions

| Version   | Supported |
| --------- | --------- |
| `>= 2.1.2` | Yes (current hardened release) |
| `<= 2.1.1` | Deprecated — please upgrade to `v2.1.2+` for HTTP env isolation, DNS-rebinding Host guard, optional token auth & audit fixes |

## Authentication & Exposure Model

DevAnvil is a **single-user local developer workbench** by default:

- **Loopback default (`127.0.0.1`)**: `devanvil serve` binds strictly to `127.0.0.1`. Any local process on your machine can access the loopback port unless `--auth-token` is enabled.
- **Non-loopback binding (`--host 0.0.0.0` / LAN / Docker)**:
  - **Do not** expose an unauthenticated DevAnvil instance to a shared LAN or the public internet. Capabilities such as `PUT /api/plugins/:id/source`, `POST /api/plugins/:id/run`, `/api/workspace`, and `/api/proxy` are intended for the workstation owner.
  - When running via Docker, bind the published port strictly to loopback on the host (`docker run -p 127.0.0.1:4321:4321 ...`) **or** require authentication with `-e DEVANVIL_AUTH_TOKEN=<strong-random-token>`.
  - You can also run `devanvil serve --auth-token auto` to auto-generate a 192-bit random bearer token at startup. When enabled, all `/api/*` endpoints (except `GET /api/health`) and `POST /mcp` enforce constant-time validation of `Authorization: Bearer <token>` or `X-DevAnvil-Token: <token>`.

## Threat Model & Built-in Defenses

1. **Zero Runtime Dependencies**: `package.json` ships with `"dependencies": {}`. All networking, cryptography, compression, and sandboxing rely strictly on audited Node.js 20+ core modules.
2. **Host Environment Variable Isolation on HTTP Routes**:
   - `{{env.VAR}}` interpolation against the server's `process.env` is **disabled by default** on all HTTP routes (`/api/proxy`, `/api/proxy/sse`, `/api/proxy/ws`, `/api/graphql`, `/api/load-test`, `/api/workspace/run`) so no browser tab or API caller can read host credentials (`AWS_SECRET_ACCESS_KEY`, `GITHUB_TOKEN`, etc.).
   - Workspace environment variables and gitignored `devanvil.local.json` overrides continue to work normally.
   - To explicitly opt in on trusted machines, pass `--allow-process-env` or scope specific keys via `--env-allow KEY1,KEY2` (`DEVANVIL_ENV_ALLOW=KEY1,KEY2`). The local CLI `devanvil run` retains `process.env` access.
3. **DNS-Rebinding & Cross-Origin Defense (`/api/*` & `/mcp`)**:
   - On loopback binds (`127.0.0.1`, `localhost`, `::1`), all `/api/*` and `/mcp` routes enforce a strict `Host` header allowlist (`127.0.0.1`, `localhost`, `::1`, plus any host explicitly passed via `--allow-host`), blocking DNS-rebinding attacks even on `GET` endpoints (`/api/workspace`, `/api/plugins/*/source`, `/api/recorder`).
   - All `/api/*` and `/mcp` requests carrying a browser `Origin` header must match the validated `Host` header.
4. **SSRF & Socket IP-Pinning Guard (`/api/proxy`, `/api/graphql`, `/api/load-test`, `/api/tls/inspect-remote`)**:
   - Only `http:` and `https:` schemes are permitted (and `ws:`/`wss:` for WebSocket probe).
   - Embedded URL credentials (`http://user:pass@host`) are rejected.
   - Loopback (`127.0.0.0/8`, `::1`), RFC1918 private subnets, link-local & cloud metadata (`169.254.169.254`), CGNAT (`100.64.0.0/10`), multicast, NAT64 (`64:ff9b::/96`), and IPv4-mapped IPv6 addresses (`::ffff:127.0.0.1`) are blocked unless `--allow-private-proxy` is explicitly passed.
   - DNS lookups occur prior to socket connection and the validated IP is pinned into the request `lookup` callback to eliminate DNS rebinding (TOCTOU).
   - Redirect hops (max 5) re-run full SSRF validation and strip `Authorization`, `Cookie`, and `Proxy-Authorization` headers across origin changes.
   - Request bodies (2 MB), response bodies (5 MB), and timeouts (15s default, 30s max) are strictly bounded.
5. **Slowloris & Malformed Input Protection**:
   - `http.Server` enforces `headersTimeout: 10s`, `requestTimeout: 30s`, `keepAliveTimeout: 5s`, and `maxHeadersCount: 64`.
   - All `/api/*` routes apply runtime type guards so malformed JSON field types return clean `400 Bad Request` responses.
6. **XSS & CSP Hardening**:
   - Strict `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'`.
   - Zero `innerHTML`, `eval`, or external CDN resources across the entire UI.
   - Optional `--deny-iframe` flag emits `X-Frame-Options: DENY` and `frame-ancestors 'none'`.
7. **Path Traversal & Symlink Containment**: Static UI serving rejects raw `..` / `%2e%2e` / `%5c` / null bytes and verifies `realpathSync` containment within the UI directory.
8. **Prototype Pollution & Circular `$ref` Protection**:
   - API/config/header parsers use null-prototype objects and reject `__proto__`, `constructor`, and `prototype`.
   - Data format converters (`convertData`) block `__proto__` while safely preserving legitimate `constructor`/`prototype` own-data keys via `Object.defineProperty`.
   - Recursive OpenAPI `$ref` resolution guards against reference cycles.
9. **ReDoS, Zip-Bomb & Plugin Isolation**:
   - Every built-in secret scanner regex is verified ReDoS-safe in `tests/security.test.ts`.
   - User regex execution runs inside an isolated `node:vm` sandbox with a hard 250ms timeout.
   - Local plugins execute inside a dedicated `worker_threads` + `node:vm` sandbox (`codeGeneration: { strings: false, wasm: false }`, 48 MB heap cap, 500ms timeout).
   - Gzip/deflate decoding enforces `maxOutputLength` (10 MB) to neutralize decompression bombs.
10. **Traffic Recorder Redaction**: Recorded proxy captures truncate both request and response bodies to 128 KB, redact sensitive headers, and scrub matching secrets/credentials inside JSON and text payloads.
11. **Cryptographic Safety**:
    - JWT verification explicitly blocks `alg: "none"`, enforces algorithm allowlists, prevents RSA/EC PEM-key-as-HMAC algorithm confusion, and uses constant-time comparison (`crypto.timingSafeEqual`).
    - AES-256-GCM uses scrypt KDF (`N=16384, r=8, p=1`), fresh 128-bit CSPRNG salt, fresh 96-bit IV, and 128-bit GCM authentication tag.
12. **Bounded In-Memory Stores**: Mock routes (max 100), webhook channels (max 50), webhook events per channel (max 100), recorded captures (max 100), and concurrent SSE listeners (max 50, returning HTTP `503` when full) are strictly capped.

## Reporting a Vulnerability

If you discover a security vulnerability in DevAnvil, **please do not open a public issue**.

Instead:
1. Use GitHub's **Private Vulnerability Reporting** ("Security" tab -> "Report a vulnerability") on `abd77o/devanvil`.
2. Include reproduction steps, impact assessment, and any suggested mitigation.
3. You will receive an acknowledgement within 48 hours and coordinated disclosure credit upon remediation.

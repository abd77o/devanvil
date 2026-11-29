# Security Policy

DevAnvil is designed from day one for developers handling sensitive payloads (JWTs, API keys, `.env` files, OpenAPI specs, webhooks, encrypted configs) locally.

## Supported Versions

| Version   | Supported |
| --------- | --------- |
| `>= 2.1.1` | Yes (current hardened release) |
| `<= 2.1.0` | Deprecated — please upgrade to `v2.1.1+` for SSRF, CSP, sandbox & parser security fixes |

## Threat Model & Built-in Defenses

1. **Zero Runtime Dependencies**: `package.json` ships with `"dependencies": {}`. All networking, cryptography, compression, and sandboxing rely strictly on audited Node.js 20+ core modules.
2. **Local Loopback Binding by Default**: `devanvil serve` binds to `127.0.0.1` unless `--host 0.0.0.0` is explicitly requested.
3. **SSRF & DNS-Rebinding Protection (`/api/proxy`)**:
   - Only `http:` and `https:` schemes are permitted.
   - Embedded URL credentials (`http://user:pass@host`) are rejected.
   - Loopback (`127.0.0.0/8`, `::1`), RFC1918 private subnets, link-local & cloud metadata (`169.254.169.254`), CGNAT (`100.64.0.0/10`), multicast, NAT64 (`64:ff9b::/96`), and IPv4-mapped IPv6 addresses (`::ffff:127.0.0.1`) are blocked unless `--allow-private-proxy` is explicitly passed.
   - DNS lookups occur prior to socket connection and the validated IP is pinned into the request `lookup` callback to eliminate DNS rebinding (TOCTOU).
   - Redirect hops (max 5) re-run full SSRF validation and strip `Authorization`, `Cookie`, and `Proxy-Authorization` headers across origin changes.
   - Request bodies (2 MB), response bodies (5 MB), and timeouts (15s default, 30s max) are strictly bounded.
4. **Slowloris & Malformed Input Protection**:
   - `http.Server` enforces `headersTimeout: 10s`, `requestTimeout: 30s`, `keepAliveTimeout: 5s`, and `maxHeadersCount: 64`.
   - All `/api/*` routes apply runtime type guards so malformed JSON field types return clean `400 Bad Request` responses.
5. **XSS & CSP Hardening**:
   - Strict `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'`.
   - Zero `innerHTML`, `eval`, or external CDN resources across the entire UI.
   - Optional `--deny-iframe` flag emits `X-Frame-Options: DENY` and `frame-ancestors 'none'`.
6. **Cross-Origin Mutation Guard**: All mutating `/api/*` endpoints reject requests carrying mismatched browser `Origin` headers.
7. **Path Traversal & Symlink Containment**: Static UI serving rejects raw `..` / `%2e%2e` / `%5c` / null bytes and verifies `realpathSync` containment within the UI directory.
8. **Prototype Pollution & Circular `$ref` Protection**: JSON, YAML, TOML, CSV, QueryString, JSONPath, `.env`, and OpenAPI parsers use null-prototype objects, reject `__proto__`/`constructor`/`prototype`, and guard recursive OpenAPI `$ref` resolution against cycles.
9. **ReDoS & Zip-Bomb Guards**:
   - Every built-in secret scanner regex is automatically verified ReDoS-safe in `tests/security.test.ts`.
   - User regex execution runs inside a pre-compiled isolated `node:vm` sandbox with a hard 250ms timeout.
   - Gzip/deflate decoding enforces `maxOutputLength` (10 MB) to neutralize decompression bombs.
10. **Cryptographic Safety**:
    - JWT verification explicitly blocks `alg: "none"`, enforces algorithm allowlists, prevents RSA/EC PEM-key-as-HMAC algorithm confusion, and uses constant-time comparison (`crypto.timingSafeEqual`).
    - AES-256-GCM uses scrypt KDF (`N=16384, r=8, p=1`), fresh 128-bit CSPRNG salt, fresh 96-bit IV, and 128-bit GCM authentication tag.
11. **Bounded In-Memory Stores**: Mock routes (max 100), webhook channels (max 50), webhook events per channel (max 100), and concurrent SSE listeners (max 50) are strictly capped to prevent memory exhaustion.

## Reporting a Vulnerability

If you discover a security vulnerability in DevAnvil, **please do not open a public issue**.

Instead:
1. Use GitHub's **Private Vulnerability Reporting** ("Security" tab -> "Report a vulnerability") on `abd77o/devanvil`.
2. Include reproduction steps, impact assessment, and any suggested mitigation.
3. You will receive an acknowledgement within 48 hours and coordinated disclosure credit upon remediation.

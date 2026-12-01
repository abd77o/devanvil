# Contributing to DevAnvil

Thank you for your interest in contributing to **DevAnvil**! Our mission is to build the fastest, safest, zero-dependency offline developer workbench on GitHub.

## Core Design Principles

1. **Zero Runtime Dependencies**: `"dependencies"` in `package.json` must remain `{}`. Leverage Node.js 20+ standard library modules (`node:crypto`, `node:http`, `node:zlib`, `node:vm`, `node:worker_threads`, `node:test`, etc.).
2. **100% Offline & Zero Telemetry**: Never add external CDNs, analytics, third-party fonts, or outbound network calls outside user-initiated network studios (API proxy, GraphQL, WebSocket, Load Tester, remote TLS inspector).
3. **Security-First Engineering**: Every parser, endpoint, and UI panel must resist prototype pollution, XSS (`textContent` / DOM helpers only—no `innerHTML`), ReDoS, SSRF, DNS rebinding, and path traversal.
4. **Strict TypeScript**: Code must pass `npm run typecheck` with `strict: true` and `noUncheckedIndexedAccess: true`.

## Local Development Workflow

```bash
git clone https://github.com/abd77o/devanvil.git
cd devanvil
npm ci
npm test
npm run dev
```

## Project Layout

- `src/cli.ts` & `src/cli/{args,help}.ts` — Unified CLI entrypoint, argument parser & help catalog
- `src/core/*.ts` & `src/core/converters/*.ts` — Pure, zero-dependency domain engines (exported from `src/index.ts`)
- `src/server/app.ts` — HTTP server, security middleware (Host/Origin/Auth/CSP/Slowloris), `/mock`, `/hook`, `/mcp`, static UI
- `src/server/routes/` — Modular API route handlers:
  - `network-routes.ts` — Proxy, SSE, WebSocket, GraphQL, Load Tester, TLS, OpenAPI, Mock & Webhook routes
  - `workspace-routes.ts` — Workspace, Collection Runner, Importers, Recorder & Sandboxed Plugin routes
  - `tools-routes.ts` — Local crypto, data, regex, cron, SQL, log & token studio routes
- `src/server/mcp.ts` — Model Context Protocol (MCP) stdio + Streamable HTTP server (16 tools)
- `src/ui/` — Zero-build vanilla JS/CSS Web Studio UI (Control Center + 18 studios)
- `docs/playground.js` — Standalone offline browser playground for GitHub Pages
- `docs/QUALITY_GATES.md` — Pull-request quality gates, security invariants and definition of done
- `docs/RELEASE.md` — Maintainer release runbook (version sync, npm OIDC/token, GitHub Release, Homebrew)
- `tests/` — Comprehensive `node:test` suites (`core.test.ts`, `security.test.ts`, `server.test.ts`, `v12.test.ts`, `v13.test.ts`, `v20.test.ts`, `v21.test.ts`, `v214.test.ts`, `v215.test.ts`, `audit.test.ts`, `hardening.test.ts`, `ui-contract.test.ts`, `coverage.test.ts`)

## Adding a New Tool Studio

1. **Core Engine**: Add pure, deterministic logic under `src/core/<tool>.ts` and export it from `src/index.ts`.
2. **API Endpoint**: Wire the route inside the appropriate handler under `src/server/routes/` (`network-routes.ts`, `workspace-routes.ts`, or `tools-routes.ts`) with runtime input validation and body caps.
3. **CLI Command**: Expose the engine inside `src/cli.ts` (supporting `stdin` piping and adding it to `printHelp()`).
4. **Web Studio UI**: Register the panel in `src/ui/` using `window.DevAnvil.registerTool({ ... })` and `window.DevAnvil.h(...)` (never `innerHTML` or inline scripts).
5. **Tests**: Add unit tests in `tests/core.test.ts`, adversarial/security tests in `tests/security.test.ts`, HTTP/CLI integration tests in `tests/server.test.ts`, and regression/hardening checks in `tests/audit.test.ts` / `tests/hardening.test.ts`.

## Pull Request Checklist

See [docs/QUALITY_GATES.md](docs/QUALITY_GATES.md) for the full definition of done and release-blocking checks. At minimum:

- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm test` passes with 100% pass rate
- [ ] `node scripts/sync-version.mjs --check` passes with 0 version drift
- [ ] `node dist/cli.js scan . --fail-on-findings --fail-on-incomplete` passes with 0 findings
- [ ] No runtime dependencies added to `package.json`
- [ ] No `innerHTML`, `eval`, or external CDN links introduced in `src/ui/`
- [ ] Documentation / `README.md` / `SECURITY.md` / `docs/API_REFERENCE.md` updated if adding user-facing or security-relevant capabilities

Maintainers cutting a release should follow [docs/RELEASE.md](docs/RELEASE.md).

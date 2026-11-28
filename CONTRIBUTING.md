# Contributing to DevAnvil

Thank you for your interest in contributing to **DevAnvil**! Our mission is to build the fastest, safest, zero-dependency offline developer workbench on GitHub.

## Core Design Principles

1. **Zero Runtime Dependencies**: `"dependencies"` in `package.json` must remain `{}`. Leverage Node.js 20+ standard library modules (`node:crypto`, `node:http`, `node:zlib`, `node:vm`, `node:test`, etc.).
2. **100% Offline & Zero Telemetry**: Never add external CDNs, analytics, third-party fonts, or outbound network calls outside the user-initiated API Studio proxy.
3. **Security-First Engineering**: Every parser, endpoint, and UI panel must resist prototype pollution, XSS (`textContent` / DOM helpers only—no `innerHTML`), ReDoS, SSRF, and path traversal.
4. **Strict TypeScript**: Code must pass `npm run typecheck` with `strict: true` and `noUncheckedIndexedAccess: true`.

## Local Development Workflow

```bash
git clone https://github.com/abd77o/devanvil.git
cd devanvil
npm install
npm test
npm run dev
```

## Adding a New Tool Studio

1. **Core Engine**: Add pure, deterministic logic under `src/core/<tool>.ts` and export it from `src/index.ts`.
2. **API Endpoint**: Wire the route inside `src/server/app.ts` with proper input validation and body caps.
3. **CLI Command**: Expose the engine inside `src/cli.ts` (supporting `stdin` piping where appropriate).
4. **Web Studio UI**: Register the panel using `window.DevAnvil.registerTool({ ... })` using `window.DevAnvil.h(...)` (never `innerHTML` or inline scripts).
5. **Tests**: Add unit tests in `tests/core.test.ts`, adversarial/edge-case tests in `tests/security.test.ts`, and HTTP/CLI integration coverage in `tests/server.test.ts`.

## Pull Request Checklist

- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm test` passes with 100% pass rate
- [ ] No runtime dependencies added to `package.json`
- [ ] No `innerHTML`, `eval`, or external CDN links introduced in `src/ui/`
- [ ] Documentation / README updated if adding user-facing capabilities

# DevAnvil Quality Gates & Definition of Done

DevAnvil ships as a local-first, zero-runtime-dependency developer platform. Every change must preserve that promise: **no supply-chain drift, no telemetry, no network egress outside user-initiated studios, and no security regression**.

## Pull request quality gates

A change is ready to merge only when all of the following are true:

1. **Zero runtime dependencies**
   - `package.json` keeps `"dependencies": {}`.
   - New functionality uses Node.js 20+ built-ins only.

2. **Strict type safety**
   - `npm run typecheck` passes with `strict: true` and `noUncheckedIndexedAccess: true`.

3. **Full regression suite**
   - `npm test` passes with **111/111** tests (or the documented current count after a deliberate test-suite update).
   - UI contract test still registers **Control Center + all 18 Studios** and finds no unsafe DOM sinks.

4. **Version consistency**
   - `node scripts/sync-version.mjs --check` reports every pinned release reference synchronized.
   - User-facing versions, badges, screenshots, Action pins, Homebrew formula template and docs are updated together.

5. **Security scan is clean**
   - `node dist/cli.js scan . --fail-on-findings --fail-on-incomplete` exits successfully.
   - No committed credentials, private keys, tokens or generated secret fixtures outside intentionally redacted examples.

6. **No unsafe UI patterns**
   - No `innerHTML`, `eval`, inline scripts, external CDNs or telemetry beacons in `src/ui/`.
   - Interactive UI work remains keyboard accessible and keeps `:focus-visible` styling.

7. **Docs and threat model stay honest**
   - User-facing behavior, CLI commands, HTTP routes, MCP tools and security boundaries are documented.
   - `SECURITY.md`, `docs/API_REFERENCE.md`, `README.md`, `CHANGELOG.md` and `docs/ROADMAP.md` are updated when relevant.

## Definition of done for a new Studio or MCP tool

- [ ] Pure deterministic engine implemented under `src/core/` with input validation and depth/size caps.
- [ ] HTTP route added under `src/server/routes/` with body limits, Host/Origin protections and sanitized errors.
- [ ] CLI command wired in `src/cli.ts` with stdin piping and `--help` coverage.
- [ ] Web Studio panel registered through `window.DevAnvil.registerTool(...)` using safe DOM helpers only.
- [ ] MCP tool exposed and documented when applicable (stdio + Streamable HTTP).
- [ ] Adversarial tests added: malformed input, prototype pollution, path traversal/SSRF where relevant, oversized payloads, and regression fixtures.
- [ ] Documentation and examples updated; screenshot only if the UI changes materially.

## Release-blocking checks

Before tagging a release:

```bash
npm ci
npm run typecheck
npm test
node scripts/sync-version.mjs --check
node dist/cli.js scan . --fail-on-findings --fail-on-incomplete
git status --porcelain   # must be empty except intentional release artifacts
```

A release is not complete until all distribution channels that are expected for that release are verified: npm package, GitHub Release assets + SHA-256, GHCR image, Homebrew formula (or an explicit note that tap update was skipped), GitHub Pages demo and docs version references.

## Security invariants that must never regress

- Local-first/offline operation and zero telemetry.
- SSRF guards: private/loopback/metadata/CGNAT/NAT64 ranges blocked for network studios and proxying.
- Host/Origin/DNS-rebinding protections for local HTTP routes and MCP HTTP endpoints.
- Strict CSP and no unsafe DOM injection in the UI.
- Worker+VM plugin isolation with no `process`, `require`, filesystem or network access unless explicitly granted by the product contract.
- Secret scanning stays fail-closed on incomplete scans when `--fail-on-incomplete` is set.

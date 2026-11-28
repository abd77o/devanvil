# DevAnvil Community Launch Kit

Ready-to-use launch templates for sharing **DevAnvil** with the developer community (Hacker News, Reddit, X/Twitter, Dev.to, and npm).

---

## 1. Before You Launch (5-Minute Checklist)
1. **Enable GitHub Actions CI**: Copy `docs/github-actions-ci.yml` to `.github/workflows/ci.yml` via GitHub's web UI so green CI checks appear on every commit & PR.
2. **Publish to npm** (unlocks instant `npx devanvil`):
   ```bash
   npm login
   npm publish
   ```
3. **Record a 20-second screen capture** showing: `⌘K` jump -> OpenAPI YAML -> "Mount All -> Live Mock" -> Secret Scanner 1-click Redact -> Live SSE Webhook capture. Embed the `.gif`/`.mp4` right below the banner in `README.md`.

---

## 2. Hacker News (`Show HN`)

**Title:**
> Show HN: DevAnvil – Zero-dependency offline developer studio (OpenAPI-to-Mock, SSE Webhooks, Secret Guard, CLI)

**Maker Comment:**
> Hi HN! I built DevAnvil because I kept opening 12 sketchy ad-filled web tools every day to decode JWTs, convert YAML/JSON, debug regexes, redact secrets before pasting logs into LLMs, and spin up quick API mocks.
>
> Existing open-source collections are mostly static frontend pages—they can't bypass CORS, can't run a real Mock API server, can't catch live webhooks over SSE, and can't be piped in the CLI.
>
> So I engineered DevAnvil with **0 runtime npm dependencies** (`"dependencies": {}`), purely on Node.js 20+ built-ins (`node:http`, `node:crypto`, `node:zlib`, `node:vm`, `node:test`):
> - **OpenAPI 3.x / Swagger -> Live Mock Server** in one click or `devanvil openapi spec.yaml --serve`
> - **CORS-free API Studio** + live **SSE Webhook Catcher** with 1-click replay
> - **Offline Secret Scanner & 1-Click Redactor** (18 provider rules + Shannon entropy) + `.env` drift validator
> - **LLM Token & Context Budget Estimator** + Context Compactor
> - **JWT Sign/Verify (HS/RS/ES)**, **AES-256-GCM**, **Regex + ReDoS VM timeout sandbox**, **Semantic JSON Diff**, **31-op Composable Pipelines**, **Cron/CIDR/Chmod/WCAG**
>
> Security was a first-class constraint: SSRF + DNS-pinning guard on the proxy, strict `script-src 'self'` CSP (zero `innerHTML`, zero CDNs), null-prototype parsers against prototype pollution, Slowloris timeouts, and a dedicated adversarial test suite (`tests/security.test.ts`).
>
> Repo: https://github.com/abd77o/devanvil — would love your feedback, security critiques, and ideas for v1.2!

---

## 3. Reddit (`r/selfhosted`, `r/programming`, `r/node`, `r/webdev`)

**Title:**
> I built DevAnvil: a 100% offline, zero-runtime-dependency developer studio & CLI (OpenAPI->Mock, Live SSE Webhooks, Secret Redactor, JWT, Regex/ReDoS, LLM Token Studio)

**Highlights to include:**
- Runs with `docker compose up -d` (`read_only: true`, `cap_drop: ALL`, ~45MB RAM) or bare Node 20+.
- Zero telemetry, zero cloud login, zero external CDNs.
- Highlight the measured `npm run bench` numbers (280k UUIDv7/s, 54k secret scans/s, 42k JWT verifies/s, 11k OpenAPI parses/s).

---

## 4. X / Twitter Launch Thread (4 Posts)

**Post 1:**
> Stop pasting JWTs, `.env` files, and API keys into random websites.
>
> Meet **DevAnvil v1.1** — an open-source, 100% offline developer studio + CLI with **ZERO runtime npm dependencies**.
>
> 13 studios in one local binary. MIT licensed.
> https://github.com/abd77o/devanvil

**Post 2:**
> My favorite feature: **1-command OpenAPI -> Live Mock Server**.
>
> `devanvil openapi api.yaml --serve`
>
> Parses OpenAPI 3.x / Swagger YAML or JSON, resolves `$ref` schemas, synthesizes realistic JSON + `{{param.id}}` templates, and mounts every endpoint live at `/mock/*` in <1ms.

**Post 3:**
> Before pasting logs or configs into Slack or an LLM, drop them into **Secret & `.env` Guard**:
> - Scans 18 provider patterns + Shannon entropy locally (54k scans/sec)
> - 1-click redacts every secret to `[REDACTED:...]`
> - Works as a CI gate: `devanvil scan .env`

**Post 4:**
> Security-first by default:
> - `dependencies: {}` (0 runtime supply-chain risk)
> - SSRF + DNS-pinning proxy guard
> - Strict CSP & zero `innerHTML`
> - ReDoS static analyzer + 250ms `node:vm` timeout
> - 29 automated unit, adversarial security, SSE & CLI tests
>
> Star & try it: https://github.com/abd77o/devanvil

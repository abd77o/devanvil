# DevAnvil Architecture

<div align="center">
  <img src="architecture.png" alt="DevAnvil Clean 4-Layer Architecture" width="100%" />
</div>

DevAnvil is structured into four strictly separated layers so every engine powers the **Web Studio**, **Pipeable CLI**, and **TypeScript ESM SDK** from one single source of truth.

## Layer Breakdown

1. **Core Engines (`src/core/`)** — Pure, deterministic, zero-dependency TypeScript modules (`security`, `openapi`, `secrets`, `jwt`, `crypto`, `encoding`, `converters`, `diff`, `regex`, `cron`, `network`, `curl`, `pipeline`, `llm-tokens`).
2. **Local Server Runtime (`src/server/`)** — Built purely on `node:http` & `node:https`:
   - `app.ts`: API router with runtime type validation, Origin Guard, Slowloris timeouts, and in-memory ETag + Gzip static asset cache.
   - `http-proxy.ts`: CORS-free request studio with SSRF IP/DNS validation, IP socket pinning, redirect re-validation, and cross-origin credential stripping.
   - `mock-store.ts`: Dynamic `/mock/*` route store supporting Express-style `:param` matching, template interpolation, latency simulation, and OpenAPI bulk mounting.
   - `webhook-store.ts`: Bounded ring-buffer event store with real-time Server-Sent Events (`/api/webhooks/:channel/stream`).
3. **Web Studio (`src/ui/`)** — Vanilla zero-CDN SPA using strict DOM helpers (`DevAnvil.h`) and `textContent` exclusively, ensuring 100% compliance with `Content-Security-Policy: script-src 'self'`.
4. **CLI (`src/cli.ts`)** — Zero-dependency argument parser with `stdin` piping and CI exit codes (`scan`, `env`, `jwt verify`, `openapi --serve`).

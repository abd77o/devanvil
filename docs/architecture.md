# DevAnvil Architecture

DevAnvil is structured into four cleanly separated layers so every capability can be used via the **Web Studio**, **Terminal CLI**, or **Programmatic TypeScript SDK** without duplicating business logic.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          User Interfaces                                │
│   ┌───────────────────────────────┐   ┌─────────────────────────────┐   │
│   │  Local Web Studio (src/ui/)   │   │  Pipeable CLI (src/cli.ts)  │   │
│   │  Zero-CDN · Strict CSP · ⌘K   │   │  stdin/stdout · JSON/ANSI   │   │
│   └───────────────┬───────────────┘   └──────────────┬──────────────┘   │
└───────────────────┼──────────────────────────────────┼──────────────────┘
                    │ HTTP / SSE (relative URLs)       │ Direct calls
                    ▼                                  │
┌─────────────────────────────────────────┐            │
│    HTTP / Mock / SSE Server             │            │
│    src/server/                          │            │
│    ├─ app.ts (Router, CSP, OriginGuard) │            │
│    ├─ http-proxy.ts (SSRF + DNS pin)    │            │
│    ├─ mock-store.ts (/mock/* engine)    │            │
│    └─ webhook-store.ts (/hook/* + SSE)  │            │
└───────────────────┬─────────────────────┘            │
                    │                                  │
                    ▼                                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│               Pure Zero-Dependency Core Engines (src/core/)             │
│  security · jwt · crypto · encoding · converters · diff · regex · cron  │
│                    network · curl · pipeline                            │
└─────────────────────────────────────────────────────────────────────────┘
```

## Key Engineering Decisions

- **Zero Runtime Dependencies**: All cryptography (`node:crypto`), networking (`node:http`, `node:https`, `node:dns/promises`), compression (`node:zlib`), regex timeout isolation (`node:vm`), and tests (`node:test`) rely exclusively on Node.js 20+ built-ins.
- **Relative UI Requests**: The Web Studio exclusively calls relative paths (`/api/*`, `/mock/*`, `/hook/*`), allowing seamless deployment on `127.0.0.1`, Docker containers, SSH port forwards, or reverse proxies without CORS or hardcoded host issues.
- **Bounded Memory**: Dynamic runtime stores (mocks, webhook ring buffers, SSE connections) enforce strict upper bounds to prevent unbounded memory growth during long-running local sessions.

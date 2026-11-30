import { DEVANVIL_VERSION } from '../core/version.js';
import { c } from './args.js';

export function printHelp(): void {
  console.log(`
${c.bold(c.amber('DevAnvil'))} ${c.dim(`v${DEVANVIL_VERSION}`)} — Local-first, zero-dependency developer workbench & CLI

${c.bold('USAGE')}
  devanvil [command] [options]

${c.bold('COMMANDS')}
  ${c.cyan('serve')}                         Launch Local Dev Studio Web App, Mock & Webhook Server
    --port, -p <port>           Port to listen on (default: 4321)
    --host, -H <host>           Bind host (default: 127.0.0.1; use 0.0.0.0 for Docker/LAN)
    --workspace, -w <file>      Persist collections, environments & mocks in Git-friendly JSON
    --plugins-dir <dir>         Custom directory for sandboxed JS plugins
    --auth-token <tok|auto>     Require Bearer / X-DevAnvil-Token on /api/* and POST /mcp
    --allow-host <h1,h2>        Additional Host header(s) allowed by DNS-rebinding guard
    --allow-private-proxy       Allow API Studio proxy to target localhost/private IPs
    --allow-process-env         Expose host process.env to HTTP {{env.*}} interpolation (off by default)
    --env-allow <K1,K2>         Restrict HTTP {{env.*}} interpolation to listed env variable names
    --deny-iframe               Send X-Frame-Options: DENY & frame-ancestors 'none'
    --verbose                   Log HTTP requests & server errors to stderr

  ${c.cyan('mcp')}                           Start local MCP Server over stdio (Claude Code / Cursor / Windsurf)
  ${c.cyan('run')} <workspace.json>          Run API Collection with chaining, assertions & JUnit XML (--env, --junit)
  ${c.cyan('load')} <url>                    Concurrent HTTP load benchmark (-c, -n, --header "K: V", --max-p95)
  ${c.cyan('drift')} <spec> <M> <path> <res> Verify HTTP response JSON against OpenAPI 3.x schema (--status)
  ${c.cyan('pkce')} [--endpoint <url>]       Generate OAuth 2.1 PKCE (S256) verifier/challenge & authorize URL
  ${c.cyan('proto')} <hex|base64> [--schema] Decode raw Protobuf wire-format payload with optional .proto schema
  ${c.cyan('explain')} [plan.json]           Analyze PostgreSQL EXPLAIN JSON or SQLite query plan for bottlenecks
  ${c.cyan('logs')} [logfile]                Analyze NDJSON/server logs (error fingerprinting, P95 latency, secrets)
  ${c.cyan('plugins')} <list|scaffold|run>   Manage & run Worker+VM sandboxed local plugins (~/.devanvil/plugins)
  ${c.cyan('tls')} <host[:port]|cert.pem>    Inspect live TLS certificate chain or local PEM certificates
  ${c.cyan('openapi')} <specFile> [--serve]  Parse OpenAPI 3.x/Swagger & optionally boot live Mock Server!
  ${c.cyan('import')} <postman|har|http> <f> Convert Postman v2.1, HAR 1.2, or .http into DevAnvil JSON
  ${c.cyan('scan')} [file|dir|text]          Scan file, stdin, OR full directory for leaked secrets
    --staged                    Scan only git staged files (pre-commit gate)
    --fail-on-incomplete        Fail closed (exit 1) if any file/dir is skipped (oversized/unreadable/limit)
    --redact                    Output safe redacted text (for file/stdin)
    --sarif                     Output SARIF 2.1.0 JSON for GitHub Code Scanning
  ${c.cyan('env')} <file> [--example f]      Validate .env file syntax, duplicates & .env.example drift
  ${c.cyan('tokens')} [file|text] [--compact] Estimate LLM tokens & cost across Claude/GPT/Gemini/Llama
  ${c.cyan('jwt')} <decode|sign|verify>      Inspect, audit, sign, or verify JWT tokens (HS/RS/ES 256/384/512)
  ${c.cyan('convert')} --from <f> --to <t>   Convert JSON/YAML/TOML/XML/CSV/Query -> JSON/YAML/TOML/XML/CSV/TS/Schema
  ${c.cyan('hash')} <algo> [text]            Compute md5/sha1/sha256/sha384/sha512/blake2b512/blake2s256 (--secret)
  ${c.cyan('aes')} <encrypt|decrypt>         Authenticated AES-256-GCM encryption (--key <passphrase>)
  ${c.cyan('encode')} <codec> [text]         Encode (base64, base64url, hex, url, html, gzip-base64, ...)
  ${c.cyan('decode')} <codec> [text]         Decode using any supported codec
  ${c.cyan('id')} [uuidv7|uuidv4|ulid|nanoid|apikey] [--count N]
  ${c.cyan('password')} [--length 24] [--count 1] [--no-symbols]
  ${c.cyan('cron')} "<expr>" [--next 5]      Describe cron expression & compute upcoming UTC runs
  ${c.cyan('time')} [now|epoch|iso]          Inspect/convert timestamps across formats
  ${c.cyan('cidr')} <ip/prefix>              IPv4 CIDR subnet & binary calculator
  ${c.cyan('chmod')} <755|rwxr-xr-x>         Linux permission converter
  ${c.cyan('contrast')} <fgHex> <bgHex>      WCAG 2.1 AA/AAA color contrast checker
  ${c.cyan('diff')} <fileA> <fileB> [--json] Line diff or semantic JSON structural diff
  ${c.cyan('regex')} <pattern> <text>        Safe timeout-guarded regex test + ReDoS analysis
  ${c.cyan('sql')} [query]                   Format SQL query
  ${c.cyan('curl')} "<curl cmd>"             Parse cURL & generate Fetch/Python/Go snippets
  ${c.cyan('pipe')} <op1,op2,...> [input]    Run a composable transformation pipeline

${c.bold('EXAMPLES')}
  devanvil serve --port 4321 --workspace ./devanvil.json
  devanvil mcp
  devanvil run devanvil.json --env Staging --junit report.xml
  devanvil load https://httpbin.org/get -c 10 -n 50 --max-p95 250
  devanvil drift openapi.yaml GET /pets/42 response.json --status 200
  devanvil pkce --endpoint https://auth.example.com/authorize --client-id my-app
  devanvil proto 089601120774657374696e67
  devanvil explain query-plan.json
  cat app.log | devanvil logs
  devanvil plugins scaffold my-formatter
  devanvil tls example.com
  devanvil scan --staged --sarif
  devanvil openapi petstore.yaml --serve --port 4321
  devanvil id uuidv7 --count 5
`);
}

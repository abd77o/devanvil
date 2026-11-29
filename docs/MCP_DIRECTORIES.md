# Submitting DevAnvil to MCP Server Directories

DevAnvil ships with a **zero-dependency, 100% offline Model Context Protocol (MCP) server** exposing **16 developer & security tools** over both:
- **`stdio`**: `npx -y devanvil mcp` (or `devanvil mcp`)
- **Streamable HTTP**: `POST http://127.0.0.1:4321/mcp` (when running `devanvil serve`)

Use the verified metadata snippets below to list DevAnvil on major MCP registries.

---

## Quick Metadata Card

- **Name**: `DevAnvil`
- **Repository**: `https://github.com/abd77o/devanvil`
- **npm Package**: `https://www.npmjs.com/package/devanvil`
- **Live Browser Demo**: `https://abd77o.github.io/devanvil/`
- **License**: `MIT`
- **Runtime Dependencies**: `0` (Node.js 20+ built-ins only)
- **Transports**: `stdio` (`devanvil mcp`), `Streamable HTTP` (`POST /mcp`)
- **Category**: Developer Tools · Security & Secret Scanning · API Testing · OpenAPI · Databases · Observability

### One-Line Tagline
> Zero-dependency, 100% offline Developer Workbench & 16-tool MCP Server (Secret/SARIF Scanner, OpenAPI-to-Mock & Contract Drift, JWT Audit, ReDoS-safe Regex, SQL EXPLAIN, Log Fingerprinting, Protobuf Wire Decoder & Data/XML Converter).

---

## 1. Awesome MCP Servers (PR Entry)

Repositories:
- `punkpeye/awesome-mcp-servers`
- `modelcontextprotocol/servers` (Community Servers list)

Ready-to-paste Markdown bullet (under **Developer Tools**):
```markdown
- [abd77o/devanvil](https://github.com/abd77o/devanvil) 📇 🏠 - Zero-dependency, 100% offline developer platform exposing 16 MCP tools over stdio & Streamable HTTP: repo secret/SARIF scanner, `.env` drift guard, OpenAPI-to-Mock & contract drift detector, JWT audit, sandboxed ReDoS regex lab, SQL EXPLAIN analyzer, log fingerprinter, Protobuf wire decoder, TLS cert inspector, LLM token/cost estimator, and JSON/YAML/TOML/CSV/XML converter.
```

---

## 2. Smithery / Glama / PulseMCP Submission Fields

- **Install Command (Claude Code)**:
  ```bash
  claude mcp add devanvil -- npx -y devanvil mcp
  ```
- **JSON Config (Claude Desktop / Cursor / Windsurf)**:
  ```json
  {
    "mcpServers": {
      "devanvil": {
        "command": "npx",
        "args": ["-y", "devanvil", "mcp"]
      }
    }
  }
  ```
- **Streamable HTTP Endpoint (local server mode)**:
  ```bash
  npx -y devanvil serve
  # Endpoint: http://127.0.0.1:4321/mcp
  ```
- **16 Included Offline Tools**:
  1. `devanvil_scan_secrets`
  2. `devanvil_scan_directory` (`.gitignore`-aware + SARIF 2.1.0)
  3. `devanvil_check_env`
  4. `devanvil_openapi_to_mocks`
  5. `devanvil_jwt_audit`
  6. `devanvil_regex_test` (250ms isolated VM)
  7. `devanvil_convert_data` (JSON / YAML / TOML / CSV / XML / Query / TS / JSON Schema)
  8. `devanvil_semantic_diff`
  9. `devanvil_llm_tokens`
  10. `devanvil_generate_id`
  11. `devanvil_cron_explain`
  12. `devanvil_inspect_cert`
  13. `devanvil_explain_sql`
  14. `devanvil_analyze_logs`
  15. `devanvil_check_contract_drift`
  16. `devanvil_decode_protobuf`

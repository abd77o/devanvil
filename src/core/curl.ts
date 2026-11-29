import { isDangerousKey } from './security.js';

export interface ParsedHttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

function tokenizeShellArgs(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  const normalized = command.replace(/\\\r?\n/g, ' ').trim();

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (inSingle) {
      if (ch === "'") inSingle = false;
      else current += ch;
    } else if (inDouble) {
      if (ch === '"') inDouble = false;
      else if (ch === '\\' && i + 1 < normalized.length) {
        current += normalized[i + 1]!;
        i++;
      } else {
        current += ch;
      }
    } else {
      if (ch === "'") inSingle = true;
      else if (ch === '"') inDouble = true;
      else if (ch === '\\' && i + 1 < normalized.length) {
        current += normalized[i + 1]!;
        i++;
      } else if (/\s/.test(ch)) {
        if (current) {
          tokens.push(current);
          current = '';
        }
      } else {
        current += ch;
      }
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

/**
 * Parses a pasted cURL command into structured HTTP request parameters.
 */
export function parseCurlCommand(curlCmd: string): ParsedHttpRequest {
  const args = tokenizeShellArgs(curlCmd);
  if (args.length === 0) throw new Error('Empty cURL command');
  let i = args[0] === 'curl' ? 1 : 0;

  let method = '';
  let url = '';
  const headers: Record<string, string> = {};
  const bodyParts: string[] = [];

  while (i < args.length) {
    const arg = args[i]!;
    if (arg === '-X' || arg === '--request') {
      method = (args[++i] ?? 'GET').toUpperCase();
    } else if (arg === '-H' || arg === '--header') {
      const hdr = args[++i] ?? '';
      const idx = hdr.indexOf(':');
      if (idx > 0) {
        const key = hdr.slice(0, idx).trim();
        if (key && !isDangerousKey(key)) {
          headers[key] = hdr.slice(idx + 1).trim();
        }
      }
    } else if (arg === '-d' || arg === '--data' || arg === '--data-raw' || arg === '--data-binary') {
      bodyParts.push(args[++i] ?? '');
    } else if (arg === '-u' || arg === '--user') {
      const creds = args[++i] ?? '';
      headers['Authorization'] = `Basic ${Buffer.from(creds, 'utf8').toString('base64')}`;
    } else if (arg === '-A' || arg === '--user-agent') {
      headers['User-Agent'] = args[++i] ?? '';
    } else if (arg === '--url') {
      url = args[++i] ?? '';
    } else if (!arg.startsWith('-') && !url && /^https?:\/\//i.test(arg)) {
      url = arg;
    } else if (!arg.startsWith('-') && !url) {
      url = arg;
    }
    i++;
  }

  if (!url) throw new Error('Could not find URL in cURL command');
  const body = bodyParts.join('&');
  if (!method) method = body ? 'POST' : 'GET';

  return { method, url, headers, body };
}

function escapeSingleQuote(s: string): string {
  return s.replace(/'/g, `'\\''`);
}

export interface CodeSnippets {
  curl: string;
  fetch: string;
  python: string;
  go: string;
}

export function generateCodeSnippets(req: ParsedHttpRequest): CodeSnippets {
  const method = (req.method || 'GET').toUpperCase();
  const url = req.url.trim();
  const headers = req.headers ?? {};
  const body = req.body ?? '';
  const headerEntries = Object.entries(headers).filter(([k]) => k.trim().length > 0);

  // cURL
  const curlLines = [`curl -X ${method} '${escapeSingleQuote(url)}'`];
  for (const [k, v] of headerEntries) {
    curlLines.push(`  -H '${escapeSingleQuote(`${k}: ${v}`)}'`);
  }
  if (body && method !== 'GET' && method !== 'HEAD') {
    curlLines.push(`  --data-raw '${escapeSingleQuote(body)}'`);
  }
  const curl = curlLines.join(' \\\n');

  // JavaScript fetch
  const fetchOpts: Record<string, unknown> = { method };
  if (headerEntries.length > 0) fetchOpts.headers = Object.fromEntries(headerEntries);
  if (body && method !== 'GET' && method !== 'HEAD') fetchOpts.body = body;
  const fetchSnippet = `const response = await fetch(${JSON.stringify(url)}, ${JSON.stringify(fetchOpts, null, 2)});\nconst data = await response.text();\nconsole.log(response.status, data);`;

  // Python requests
  const pyLines = ['import requests', ''];
  pyLines.push(`url = ${JSON.stringify(url)}`);
  if (headerEntries.length > 0) {
    pyLines.push(`headers = ${JSON.stringify(Object.fromEntries(headerEntries), null, 2)}`);
  }
  if (body && method !== 'GET' && method !== 'HEAD') {
    pyLines.push(`payload = ${JSON.stringify(body)}`);
  }
  const pyArgs = ['url'];
  if (headerEntries.length > 0) pyArgs.push('headers=headers');
  if (body && method !== 'GET' && method !== 'HEAD') pyArgs.push('data=payload');
  pyArgs.push('timeout=15');
  pyLines.push(`resp = requests.request(${JSON.stringify(method)}, ${pyArgs.join(', ')})`);
  pyLines.push('print(resp.status_code, resp.text)');
  const python = pyLines.join('\n');

  // Go net/http
  const goHasBody = Boolean(body && method !== 'GET' && method !== 'HEAD');
  const goLines = [
    'package main',
    '',
    'import (',
    '\t"fmt"',
    '\t"io"',
    '\t"net/http"',
    ...(goHasBody ? ['\t"strings"'] : []),
    ')',
    '',
    'func main() {',
    goHasBody
      ? `\treq, _ := http.NewRequest(${JSON.stringify(method)}, ${JSON.stringify(url)}, strings.NewReader(${JSON.stringify(body)}))`
      : `\treq, _ := http.NewRequest(${JSON.stringify(method)}, ${JSON.stringify(url)}, nil)`,
    ...headerEntries.map(([k, v]) => `\treq.Header.Set(${JSON.stringify(k)}, ${JSON.stringify(v)})`),
    '\tresp, err := http.DefaultClient.Do(req)',
    '\tif err != nil { panic(err) }',
    '\tdefer resp.Body.Close()',
    '\tdata, _ := io.ReadAll(resp.Body)',
    '\tfmt.Println(resp.StatusCode, string(data))',
    '}',
  ];

  return { curl, fetch: fetchSnippet, python, go: goLines.join('\n') };
}

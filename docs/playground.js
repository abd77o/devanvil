'use strict';

(() => {
  // ─── DOM & Utility Helpers (Zero innerHTML) ─────────────────────────────────
  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' && ('value' in el)) el.value = String(v);
      else if (k === 'checked' && ('checked' in el)) el.checked = Boolean(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat(Infinity)) {
      if (c === undefined || c === null || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }

  function toast(msg, type = 'ok') {
    const stack = document.getElementById('toastStack');
    const item = h('div', { class: `toast ${type}` }, msg);
    stack.appendChild(item);
    setTimeout(() => item.remove(), 3000);
  }

  async function copyText(text, label = 'Copied to clipboard') {
    try {
      await navigator.clipboard.writeText(String(text));
      toast(label, 'ok');
    } catch {
      toast('Clipboard permission unavailable', 'err');
    }
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  function bytesToB64Url(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function b64UrlToBytes(str) {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // ─── Core Client-Side Engines ───────────────────────────────────────────────

  function shannonEntropy(str) {
    if (!str) return 0;
    const freq = new Map();
    for (const ch of str) freq.set(ch, (freq.get(ch) || 0) + 1);
    let ent = 0;
    for (const c of freq.values()) {
      const p = c / str.length;
      ent -= p * Math.log2(p);
    }
    return Math.round(ent * 100) / 100;
  }

  const SECRET_RULES = [
    { id: 'GITHUB_PAT', name: 'GitHub Personal Access Token', severity: 'critical', re: /\bghp_[A-Za-z0-9]{30,64}\b/g },
    { id: 'GITHUB_FINE_GRAINED', name: 'GitHub Fine-Grained PAT', severity: 'critical', re: /\bgithub_pat_[A-Za-z0-9_]{30,120}\b/g },
    { id: 'GITHUB_OAUTH', name: 'GitHub OAuth / App Token', severity: 'critical', re: /\bgh[ousr]_[A-Za-z0-9]{30,64}\b/g },
    { id: 'AWS_ACCESS_KEY', name: 'AWS Access Key ID', severity: 'critical', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
    { id: 'OPENAI_KEY', name: 'OpenAI API Key', severity: 'critical', re: /\bsk-(?:proj-|live-|svcacct-)?[A-Za-z0-9_-]{24,120}\b/g },
    { id: 'ANTHROPIC_KEY', name: 'Anthropic API Key', severity: 'critical', re: /\bsk-ant-[A-Za-z0-9_-]{24,140}\b/g },
    { id: 'GOOGLE_API_KEY', name: 'Google Cloud / Gemini API Key', severity: 'high', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
    { id: 'STRIPE_SECRET', name: 'Stripe Secret / Restricted Key', severity: 'critical', re: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{20,99}\b/g },
    { id: 'SLACK_TOKEN', name: 'Slack API Token', severity: 'critical', re: /\bxox[baprs]-[0-9A-Za-z-]{16,80}\b/g },
    { id: 'SLACK_WEBHOOK', name: 'Slack Incoming Webhook URL', severity: 'high', re: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{6,}\/B[A-Z0-9]{6,}\/[A-Za-z0-9]{16,}/g },
    { id: 'DISCORD_WEBHOOK', name: 'Discord Webhook URL', severity: 'high', re: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{30,90}/g },
    { id: 'SENDGRID_KEY', name: 'SendGrid API Key', severity: 'critical', re: /\bSG\.[A-Za-z0-9_-]{16,32}\.[A-Za-z0-9_-]{32,64}\b/g },
    { id: 'NPM_TOKEN', name: 'npm Access Token', severity: 'critical', re: /\bnpm_[A-Za-z0-9]{30,64}\b/g },
    { id: 'PYPI_TOKEN', name: 'PyPI API Token', severity: 'critical', re: /\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{30,180}\b/g },
    { id: 'PRIVATE_KEY_PEM', name: 'Private Cryptographic Key (PEM)', severity: 'critical', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g },
    { id: 'DB_URI_CREDS', name: 'Database Connection String with Password', severity: 'critical', re: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?):\/\/[^\s:/@]{1,64}:[^\s/@]{4,128}@[^\s/]+/g },
    { id: 'JWT_TOKEN', name: 'JSON Web Token (JWT)', severity: 'medium', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}\b/g },
  ];

  function scanSecretsLocal(input, checkEntropy = true) {
    const findings = [];
    const seen = new Set();
    const lineStarts = [0];
    for (let i = 0; i < input.length; i++) if (input[i] === '\n') lineStarts.push(i + 1);
    function loc(idx) {
      let lo = 0, hi = lineStarts.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lineStarts[mid] <= idx) lo = mid + 1;
        else hi = mid - 1;
      }
      return { line: hi + 1, col: idx - lineStarts[hi] + 1 };
    }
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(input)) !== null) {
        const val = m[0];
        const key = `${m.index}:${m.index + val.length}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const pos = loc(m.index);
        findings.push({
          ruleId: rule.id,
          name: rule.name,
          severity: rule.severity,
          line: pos.line,
          col: pos.col,
          start: m.index,
          end: m.index + val.length,
          masked: val.length > 10 ? `${val.slice(0, 4)}…${val.slice(-4)}` : '••••',
          entropy: shannonEntropy(val),
        });
      }
    }
    if (checkEntropy) {
      const assignRe = /\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|AUTH)[A-Z0-9_]*)\s*[:=]\s*["']?([^\s"';,#]{16,128})["']?/gi;
      let m;
      while ((m = assignRe.exec(input)) !== null) {
        const val = m[2];
        const start = m.index + m[0].indexOf(val);
        const end = start + val.length;
        if (findings.some((f) => start < f.end && end > f.start)) continue;
        const ent = shannonEntropy(val);
        if (ent >= 3.8 && !/^(?:changeme|example|placeholder|your_)/i.test(val)) {
          const pos = loc(start);
          findings.push({
            ruleId: 'HIGH_ENTROPY_SECRET',
            name: `High-Entropy Assignment (${m[1]})`,
            severity: 'high',
            line: pos.line,
            col: pos.col,
            start,
            end,
            masked: `${val.slice(0, 4)}…${val.slice(-4)}`,
            entropy: ent,
          });
        }
      }
    }
    findings.sort((a, b) => a.start - b.start);
    let redacted = '';
    let cursor = 0;
    for (const f of findings) {
      if (f.start < cursor) continue;
      redacted += input.slice(cursor, f.start) + `[REDACTED:${f.ruleId}]`;
      cursor = f.end;
    }
    redacted += input.slice(cursor);
    return { clean: findings.length === 0, findings, redactedText: redacted };
  }

  function analyzeEnvLocal(envText, exampleText) {
    const parseEnv = (txt) => {
      const map = new Map();
      const issues = [];
      const lines = txt.split(/\r?\n/);
      lines.forEach((raw, idx) => {
        const line = raw.trim();
        if (!line || line.startsWith('#')) return;
        const eq = line.indexOf('=');
        if (eq === -1) {
          issues.push({ severity: 'error', line: idx + 1, message: `Missing '=' assignment: ${line.slice(0, 32)}` });
          return;
        }
        const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
        const val = line.slice(eq + 1).trim();
        if (map.has(key)) issues.push({ severity: 'warning', line: idx + 1, message: `Duplicate key "${key}" overwrites previous value` });
        if (val && !/^["']/.test(val) && /\s/.test(val)) {
          issues.push({ severity: 'warning', line: idx + 1, message: `Unquoted whitespace in "${key}" — wrap value in quotes` });
        }
        map.set(key, val);
      });
      return { map, issues };
    };
    const target = parseEnv(envText);
    const missing = [];
    const extra = [];
    if (exampleText.trim()) {
      const ex = parseEnv(exampleText);
      for (const k of ex.map.keys()) {
        if (!target.map.has(k)) {
          missing.push(k);
          target.issues.push({ severity: 'error', line: 0, message: `Missing required key from .env.example: ${k}` });
        }
      }
      for (const k of target.map.keys()) if (!ex.map.has(k)) extra.push(k);
    }
    return { valuesCount: target.map.size, missing, extra, issues: target.issues };
  }

  // Lightweight YAML / JSON parser for OpenAPI specs in browser
  function parseMiniYamlOrJson(raw) {
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('Spec input is empty');
    if (trimmed.startsWith('{')) return JSON.parse(trimmed);
    const lines = trimmed.split(/\r?\n/);
    const root = Object.create(null);
    const stack = [{ indent: -1, obj: root }];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const indent = line.match(/^\s*/)[0].length;
      const content = line.trim();
      while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
      const parent = stack[stack.length - 1].obj;
      const colon = content.indexOf(':');
      if (colon === -1) continue;
      let key = content.slice(0, colon).trim();
      if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const rest = content.slice(colon + 1).trim();
      if (!rest) {
        const child = Object.create(null);
        parent[key] = child;
        stack.push({ indent, obj: child });
      } else {
        let val = rest;
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
        else if (val === 'true') val = true;
        else if (val === 'false') val = false;
        else if (/^-?\d+(?:\.\d+)?$/.test(val)) val = Number(val);
        parent[key] = val;
      }
    }
    return root;
  }

  function synthesizeOpenApi(raw) {
    const doc = parseMiniYamlOrJson(raw);
    const info = doc.info || {};
    const paths = doc.paths || {};
    const schemas = (doc.components && doc.components.schemas) || doc.definitions || {};
    const endpoints = [];

    function synthSchema(schema, propName = '', seen = new Set()) {
      if (!schema || typeof schema !== 'object') return { ok: true };
      if (typeof schema.$ref === 'string') {
        if (seen.has(schema.$ref)) return { $circularRef: schema.$ref };
        const name = schema.$ref.split('/').pop();
        const next = new Set(seen);
        next.add(schema.$ref);
        return schemas[name] ? synthSchema(schemas[name], propName, next) : { ref: name };
      }
      if (schema.example !== undefined) return schema.example;
      if (schema.type === 'array') return [synthSchema(schema.items || { type: 'string' }, propName, seen)];
      if (schema.type === 'object' || schema.properties) {
        const out = {};
        for (const [k, v] of Object.entries(schema.properties || {})) {
          out[k] = synthSchema(v, k, seen);
        }
        return out;
      }
      if (schema.type === 'integer' || schema.type === 'number') return propName.toLowerCase().includes('price') ? 29.99 : 42;
      if (schema.type === 'boolean') return true;
      const fmt = String(schema.format || '').toLowerCase();
      if (fmt === 'email' || propName.toLowerCase().includes('email')) return 'ada@devanvil.local';
      if (fmt === 'uuid') return '{{uuid}}';
      if (fmt === 'date-time') return '{{timestamp}}';
      if (/id$/i.test(propName)) return `{{param.${propName}}}`;
      if (propName.toLowerCase().includes('name')) return 'Ada Lovelace';
      return `sample_${propName || 'value'}`;
    }

    const methods = ['get', 'post', 'put', 'patch', 'delete'];
    for (const [rawPath, pathObj] of Object.entries(paths)) {
      if (!pathObj || typeof pathObj !== 'object') continue;
      const mockPath = rawPath.replace(/\{([^}]+)\}/g, ':$1');
      for (const m of methods) {
        const op = pathObj[m];
        if (!op) continue;
        const responses = op.responses || {};
        const statusStr = Object.keys(responses).find((k) => /^2\d\d$/.test(k)) || Object.keys(responses)[0] || '200';
        const respObj = responses[statusStr] || {};
        const schema = (respObj.content && respObj.content['application/json'] && respObj.content['application/json'].schema) || respObj.schema;
        const sample = schema ? synthSchema(schema) : { status: 'ok', endpoint: mockPath, timestamp: '{{timestamp}}' };
        endpoints.push({
          method: m.toUpperCase(),
          openApiPath: rawPath,
          mockPath,
          status: Number(statusStr) || 200,
          summary: op.summary || `${m.toUpperCase()} ${rawPath}`,
          sample,
          curl: `curl -X ${m.toUpperCase()} "http://127.0.0.1:4321/mock${mockPath.replace(/:([A-Za-z0-9_]+)/g, '42')}"`,
        });
      }
    }
    return {
      title: info.title || 'Untitled API',
      version: info.version || '1.0.0',
      endpoints,
    };
  }

  function analyzeLlmLocal(text) {
    const bytes = encoder.encode(text).length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text ? text.split(/\r?\n/).length : 0;
    let ascii = 0, codePunct = 0, nonLatin = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp < 128) {
        ascii++;
        if ('{}[]();:=<>+-*/\\|`~@#$%^&'.includes(ch)) codePunct++;
      } else nonLatin++;
    }
    const baseTokens = Math.ceil(ascii / 3.9 + codePunct * 0.45 + nonLatin * 1.35);
    const codeDensity = text.length && codePunct / text.length > 0.08 ? 'code-heavy' : nonLatin > ascii * 0.2 ? 'multilingual' : 'prose';
    const models = [
      { model: 'Claude Sonnet 4', provider: 'Anthropic', mult: 1.04, ctx: 200000, price1M: 3.0 },
      { model: 'Claude Opus 4', provider: 'Anthropic', mult: 1.04, ctx: 200000, price1M: 15.0 },
      { model: 'GPT-4.1', provider: 'OpenAI', mult: 0.98, ctx: 1000000, price1M: 2.0 },
      { model: 'GPT-4o', provider: 'OpenAI', mult: 0.98, ctx: 128000, price1M: 2.5 },
      { model: 'Gemini 2.5 Pro', provider: 'Google', mult: 1.0, ctx: 1000000, price1M: 1.25 },
      { model: 'Llama 3.3 70B', provider: 'Meta (Local)', mult: 1.06, ctx: 128000, price1M: 0.0 },
    ].map((m) => {
      const est = Math.round(baseTokens * m.mult);
      return {
        ...m,
        estimatedTokens: est,
        usagePct: Math.round((est / m.ctx) * 10000) / 100,
        cost1k: (est / 1_000_000) * m.price1M * 1000,
      };
    });
    return { characters: text.length, bytes, words, lines, baseTokens, codeDensity, models };
  }

  function compactTextLocal(text, stripComments, minifyJson) {
    const before = analyzeLlmLocal(text).baseTokens;
    let out = text.replace(/\r\n/g, '\n');
    if (minifyJson) {
      try {
        out = JSON.stringify(JSON.parse(out));
      } catch { /* fallback to whitespace compaction */ }
    }
    if (stripComments) {
      out = out.split('\n').filter((l) => !/^\s*(?:\/\/|#(?!!))/.test(l)).join('\n');
    }
    out = out.split('\n').map((l) => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const after = analyzeLlmLocal(out).baseTokens;
    const saved = Math.max(0, before - after);
    return { compacted: out, tokensSaved: saved, savingsPct: before ? Math.round((saved / before) * 100) : 0 };
  }

  function generateUuidV7() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const ms = BigInt(Date.now());
    bytes[0] = Number((ms >> 40n) & 0xffn);
    bytes[1] = Number((ms >> 32n) & 0xffn);
    bytes[2] = Number((ms >> 24n) & 0xffn);
    bytes[3] = Number((ms >> 16n) & 0xffn);
    bytes[4] = Number((ms >> 8n) & 0xffn);
    bytes[5] = Number(ms & 0xffn);
    bytes[6] = (bytes[6] & 0x0f) | 0x70;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytesToHex(bytes);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function generateUlid() {
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    let t = Date.now();
    let timeStr = '';
    for (let i = 0; i < 10; i++) {
      timeStr = alphabet[t % 32] + timeStr;
      t = Math.floor(t / 32);
    }
    const rnd = new Uint8Array(16);
    crypto.getRandomValues(rnd);
    let rStr = '';
    for (let i = 0; i < 16; i++) rStr += alphabet[rnd[i] & 31];
    return timeStr + rStr;
  }

  function generateNanoId(len = 21) {
    const alpha = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-';
    const rnd = new Uint8Array(len);
    crypto.getRandomValues(rnd);
    return Array.from(rnd, (b) => alpha[b & 63]).join('');
  }

  function jsonToYaml(val, indent = 0) {
    const pad = '  '.repeat(indent);
    if (val === null) return 'null';
    if (typeof val === 'boolean' || typeof val === 'number') return String(val);
    if (typeof val === 'string') return /[:#\n"'{}\[\]]/.test(val) || !val ? JSON.stringify(val) : val;
    if (Array.isArray(val)) {
      if (!val.length) return '[]';
      return val.map((item) => (typeof item === 'object' && item !== null ? `${pad}- ${jsonToYaml(item, indent + 1).trimStart()}` : `${pad}- ${jsonToYaml(item, indent + 1)}`)).join('\n');
    }
    const entries = Object.entries(val);
    if (!entries.length) return '{}';
    return entries.map(([k, v]) => (typeof v === 'object' && v !== null ? `${pad}${k}:\n${jsonToYaml(v, indent + 1)}` : `${pad}${k}: ${jsonToYaml(v, indent)}`)).join('\n');
  }

  function jsonToTs(obj, name = 'Root') {
    const lines = [];
    const seen = new Set();
    function infer(v, iface) {
      if (v === null) return 'null';
      if (Array.isArray(v)) return v.length ? `${infer(v[0], iface + 'Item')}[]` : 'unknown[]';
      if (typeof v === 'object') {
        const cleanName = iface.replace(/[^A-Za-z0-9_]/g, '') || 'Item';
        if (!seen.has(cleanName)) {
          seen.add(cleanName);
          const props = Object.entries(v).map(([k, val]) => `  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${infer(val, k[0].toUpperCase() + k.slice(1))};`);
          lines.push(`export interface ${cleanName} {\n${props.join('\n')}\n}`);
        }
        return cleanName;
      }
      return typeof v;
    }
    infer(obj, name);
    return lines.reverse().join('\n\n');
  }

  function semanticJsonDiff(a, b, path = '$') {
    const changes = [];
    if (a === b) return changes;
    if (typeof a !== typeof b || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
      changes.push({ type: 'changed', path, before: a, after: b });
      return changes;
    }
    if (Array.isArray(a)) {
      const max = Math.max(a.length, b.length);
      for (let i = 0; i < max; i++) {
        if (i >= a.length) changes.push({ type: 'added', path: `${path}[${i}]`, after: b[i] });
        else if (i >= b.length) changes.push({ type: 'removed', path: `${path}[${i}]`, before: a[i] });
        else changes.push(...semanticJsonDiff(a[i], b[i], `${path}[${i}]`));
      }
      return changes;
    }
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const inA = Object.prototype.hasOwnProperty.call(a, k);
      const inB = Object.prototype.hasOwnProperty.call(b, k);
      if (!inA) changes.push({ type: 'added', path: `${path}.${k}`, after: b[k] });
      else if (!inB) changes.push({ type: 'removed', path: `${path}.${k}`, before: a[k] });
      else changes.push(...semanticJsonDiff(a[k], b[k], `${path}.${k}`));
    }
    return changes;
  }

  function analyzeReDoSLocal(pattern) {
    const warnings = [];
    if (/\([^)]*[+*][^)]*\)[+*{]/.test(pattern)) warnings.push('Nested quantifier detected (e.g. (a+)+) — exponential backtracking risk!');
    if (/\([^|)]*\|[^)]*\)[+*{]/.test(pattern)) warnings.push('Quantified alternation group detected — verify branches are disjoint.');
    if (/\.\*.*\.\*/.test(pattern)) warnings.push('Multiple greedy .* wildcards can trigger quadratic scanning.');
    return { risk: warnings.length >= 1 && warnings[0].includes('Nested') ? 'high' : warnings.length ? 'medium' : 'safe', warnings };
  }

  function calcCidr(cidrStr) {
    const m = cidrStr.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
    if (!m) throw new Error('Expected IPv4 CIDR like 10.20.0.0/24');
    const octets = m.slice(1, 5).map(Number);
    const prefix = Number(m[5]);
    if (octets.some((o) => o > 255) || prefix > 32) throw new Error('Invalid IPv4 octet or prefix');
    const ipInt = (((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3]) >>> 0;
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    const network = (ipInt & mask) >>> 0;
    const broadcast = (network | (~mask >>> 0)) >>> 0;
    const fmt = (n) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
    const total = Math.pow(2, 32 - prefix);
    return {
      network: fmt(network),
      broadcast: fmt(broadcast),
      netmask: fmt(mask),
      firstHost: prefix >= 31 ? fmt(network) : fmt((network + 1) >>> 0),
      lastHost: prefix >= 31 ? fmt(broadcast) : fmt((broadcast - 1) >>> 0),
      usableHosts: prefix >= 31 ? total : Math.max(0, total - 2),
    };
  }

  // ─── Tool Registry ──────────────────────────────────────────────────────────
  const tools = [
    {
      id: 'openapi-mock',
      group: 'Highlight Studios',
      icon: '📜',
      name: 'OpenAPI -> Mock',
      subtitle: 'Paste OpenAPI 3.x / Swagger (YAML or JSON) -> synthesize realistic mock routes & cURL',
      keywords: ['openapi', 'swagger', 'mock', 'yaml', 'api'],
      render(root) {
        const sample = `openapi: 3.0.3
info:
  title: Acme Billing API
  version: 2.1.0
paths:
  /customers/{customerId}:
    get:
      summary: Fetch customer profile
      responses:
        "200":
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Customer"
  /invoices:
    post:
      summary: Create invoice
      responses:
        "201":
          content:
            application/json:
              schema:
                type: object
                properties:
                  invoiceId:
                    type: string
                    format: uuid
                  amount:
                    type: number
components:
  schemas:
    Customer:
      type: object
      properties:
        customerId:
          type: string
        name:
          type: string
        email:
          type: string
          format: email
        active:
          type: boolean`;
        const specIn = h('textarea', { rows: 18, value: sample });
        const summaryBadges = h('div', { class: 'row' });
        const outList = h('div', { class: 'stack' });

        function run() {
          try {
            const parsed = synthesizeOpenApi(specIn.value);
            summaryBadges.textContent = '';
            summaryBadges.appendChild(h('span', { class: 'badge badge-info' }, `${parsed.title} v${parsed.version}`));
            summaryBadges.appendChild(h('span', { class: 'badge badge-ok' }, `${parsed.endpoints.length} mock routes synthesized`));
            outList.textContent = '';
            for (const ep of parsed.endpoints) {
              outList.appendChild(
                h(
                  'div',
                  { class: 'list-item' },
                  h(
                    'div',
                    { class: 'row-between' },
                    h('div', { class: 'row' }, h('span', { class: 'badge badge-warn' }, ep.method), h('strong', { class: 'mono' }, `/mock${ep.mockPath}`), h('span', { class: 'badge badge-ok' }, String(ep.status))),
                    h('button', { class: 'btn btn-xs', type: 'button', onClick: () => copyText(ep.curl, 'Copied cURL') }, 'Copy cURL'),
                  ),
                  h('div', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, ep.summary),
                  h('pre', { class: 'code-box' }, JSON.stringify(ep.sample, null, 2)),
                ),
              );
            }
          } catch (err) {
            toast(err.message, 'err');
          }
        }

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h(
              'div',
              { class: 'card' },
              h(
                'div',
                { class: 'row-between' },
                h('h2', { class: 'card-title' }, 'OpenAPI 3.0 / Swagger Spec'),
                h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: run }, 'Synthesize Mocks'),
              ),
              specIn,
              h('div', { class: 'finding info' }, 'Tip: Run locally with "devanvil openapi spec.yaml --serve" to serve every route live on http://127.0.0.1:4321/mock/*'),
            ),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Synthesized Live Mock Routes'), summaryBadges, outList),
          ),
        );
        run();
      },
    },
    {
      id: 'secret-guard',
      group: 'Highlight Studios',
      icon: '🛡',
      name: 'Secret & .env Guard',
      subtitle: '100% browser-side leaked-key scanner (12+ providers + entropy), 1-click redactor & .env diff',
      keywords: ['secret', 'env', 'redact', 'leak', 'security', 'key'],
      render(root) {
        const demoLog = [
          '# Safe synthetic fixture assembled at runtime — nothing leaves your browser',
          // devanvil-ignore-next-line (intentional synthetic demo fixture for Playground Secret Guard)
          'DATABASE_URL=postgres://admin:SuperSecretPass99@db.internal:5432/prod',
          `AWS_ACCESS_KEY_ID=${['AKIA', 'IOSFODNN7EXAMPLE'].join('')}`,
          `STRIPE_SECRET=${['sk', 'live', '51DemoFixtureExample0000000000'].join('_')}`,
          'APP_ENV=production',
        ].join('\n');
        const scanIn = h('textarea', { rows: 8, value: demoLog });
        const entChk = h('input', { type: 'checkbox', checked: true });
        const badges = h('div', { class: 'row' });
        const findingsEl = h('div', { class: 'stack' });
        const redactedEl = h('pre', { class: 'code-box' }, '');

        function runScan() {
          const res = scanSecretsLocal(scanIn.value, entChk.checked);
          badges.textContent = '';
          badges.appendChild(h('span', { class: `badge ${res.clean ? 'badge-ok' : 'badge-err'}` }, res.clean ? 'CLEAN — 0 leaks found' : `${res.findings.length} leak(s) detected`));
          findingsEl.textContent = '';
          if (res.clean) {
            findingsEl.appendChild(h('div', { class: 'finding pass' }, 'No API keys, DB passwords, or high-entropy secrets detected.'));
          } else {
            for (const f of res.findings) {
              findingsEl.appendChild(
                h(
                  'div',
                  { class: `finding ${f.severity === 'critical' ? 'critical' : 'warning'}` },
                  h('span', { class: 'mono', style: { fontWeight: '700' } }, `L${f.line}:${f.col}`),
                  h('span', { class: 'badge badge-subtle' }, f.ruleId),
                  h('span', {}, `${f.name} (${f.masked} · H=${f.entropy})`),
                ),
              );
            }
          }
          redactedEl.textContent = res.redactedText;
        }

        const envTarget = h('textarea', { rows: 5, value: 'PORT=4321\nAPP_NAME=My Local App\nPORT=8080' });
        const envExample = h('textarea', { rows: 5, value: 'PORT=4321\nJWT_SECRET=changeme\nDATABASE_URL=postgres://localhost/db' });
        const envOut = h('div', { class: 'stack' });
        function runEnv() {
          const res = analyzeEnvLocal(envTarget.value, envExample.value);
          envOut.textContent = '';
          envOut.appendChild(
            h(
              'div',
              { class: 'row' },
              h('span', { class: 'badge badge-subtle' }, `${res.valuesCount} keys`),
              h('span', { class: `badge ${res.missing.length ? 'badge-err' : 'badge-ok'}` }, `${res.missing.length} missing`),
              h('span', { class: 'badge badge-info' }, `${res.extra.length} extra`),
            ),
          );
          for (const iss of res.issues) {
            envOut.appendChild(h('div', { class: `finding ${iss.severity === 'error' ? 'critical' : 'warning'}` }, `${iss.line ? `L${iss.line}: ` : ''}${iss.message}`));
          }
          if (!res.issues.length) envOut.appendChild(h('div', { class: 'finding pass' }, '.env matches .env.example cleanly!'));
        }

        root.appendChild(
          h(
            'div',
            { class: 'stack' },
            h(
              'div',
              { class: 'grid-2' },
              h(
                'div',
                { class: 'card' },
                h(
                  'div',
                  { class: 'row-between' },
                  h('h2', { class: 'card-title' }, 'Paste Code, Logs or Config'),
                  h('div', { class: 'row' }, h('label', { class: 'row', style: { fontSize: '12px' } }, entChk, 'Entropy'), h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: runScan }, 'Scan & Redact')),
                ),
                scanIn,
                badges,
                findingsEl,
              ),
              h(
                'div',
                { class: 'card' },
                h(
                  'div',
                  { class: 'row-between' },
                  h('h2', { class: 'card-title' }, 'Safe Redacted Output (Ready for Slack / LLM)'),
                  h('button', { class: 'btn btn-sm', type: 'button', onClick: () => copyText(redactedEl.textContent, 'Copied redacted text') }, 'Copy Redacted'),
                ),
                redactedEl,
              ),
            ),
            h(
              'div',
              { class: 'card' },
              h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, '.env Validator & .env.example Drift Checker'), h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: runEnv }, 'Compare .env')),
              h('div', { class: 'grid-2' }, h('div', {}, h('label', { class: 'field-label' }, '.env'), envTarget), h('div', {}, h('label', { class: 'field-label' }, '.env.example'), envExample)),
              envOut,
            ),
          ),
        );
        runScan();
        runEnv();
      },
    },
    {
      id: 'llm-tokens',
      group: 'Highlight Studios',
      icon: '🧠',
      name: 'LLM Token Studio',
      subtitle: 'Offline BPE-calibrated tokenizer (EN / AR / Code), cost estimator & Smart Context Compactor',
      keywords: ['llm', 'token', 'cost', 'claude', 'gpt', 'gemini', 'prompt', 'compact'],
      render(root) {
        const promptIn = h('textarea', {
          rows: 9,
          value: `// System prompt + code sample\nexport async function verifySession(token: string) {\n  // Check signature offline\n  return fetch('/api/jwt/verify', { method: 'POST', body: JSON.stringify({ token }) });\n}\n\n\n// مرحبا بك في DevAnvil v1.1`,
        });
        const stripChk = h('input', { type: 'checkbox', checked: true });
        const statsEl = h('div', { class: 'kv-grid' });
        const modelsEl = h('div', { class: 'stack' });
        const compactOut = h('pre', { class: 'code-box' }, '');
        const saveBadge = h('span', { class: 'badge badge-subtle' }, '—');

        function run() {
          const res = analyzeLlmLocal(promptIn.value);
          statsEl.textContent = '';
          for (const [k, v] of [
            ['Est. Tokens', res.baseTokens.toLocaleString()],
            ['Characters', res.characters.toLocaleString()],
            ['UTF-8 Bytes', res.bytes.toLocaleString()],
            ['Density', res.codeDensity],
          ]) {
            statsEl.appendChild(h('div', { class: 'stat-tile' }, h('div', { class: 'stat-label' }, k), h('div', { class: 'stat-val' }, v)));
          }
          modelsEl.textContent = '';
          for (const m of res.models) {
            modelsEl.appendChild(
              h(
                'div',
                { class: 'list-item' },
                h(
                  'div',
                  { class: 'row-between' },
                  h('div', { class: 'row' }, h('strong', {}, m.model), h('span', { class: 'badge badge-subtle' }, m.provider)),
                  h('div', { class: 'row' }, h('span', { class: 'badge badge-info' }, `~${m.estimatedTokens} tok`), h('span', { class: 'badge badge-ok' }, `$${m.cost1k.toFixed(4)} / 1k`)),
                ),
                h('div', { class: 'meter-track' }, h('div', { class: 'meter-fill', style: { width: `${Math.min(100, Math.max(1, m.usagePct))}%` } })),
              ),
            );
          }
          const comp = compactTextLocal(promptIn.value, stripChk.checked, false);
          compactOut.textContent = comp.compacted;
          saveBadge.textContent = `Saved ${comp.tokensSaved} tokens (${comp.savingsPct}%)`;
          saveBadge.className = `badge ${comp.tokensSaved > 0 ? 'badge-ok' : 'badge-subtle'}`;
        }

        promptIn.addEventListener('input', run);
        stripChk.addEventListener('change', run);

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h(
              'div',
              { class: 'card' },
              h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Prompt / Context Input'), h('label', { class: 'row', style: { fontSize: '12px' } }, stripChk, 'Strip comments')),
              promptIn,
              statsEl,
              h('div', { class: 'row-between' }, h('strong', {}, 'Compacted Context'), saveBadge, h('button', { class: 'btn btn-xs', type: 'button', onClick: () => copyText(compactOut.textContent) }, 'Copy')),
              compactOut,
            ),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Model Cost & Context Window Estimates'), modelsEl),
          ),
        );
        run();
      },
    },
    {
      id: 'jwt-studio',
      group: 'Security & Crypto',
      icon: '🔐',
      name: 'JWT Studio (WebCrypto)',
      subtitle: 'Decode, Security Audit & real WebCrypto HS256 Sign / Verify 100% in browser',
      keywords: ['jwt', 'token', 'hs256', 'auth', 'decode', 'sign', 'verify'],
      render(root) {
        const tokenIn = h('textarea', { rows: 4, value: '' });
        const secretIn = h('input', { type: 'text', value: 'devanvil-demo-secret-key' });
        const payloadIn = h('textarea', { rows: 5, value: JSON.stringify({ sub: 'usr_42', role: 'admin', iss: 'devanvil' }, null, 2) });
        const auditBox = h('div', { class: 'stack' });
        const decodedBox = h('pre', { class: 'code-box' }, '');
        const verifyBadge = h('span', { class: 'badge badge-subtle' }, 'Not verified');

        async function signHs256() {
          try {
            const payload = JSON.parse(payloadIn.value);
            if (!payload.iat) payload.iat = Math.floor(Date.now() / 1000);
            if (!payload.exp) payload.exp = payload.iat + 3600;
            const headB64 = bytesToB64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
            const payB64 = bytesToB64Url(encoder.encode(JSON.stringify(payload)));
            const key = await crypto.subtle.importKey('raw', encoder.encode(secretIn.value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
            const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(`${headB64}.${payB64}`)));
            tokenIn.value = `${headB64}.${payB64}.${bytesToB64Url(sig)}`;
            await inspect();
          } catch (err) {
            toast(err.message, 'err');
          }
        }

        async function inspect() {
          const parts = tokenIn.value.trim().split('.');
          if (parts.length !== 3) {
            decodedBox.textContent = 'Enter a 3-part JWT (header.payload.signature)';
            return;
          }
          try {
            const header = JSON.parse(decoder.decode(b64UrlToBytes(parts[0])));
            const payload = JSON.parse(decoder.decode(b64UrlToBytes(parts[1])));
            decodedBox.textContent = JSON.stringify({ header, payload }, null, 2);
            auditBox.textContent = '';
            const now = Math.floor(Date.now() / 1000);
            if (String(header.alg).toLowerCase() === 'none') auditBox.appendChild(h('div', { class: 'finding critical' }, 'CRITICAL: alg="none" disables signature verification!'));
            if (!payload.exp) auditBox.appendChild(h('div', { class: 'finding warning' }, 'WARNING: Missing "exp" claim — token never expires.'));
            else if (payload.exp < now) auditBox.appendChild(h('div', { class: 'finding critical' }, 'EXPIRED: Token expiration timestamp has passed.'));
            else auditBox.appendChild(h('div', { class: 'finding pass' }, `PASS: Token valid for ${payload.exp - now}s using ${header.alg}`));

            // Verify HS256
            if (header.alg === 'HS256' && secretIn.value) {
              const key = await crypto.subtle.importKey('raw', encoder.encode(secretIn.value), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
              const ok = await crypto.subtle.verify('HMAC', key, b64UrlToBytes(parts[2]), encoder.encode(`${parts[0]}.${parts[1]}`));
              verifyBadge.textContent = ok ? 'HS256 Signature VALID' : 'Signature INVALID';
              verifyBadge.className = `badge ${ok ? 'badge-ok' : 'badge-err'}`;
            }
          } catch (err) {
            decodedBox.textContent = `Decode error: ${err.message}`;
          }
        }

        tokenIn.addEventListener('input', inspect);
        secretIn.addEventListener('input', inspect);

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h(
              'div',
              { class: 'card' },
              h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'JWT Token'), verifyBadge),
              tokenIn,
              h('label', { class: 'field-label' }, 'HMAC Secret (HS256)'),
              secretIn,
              h('label', { class: 'field-label' }, 'Sign New Payload (JSON)'),
              payloadIn,
              h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: signHs256 }, 'Sign Fresh HS256 JWT'),
            ),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Security Audit & Decoded Claims'), auditBox, decodedBox),
          ),
        );
        signHs256();
      },
    },
    {
      id: 'crypto-ids',
      group: 'Security & Crypto',
      icon: '🔑',
      name: 'Crypto, IDs & Codecs',
      subtitle: 'RFC 9562 UUIDv7, ULID, NanoID, WebCrypto SHA-256/512, Password Studio & Base64/Hex/URL',
      keywords: ['uuid', 'uuidv7', 'ulid', 'nanoid', 'sha256', 'password', 'base64', 'hash'],
      render(root) {
        const idOut = h('pre', { class: 'code-box' }, '');
        function genIds(type) {
          const list = [];
          for (let i = 0; i < 8; i++) {
            if (type === 'uuidv7') list.push(generateUuidV7());
            else if (type === 'uuidv4') list.push(crypto.randomUUID());
            else if (type === 'ulid') list.push(generateUlid());
            else list.push(generateNanoId(21));
          }
          idOut.textContent = list.join('\n');
        }

        const hashIn = h('textarea', { rows: 3, value: 'DevAnvil — zero runtime dependencies' });
        const hashOut = h('pre', { class: 'code-box' }, '');
        async function runHashes() {
          const data = encoder.encode(hashIn.value);
          const s256 = bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
          const s512 = bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-512', data)));
          let bin = '';
          for (const b of data) bin += String.fromCharCode(b);
          const b64 = btoa(bin);
          hashOut.textContent = `SHA-256:  ${s256}\nSHA-512:  ${s512}\nBase64:   ${b64}\nURL Enc:  ${encodeURIComponent(hashIn.value)}`;
        }
        hashIn.addEventListener('input', runHashes);

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h(
              'div',
              { class: 'card' },
              h('h2', { class: 'card-title' }, 'Batch Identity Generator (CSPRNG)'),
              h(
                'div',
                { class: 'row' },
                h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: () => genIds('uuidv7') }, 'UUIDv7 (Sortable)'),
                h('button', { class: 'btn btn-sm', type: 'button', onClick: () => genIds('uuidv4') }, 'UUIDv4'),
                h('button', { class: 'btn btn-sm', type: 'button', onClick: () => genIds('ulid') }, 'ULID'),
                h('button', { class: 'btn btn-sm', type: 'button', onClick: () => genIds('nanoid') }, 'NanoID'),
                h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => copyText(idOut.textContent) }, 'Copy'),
              ),
              idOut,
            ),
            h(
              'div',
              { class: 'card' },
              h('h2', { class: 'card-title' }, 'Instant Digest & Codec Engine (WebCrypto)'),
              hashIn,
              hashOut,
            ),
          ),
        );
        genIds('uuidv7');
        runHashes();
      },
    },
    {
      id: 'data-diff',
      group: 'Data & Code',
      icon: '{}',
      name: 'Data & Semantic Diff',
      subtitle: 'JSON -> YAML, JSON -> TypeScript Interfaces, and order-independent Semantic JSON Diff',
      keywords: ['json', 'yaml', 'typescript', 'diff', 'format'],
      render(root) {
        const leftIn = h('textarea', { rows: 8, value: JSON.stringify({ service: 'devanvil', version: '1.1.0', deps: 0, features: ['openapi', 'secrets'] }, null, 2) });
        const rightIn = h('textarea', { rows: 8, value: JSON.stringify({ deps: 0, version: '1.2.0', service: 'devanvil', features: ['openapi', 'secrets', 'ws'] }, null, 2) });
        const outBox = h('pre', { class: 'code-box' }, '');

        function runMode(mode) {
          try {
            const left = JSON.parse(leftIn.value);
            if (mode === 'yaml') outBox.textContent = jsonToYaml(left);
            else if (mode === 'ts') outBox.textContent = jsonToTs(left, 'DevAnvilConfig');
            else {
              const right = JSON.parse(rightIn.value);
              const diffs = semanticJsonDiff(left, right);
              outBox.textContent = diffs.length ? diffs.map((d) => `[${d.type.toUpperCase()}] ${d.path}: ${d.before !== undefined ? JSON.stringify(d.before) : ''}${d.before !== undefined && d.after !== undefined ? ' -> ' : ''}${d.after !== undefined ? JSON.stringify(d.after) : ''}`).join('\n') : 'Identical JSON structures (order-independent)!';
            }
          } catch (err) {
            toast(err.message, 'err');
          }
        }

        root.appendChild(
          h(
            'div',
            { class: 'stack' },
            h(
              'div',
              { class: 'card' },
              h(
                'div',
                { class: 'row-between' },
                h('h2', { class: 'card-title' }, 'JSON Converter & Semantic Structural Diff'),
                h(
                  'div',
                  { class: 'row' },
                  h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: () => runMode('diff') }, 'Semantic Diff'),
                  h('button', { class: 'btn btn-sm', type: 'button', onClick: () => runMode('yaml') }, 'Left -> YAML'),
                  h('button', { class: 'btn btn-sm', type: 'button', onClick: () => runMode('ts') }, 'Left -> TypeScript'),
                ),
              ),
              h('div', { class: 'grid-2' }, h('div', {}, h('label', { class: 'field-label' }, 'Left JSON'), leftIn), h('div', {}, h('label', { class: 'field-label' }, 'Right JSON (for Diff)'), rightIn)),
              outBox,
            ),
          ),
        );
        runMode('diff');
      },
    },
    {
      id: 'regex-lab',
      group: 'Data & Code',
      icon: '/.*/',
      name: 'Regex & ReDoS Lab',
      subtitle: 'Live match extraction, named capture groups & static catastrophic backtracking (ReDoS) audit',
      keywords: ['regex', 'redos', 'match', 'groups'],
      render(root) {
        const patIn = h('input', { type: 'text', value: '(?<key>[a-z_]+)=(?<val>\\d+)' });
        const flagsIn = h('input', { type: 'text', value: 'g', style: { width: '70px' } });
        const textIn = h('textarea', { rows: 5, value: 'port=4321 timeout=15000 max_routes=100' });
        const riskBox = h('div', { class: 'stack' });
        const matchOut = h('pre', { class: 'code-box' }, '');

        function run() {
          const audit = analyzeReDoSLocal(patIn.value);
          riskBox.textContent = '';
          riskBox.appendChild(h('div', { class: `finding ${audit.risk === 'high' ? 'critical' : audit.risk === 'medium' ? 'warning' : 'pass'}` }, `ReDoS Risk: ${audit.risk.toUpperCase()}${audit.warnings.length ? ' — ' + audit.warnings.join(' ') : ' — linear-time pattern'}`));
          if (audit.risk === 'high') {
            matchOut.textContent = 'Execution paused in browser due to HIGH ReDoS risk. Run locally in DevAnvil for isolated 250ms node:vm sandbox execution.';
            return;
          }
          try {
            const flags = flagsIn.value.includes('g') ? flagsIn.value : flagsIn.value + 'g';
            const re = new RegExp(patIn.value, flags);
            const matches = [];
            let m;
            while ((m = re.exec(textIn.value)) !== null && matches.length < 100) {
              matches.push({ match: m[0], index: m.index, groups: m.groups || null });
              if (m[0] === '') re.lastIndex++;
            }
            matchOut.textContent = JSON.stringify({ count: matches.length, matches }, null, 2);
          } catch (err) {
            matchOut.textContent = `Regex Error: ${err.message}`;
          }
        }
        patIn.addEventListener('input', run);
        flagsIn.addEventListener('input', run);
        textIn.addEventListener('input', run);

        root.appendChild(
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Pattern, Flags & ReDoS Guard'),
            h('div', { class: 'row' }, h('div', { style: { flex: '1' } }, patIn), flagsIn, h('button', { class: 'btn btn-xs', type: 'button', onClick: () => { patIn.value = '(a+)+$'; run(); } }, 'Test ReDoS Warning')),
            riskBox,
            textIn,
            matchOut,
          ),
        );
        run();
      },
    },
    {
      id: 'ops-suite',
      group: 'Scheduling & Ops',
      icon: '⌘',
      name: 'CIDR & Time Ops',
      subtitle: 'IPv4 CIDR subnet calculator + Epoch/ISO-8601 timestamp inspector',
      keywords: ['cidr', 'subnet', 'ip', 'timestamp', 'epoch', 'ops'],
      render(root) {
        const cidrIn = h('input', { type: 'text', value: '10.20.30.0/24' });
        const cidrGrid = h('div', { class: 'kv-grid' });
        function runCidr() {
          try {
            const c = calcCidr(cidrIn.value);
            cidrGrid.textContent = '';
            for (const [k, v] of [
              ['Network', c.network],
              ['Broadcast', c.broadcast],
              ['Netmask', c.netmask],
              ['First Host', c.firstHost],
              ['Last Host', c.lastHost],
              ['Usable Hosts', c.usableHosts.toLocaleString()],
            ]) {
              cidrGrid.appendChild(h('div', { class: 'stat-tile' }, h('div', { class: 'stat-label' }, k), h('div', { class: 'stat-val' }, v)));
            }
          } catch (err) {
            cidrGrid.textContent = '';
            cidrGrid.appendChild(h('div', { class: 'finding critical' }, err.message));
          }
        }
        cidrIn.addEventListener('input', runCidr);

        const tsIn = h('input', { type: 'text', value: String(Math.floor(Date.now() / 1000)) });
        const tsOut = h('pre', { class: 'code-box' }, '');
        function runTs() {
          const raw = tsIn.value.trim();
          const num = Number(raw);
          const d = !Number.isNaN(num) ? new Date(raw.length <= 10 ? num * 1000 : num) : new Date(raw);
          tsOut.textContent = Number.isNaN(d.getTime())
            ? 'Invalid timestamp'
            : `ISO-8601 UTC: ${d.toISOString()}\nEpoch (sec):  ${Math.floor(d.getTime() / 1000)}\nEpoch (ms):   ${d.getTime()}\nRFC-2822:     ${d.toUTCString()}`;
        }
        tsIn.addEventListener('input', runTs);

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'IPv4 CIDR Calculator'), cidrIn, cidrGrid),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Timestamp Inspector'), tsIn, tsOut),
          ),
        );
        runCidr();
        runTs();
      },
    },
    {
      id: 'json-tree-explorer',
      group: 'Data & Code',
      name: 'JSON Tree Explorer',
      icon: '🌲',
      badge: 'NEW',
      subtitle: 'Interactive filterable JSON Tree with 1-click Copy JSONPath — 100% in-browser',
      keywords: ['json', 'tree', 'jsonpath', 'explorer', 'viewer', 'filter'],
      render(root) {
        const sample = JSON.stringify(
          {
            service: 'devanvil',
            version: '1.3.0',
            runtimeDependencies: 0,
            studios: 15,
            mcpTools: ['devanvil_scan_secrets', 'devanvil_openapi_to_mocks', 'devanvil_inspect_cert'],
            workspace: { gitNative: true, encryptedBundle: 'AES-256-GCM' },
          },
          null,
          2,
        );
        const input = h('textarea', { rows: 10, value: sample });
        const filterIn = h('input', { type: 'text', placeholder: 'Filter keys or values…' });
        const treeBox = h('div', { class: 'json-tree' });

        function buildNode(keyLabel, val, jp, depth, q) {
          const isObj = val !== null && typeof val === 'object';
          if (!isObj) {
            const vs = JSON.stringify(val);
            if (q && !`${keyLabel} ${vs} ${jp}`.toLowerCase().includes(q)) return null;
            return h(
              'div',
              { class: 'tree-leaf' },
              h('span', { class: 'tree-key' }, keyLabel),
              h('span', { class: 'tree-val' }, `: ${vs}`),
              h('button', { type: 'button', class: 'tree-path-btn', onClick: () => copyText(jp, `Copied ${jp}`) }, jp),
            );
          }
          const entries = Array.isArray(val) ? val.map((v, i) => [`[${i}]`, v, `${jp}[${i}]`]) : Object.entries(val).map(([k, v]) => [k, v, `${jp}.${k}`]);
          const kids = entries.map(([k, v, p]) => buildNode(k, v, p, depth + 1, q)).filter(Boolean);
          if (q && !kids.length && !`${keyLabel} ${jp}`.toLowerCase().includes(q)) return null;
          return h(
            'details',
            { class: 'tree-node', open: depth < 2 || Boolean(q) },
            h(
              'summary',
              { class: 'tree-summary' },
              h('span', { class: 'tree-key' }, keyLabel),
              h('span', { class: 'badge badge-subtle' }, Array.isArray(val) ? `Array(${val.length})` : `Object(${entries.length})`),
              h('button', { type: 'button', class: 'tree-path-btn', onClick: (e) => { e.preventDefault(); copyText(jp, `Copied ${jp}`); } }, jp),
            ),
            h('div', { class: 'tree-children' }, kids),
          );
        }

        function redraw() {
          treeBox.textContent = '';
          try {
            const parsed = JSON.parse(input.value);
            const node = buildNode('$', parsed, '$', 0, filterIn.value.trim().toLowerCase());
            treeBox.appendChild(node || h('div', { class: 'finding info' }, 'No nodes match current filter.'));
          } catch (err) {
            treeBox.appendChild(h('div', { class: 'finding fail' }, `Invalid JSON: ${err.message}`));
          }
        }
        input.addEventListener('input', redraw);
        filterIn.addEventListener('input', redraw);

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'JSON Input'), input),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Interactive Tree (Click Path to Copy)'), filterIn, treeBox),
          ),
        );
        redraw();
      },
    },
    {
      id: 'importer-mcp-demo',
      group: 'Pro Studios',
      name: 'Postman / HAR & MCP',
      icon: '📦',
      badge: 'NEW',
      subtitle: 'Convert Postman v2.1 / HAR 1.2 / .http -> DevAnvil Workspace JSON + Copy AI Agent MCP Config',
      keywords: ['postman', 'har', 'http', 'mcp', 'claude', 'cursor', 'workspace', 'import'],
      render(root) {
        const samplePm = JSON.stringify(
          {
            info: { name: 'Acme Orders (Postman v2.1)', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
            item: [
              {
                name: 'Get Order',
                request: { method: 'GET', url: { raw: '{{BASE_URL}}/v1/orders/42' }, header: [{ key: 'Authorization', value: 'Bearer {{env.API_TOKEN}}' }] },
                response: [{ name: '200 OK', code: 200, body: '{"id":42,"status":"shipped"}' }],
              },
            ],
          },
          null,
          2,
        );
        const rawIn = h('textarea', { rows: 10, value: samplePm });
        const outPre = h('pre', { class: 'code-box' }, '');

        function convertInput() {
          try {
            const text = rawIn.value.trim();
            const requests = [];
            const mockRoutes = [];
            let name = 'Imported Collection';
            if (text.startsWith('{')) {
              const obj = JSON.parse(text);
              if (obj.log && Array.isArray(obj.log.entries)) {
                name = 'Imported Browser HAR 1.2';
                for (const e of obj.log.entries) {
                  if (!e.request || !e.request.url) continue;
                  if (/\.(png|jpg|svg|css|woff2?)$/i.test(e.request.url)) continue;
                  requests.push({ name: `${e.request.method} ${e.request.url}`, method: e.request.method, url: e.request.url });
                  if (e.response && e.response.content && e.response.content.text) {
                    const u = new URL(e.request.url);
                    mockRoutes.push({ method: e.request.method, path: u.pathname, status: e.response.status || 200, body: e.response.content.text });
                  }
                }
              } else if (Array.isArray(obj.item)) {
                name = (obj.info && obj.info.name) || 'Imported Postman v2.1';
                const walk = (arr) => {
                  for (const it of arr) {
                    if (Array.isArray(it.item)) walk(it.item);
                    else if (it.request) {
                      const url = typeof it.request.url === 'string' ? it.request.url : (it.request.url && it.request.url.raw) || '';
                      requests.push({ name: it.name || url, method: it.request.method || 'GET', url });
                      if (Array.isArray(it.response) && it.response[0]) {
                        const pathGuess = url.replace(/^\{\{[^}]+\}\}/, '').replace(/^https?:\/\/[^/]+/, '') || '/';
                        mockRoutes.push({ method: it.request.method || 'GET', path: pathGuess, status: it.response[0].code || 200, body: it.response[0].body || '{}' });
                      }
                    }
                  }
                };
                walk(obj.item);
              }
            } else {
              name = 'Imported .http File';
              for (const block of text.split(/^###.*$/m)) {
                const m = block.match(/^\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)/im);
                if (m) requests.push({ name: `${m[1].toUpperCase()} ${m[2]}`, method: m[1].toUpperCase(), url: m[2] });
              }
            }
            outPre.textContent = JSON.stringify({ schemaVersion: 1, name, collections: [{ name, requests }], mockRoutes }, null, 2);
          } catch (err) {
            outPre.textContent = `Parse error: ${err.message}`;
          }
        }
        rawIn.addEventListener('input', convertInput);
        convertInput();

        const mcpCfg = JSON.stringify({ mcpServers: { devanvil: { command: 'devanvil', args: ['mcp'] } } }, null, 2);
        root.appendChild(
          h(
            'div',
            { class: 'stack' },
            h(
              'div',
              { class: 'grid-2' },
              h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Paste Postman v2.1 / HAR 1.2 / .http'), rawIn),
              h(
                'div',
                { class: 'card' },
                h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Generated devanvil.json'), h('button', { type: 'button', class: 'btn btn-xs btn-primary', onClick: () => copyText(outPre.textContent, 'Copied devanvil.json!') }, 'Copy JSON')),
                outPre,
              ),
            ),
            h(
              'div',
              { class: 'card' },
              h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Connect AI Agents (Claude Code / Cursor / Windsurf) — 16 Offline MCP Tools'), h('button', { type: 'button', class: 'btn btn-xs btn-primary', onClick: () => copyText(mcpCfg, 'Copied MCP config!') }, 'Copy MCP Config')),
              h('pre', { class: 'code-box' }, mcpCfg),
              h('div', { class: 'finding pass' }, 'Claude Code 1-liner: claude mcp add devanvil -- devanvil mcp   |   Streamable HTTP: POST http://127.0.0.1:4321/mcp'),
            ),
          ),
        );
      },
    },
    {
      id: 'sql-explain-demo',
      group: 'Pro Studios',
      name: 'SQL EXPLAIN Visualizer',
      icon: '🔥',
      badge: 'v2.0',
      subtitle: 'Paste Postgres EXPLAIN (FORMAT JSON) or SQLite Plan to detect Seq Scans, Disk Sorts & Cardinality Drift',
      keywords: ['sql', 'explain', 'postgres', 'sqlite', 'index', 'query', 'performance'],
      render(root) {
        const sample = JSON.stringify(
          [
            {
              'Planning Time': 0.42,
              'Execution Time': 142.8,
              Plan: {
                'Node Type': 'Sort',
                'Sort Method': 'external merge Disk',
                'Actual Total Time': 141.9,
                'Actual Rows': 2500,
                'Plan Rows': 2500,
                'Actual Loops': 1,
                Plans: [
                  {
                    'Node Type': 'Seq Scan',
                    'Relation Name': 'orders',
                    Filter: "(status = 'pending')",
                    'Rows Removed by Filter': 97500,
                    'Actual Total Time': 88.4,
                    'Actual Rows': 2500,
                    'Plan Rows': 120,
                    'Actual Loops': 1,
                  },
                ],
              },
            },
          ],
          null,
          2,
        );
        const rawIn = h('textarea', { rows: 11, value: sample });
        const insightsBox = h('div', { class: 'stack' });

        function analyze() {
          insightsBox.textContent = '';
          const txt = rawIn.value.trim();
          try {
            if (txt.startsWith('[') || txt.startsWith('{')) {
              const parsed = JSON.parse(txt);
              const top = Array.isArray(parsed) ? parsed[0] : parsed;
              const findings = [];
              const walk = (n) => {
                if (!n || typeof n !== 'object') return;
                if (n['Node Type'] === 'Seq Scan' && ((n['Actual Rows'] || 0) >= 1000 || (n['Rows Removed by Filter'] || 0) >= 500)) {
                  findings.push(['fail', `Full Table Sequential Scan on ${n['Relation Name'] || 'table'} — Add an index for ${n.Filter || 'filter columns'}`]);
                }
                if (n['Sort Method'] && /disk/i.test(n['Sort Method'])) {
                  findings.push(['fail', `Sort Spilled to Disk (${n['Sort Method']}) — Increase work_mem or index ORDER BY`]);
                }
                if (n['Plan Rows'] && n['Actual Rows'] && Math.max(n['Actual Rows'] / n['Plan Rows'], n['Plan Rows'] / n['Actual Rows']) >= 10) {
                  findings.push(['warn', `Cardinality Misestimate on ${n['Node Type']}: planned ${n['Plan Rows']}, actual ${n['Actual Rows']} — Run ANALYZE`]);
                }
                if (Array.isArray(n.Plans)) n.Plans.forEach(walk);
              };
              walk(top.Plan || top);
              if (!findings.length) findings.push(['pass', 'No critical anti-patterns detected in PostgreSQL plan!']);
              for (const [cls, msg] of findings) insightsBox.appendChild(h('div', { class: `finding ${cls}` }, msg));
            } else {
              const lines = txt.split(/\r?\n/).filter(Boolean);
              let hits = 0;
              for (const l of lines) {
                if (/\bSCAN\b/i.test(l) && !/USING (?:COVERING )?INDEX/i.test(l)) {
                  hits++;
                  insightsBox.appendChild(h('div', { class: 'finding fail' }, `SQLite Full Table Scan: ${l.trim()}`));
                }
                if (/USE TEMP B-TREE/i.test(l)) {
                  hits++;
                  insightsBox.appendChild(h('div', { class: 'finding warn' }, `Temp B-Tree Sort: ${l.trim()}`));
                }
              }
              if (!hits) insightsBox.appendChild(h('div', { class: 'finding pass' }, 'SQLite query plan uses indexes cleanly!'));
            }
          } catch (err) {
            insightsBox.appendChild(h('div', { class: 'finding fail' }, `Parse error: ${err.message}`));
          }
        }
        rawIn.addEventListener('input', analyze);
        analyze();

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'EXPLAIN Input (Postgres JSON or SQLite Text)'), rawIn),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Automated Bottleneck Insights'), insightsBox),
          ),
        );
      },
    },
    {
      id: 'log-analyzer-demo',
      group: 'Pro Studios',
      name: 'Log Analyzer & Fingerprints',
      icon: '📋',
      badge: 'v2.0',
      subtitle: 'Browser NDJSON/App Log Analyzer: Deduplicate Error Fingerprints, Compute P95 Latency & Spot Secret Leaks',
      keywords: ['log', 'logs', 'ndjson', 'jsonl', 'error', 'fingerprint', 'latency', 'p95'],
      render(root) {
        const sample = [
          '{"level":"info","msg":"GET /api/orders","status":200,"latencyMs":18}',
          '{"level":"info","msg":"GET /api/orders","status":200,"latencyMs":24}',
          '{"level":"error","msg":"DB timeout for order 550e8400-e29b-41d4-a716-446655440000 after 5002ms","status":503,"latencyMs":5002}',
          '{"level":"error","msg":"DB timeout for order 123e4567-e89b-12d3-a456-426614174000 after 5011ms","status":503,"latencyMs":5011}',
          '{"level":"warn","msg":"Rate limit hit from IP 10.0.4.22","status":429,"latencyMs":9}',
        ].join('\n');
        const logIn = h('textarea', { rows: 10, value: sample });
        const statsRow = h('div', { class: 'row' });
        const outBox = h('div', { class: 'stack' });

        function fp(msg) {
          return String(msg)
            .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>')
            .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<IP>')
            .replace(/\b\d+(?:\.\d+)?(ms|us|ns|s|kb|mb|gb)?\b/gi, (_m, u) => (u ? `<N>${u.toLowerCase()}` : '<N>'))
            .trim();
        }

        function analyze() {
          statsRow.textContent = '';
          outBox.textContent = '';
          const lines = logIn.value.split(/\r?\n/).filter((l) => l.trim());
          let errs = 0;
          let warns = 0;
          const latencies = [];
          const groups = new Map();
          for (const line of lines) {
            let level = 'info';
            let msg = line;
            let lat;
            try {
              const obj = JSON.parse(line);
              if (obj && typeof obj === 'object') {
                level = String(obj.level || 'info').toLowerCase();
                msg = String(obj.msg || obj.message || obj.error || line);
                if (typeof obj.latencyMs === 'number') lat = obj.latencyMs;
                else if (typeof obj.durationMs === 'number') lat = obj.durationMs;
              }
            } catch {
              if (/\b(?:error|fatal|err)\b/i.test(line)) level = 'error';
              else if (/\bwarn/i.test(line)) level = 'warn';
            }
            if (typeof lat === 'number') latencies.push(lat);
            if (level === 'error' || level === 'fatal') {
              errs++;
              const k = fp(msg);
              groups.set(k, (groups.get(k) || 0) + 1);
            } else if (level === 'warn' || level === 'warning') {
              warns++;
            }
          }
          latencies.sort((a, b) => a - b);
          const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] : null;
          statsRow.appendChild(h('span', { class: 'badge badge-subtle' }, `${lines.length} lines`));
          statsRow.appendChild(h('span', { class: errs ? 'badge badge-err' : 'badge badge-ok' }, `${errs} errors`));
          statsRow.appendChild(h('span', { class: 'badge badge-warn' }, `${warns} warns`));
          if (p95 !== null) statsRow.appendChild(h('span', { class: 'badge badge-info' }, `P95 ${p95}ms`));

          if (!groups.size) {
            outBox.appendChild(h('div', { class: 'finding pass' }, 'No errors detected in logs.'));
          } else {
            Array.from(groups.entries())
              .sort((a, b) => b[1] - a[1])
              .forEach(([k, c]) => {
                outBox.appendChild(h('div', { class: 'finding fail' }, `${c}x  ${k}`));
              });
          }
        }
        logIn.addEventListener('input', analyze);
        analyze();

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Paste NDJSON / App Logs'), logIn),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Deduplicated Error Fingerprints'), statsRow, outBox),
          ),
        );
      },
    },
    {
      id: 'protobuf-wire-demo',
      group: 'Pro Studios',
      name: 'Protobuf Wire Decoder',
      icon: '🛰️',
      badge: 'v2.1',
      subtitle: 'Decode raw binary Protobuf wire payloads (Hex or Base64) directly in your browser with zero dependencies',
      keywords: ['protobuf', 'proto', 'grpc', 'wire', 'binary', 'hex', 'varint'],
      render(root) {
        const hexIn = h('textarea', { rows: 4, value: '0896011208446576416e76696c1801', placeholder: 'Paste Protobuf Hex or Base64…' });
        const outPre = h('pre', { class: 'code-box' }, '');

        function decodeHexOrB64(str) {
          const c = str.replace(/\s+/g, '');
          if (!c) return new Uint8Array();
          if (c.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(c)) {
            const arr = new Uint8Array(c.length / 2);
            for (let i = 0; i < arr.length; i++) arr[i] = parseInt(c.slice(i * 2, i * 2 + 2), 16);
            return arr;
          }
          const bin = atob(c);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          return arr;
        }

        function run() {
          try {
            const bytes = decodeHexOrB64(hexIn.value);
            const fields = [];
            let pos = 0;
            const readVarint = () => {
              let res = 0n;
              let shift = 0n;
              while (pos < bytes.length) {
                if (shift > 63n) throw new Error('Malformed varint (>10 bytes)');
                const b = BigInt(bytes[pos++]);
                res |= (b & 0x7fn) << shift;
                if ((b & 0x80n) === 0n) return res;
                shift += 7n;
              }
              throw new Error('Truncated varint');
            };
            while (pos < bytes.length) {
              const tag = readVarint();
              const fieldNumberBig = tag >> 3n;
              if (fieldNumberBig <= 0n || fieldNumberBig > 536870911n) {
                throw new Error(`Invalid Protobuf field number: ${fieldNumberBig}`);
              }
              const fieldNumber = Number(fieldNumberBig);
              const wireType = Number(tag & 7n);
              if (wireType === 0) {
                const v = readVarint();
                fields.push({ fieldNumber, wireType: 'varint', uint: v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString(), bool: v !== 0n });
              } else if (wireType === 2) {
                const lenBig = readVarint();
                const len = Number(lenBig);
                if (!Number.isSafeInteger(len) || len < 0 || pos + len > bytes.length) {
                  throw new Error(`Truncated length-delimited field ${fieldNumber}`);
                }
                const slice = bytes.slice(pos, pos + len);
                pos += len;
                fields.push({ fieldNumber, wireType: 'length-delimited', utf8: new TextDecoder().decode(slice), byteLength: len });
              } else if (wireType === 5) {
                if (pos + 4 > bytes.length) throw new Error(`Truncated fixed32 field ${fieldNumber}`);
                const dv = new DataView(bytes.buffer, bytes.byteOffset + pos, 4);
                pos += 4;
                fields.push({ fieldNumber, wireType: 'fixed32', uint32: dv.getUint32(0, true), float: dv.getFloat32(0, true) });
              } else if (wireType === 1) {
                if (pos + 8 > bytes.length) throw new Error(`Truncated fixed64 field ${fieldNumber}`);
                const dv = new DataView(bytes.buffer, bytes.byteOffset + pos, 8);
                pos += 8;
                fields.push({ fieldNumber, wireType: 'fixed64', double: dv.getFloat64(0, true) });
              } else {
                throw new Error(`Unsupported wireType ${wireType}`);
              }
            }
            outPre.textContent = JSON.stringify({ byteLength: bytes.length, fields }, null, 2);
          } catch (err) {
            outPre.textContent = `Decode error: ${err.message}`;
          }
        }
        hexIn.addEventListener('input', run);
        run();

        root.appendChild(
          h(
            'div',
            { class: 'grid-2' },
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Protobuf Binary Payload (Hex or Base64)'), hexIn),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Decoded Wire Fields'), outPre),
          ),
        );
      },
    },
    {
      id: 'local-mode',
      group: 'Unlock Local Server',
      icon: '⚡',
      name: 'Full 18-Studio Local Mode',
      badge: 'v2.1',
      subtitle: 'Run DevAnvil v2.1 locally: Contract Drift, Traffic Recorder, OAuth2 PKCE, Protobuf Wire, HTTP Load Bench, Worker+VM Plugins & 16-Tool MCP Server (stdio + HTTP)',
      keywords: ['api', 'mock', 'webhook', 'sse', 'proxy', 'install', 'cli', 'mcp', 'tls', 'websocket', 'load', 'plugin', 'drift', 'pkce', 'protobuf'],
      render(root) {
        const npxCmd = 'npx devanvil serve';
        const oneLiner = 'curl -fsSL https://raw.githubusercontent.com/abd77o/devanvil/main/install.sh | bash';
        const dockerCmd = 'git clone https://github.com/abd77o/devanvil.git && cd devanvil && docker compose up -d';
        root.appendChild(
          h(
            'div',
            { class: 'stack' },
            h(
              'div',
              { class: 'card' },
              h('h2', { class: 'card-title' }, 'Why Run DevAnvil v2.1 Locally?'),
              h('div', { class: 'finding pass' }, 'Built-In Zero-Dep MCP Server (stdio: devanvil mcp · Streamable HTTP: POST /mcp) exposing 16 offline tools to Claude Code, Cursor & Windsurf'),
              h('div', { class: 'finding pass' }, 'OpenAPI Contract Drift Detector + Live Traffic Recorder (-> OpenAPI / Mocks) + OAuth2 PKCE + Protobuf Wire Decoder + Bidirectional XML'),
              h('div', { class: 'finding pass' }, 'Concurrent HTTP Load Benchmarker (CI Thresholds: --max-p95 / --min-rps) + SQL EXPLAIN Visualizer + Log Fingerprinting'),
              h('div', { class: 'finding pass' }, 'Zero-Trust Worker+VM Local Plugin API (48MB/500ms cap) + Chained Collection Runner (JUnit XML) + Git-Native Workspaces (.anvil AES-256-GCM)'),
            ),
            h(
              'div',
              { class: 'card' },
              h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Instant Run via npx (~200 KB, 0 runtime deps, Node 20+)'), h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: () => copyText(npxCmd) }, 'Copy')),
              h('pre', { class: 'code-box' }, npxCmd),
              h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Standalone Binary Installer (SHA-256 Verified, No Node.js Required)'), h('button', { class: 'btn btn-sm', type: 'button', onClick: () => copyText(oneLiner) }, 'Copy')),
              h('pre', { class: 'code-box' }, oneLiner),
              h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Hardened Docker Compose (read_only + cap_drop: ALL)'), h('button', { class: 'btn btn-sm', type: 'button', onClick: () => copyText(dockerCmd) }, 'Copy')),
              h('pre', { class: 'code-box' }, dockerCmd),
            ),
          ),
        );
      },
    },
  ];

  // ─── App Shell & Command Palette ────────────────────────────────────────────
  let activeId = tools[0].id;
  const nav = document.getElementById('sidebarNav');
  const workspace = document.getElementById('workspace');
  const titleEl = document.getElementById('toolTitle');
  const descEl = document.getElementById('toolDesc');

  function renderSidebar() {
    nav.textContent = '';
    const groups = new Map();
    for (const t of tools) {
      if (!groups.has(t.group)) groups.set(t.group, []);
      groups.get(t.group).push(t);
    }
    for (const [gName, items] of groups.entries()) {
      nav.appendChild(h('div', { class: 'nav-group' }, gName));
      for (const item of items) {
        nav.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `nav-item${item.id === activeId ? ' active' : ''}`,
              onClick: () => selectTool(item.id),
            },
            h('span', { class: 'nav-item-left' }, h('span', { class: 'nav-icon' }, item.icon), h('span', {}, item.name)),
            item.badge ? h('span', { class: 'badge badge-warn' }, item.badge) : null,
          ),
        );
      }
    }
  }

  function selectTool(id) {
    const tool = tools.find((t) => t.id === id) || tools[0];
    activeId = tool.id;
    try {
      const desired = `#${activeId}`;
      if (window.location.hash !== desired) history.replaceState(null, '', desired);
    } catch { /* ignore */ }
    titleEl.textContent = tool.name;
    descEl.textContent = tool.subtitle;
    workspace.textContent = '';
    tool.render(workspace);
    renderSidebar();
  }

  // Palette
  const backdrop = document.getElementById('paletteBackdrop');
  const palIn = document.getElementById('paletteInput');
  const palList = document.getElementById('paletteList');
  let palMatches = [];

  function renderPalette(q) {
    const query = q.trim().toLowerCase();
    palMatches = tools.filter((t) => !query || t.name.toLowerCase().includes(query) || t.keywords.some((k) => k.includes(query)));
    palList.textContent = '';
    for (const t of palMatches) {
      palList.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'palette-item',
            onClick: () => {
              selectTool(t.id);
              backdrop.classList.add('hidden');
            },
          },
          h('span', {}, `${t.icon}  ${t.name}`),
          h('span', { class: 'badge badge-subtle' }, t.group),
        ),
      );
    }
  }

  function openPalette() {
    backdrop.classList.remove('hidden');
    palIn.value = '';
    renderPalette('');
    palIn.focus();
  }

  document.getElementById('paletteTrigger').addEventListener('click', openPalette);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.classList.add('hidden'); });
  palIn.addEventListener('input', () => renderPalette(palIn.value));
  palIn.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') backdrop.classList.add('hidden');
    if (e.key === 'Enter' && palMatches[0]) {
      selectTool(palMatches[0].id);
      backdrop.classList.add('hidden');
    }
  });
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    }
  });

  // Theme & Copy Install
  const themeBtn = document.getElementById('themeToggle');
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    themeBtn.textContent = next === 'light' ? '☾ Dark' : '☀ Light';
  });
  document.getElementById('copyInstallBtn').addEventListener('click', () => {
    copyText(document.getElementById('installCmd').textContent, 'Copied 1-line install command!');
  });

  const initialHash = (window.location.hash || '').replace(/^#\/?/, '').trim();
  window.addEventListener('hashchange', () => {
    const hId = (window.location.hash || '').replace(/^#\/?/, '').trim();
    if (hId && hId !== activeId && tools.some((t) => t.id === hId)) selectTool(hId);
  });
  selectTool(initialHash || 'openapi-mock');
})();

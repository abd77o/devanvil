import { isDangerousKey, isProtoKey, safeDataJsonParse, sanitizeDataObject } from './security.js';

export type DataFormat = 'json' | 'yaml' | 'toml' | 'csv' | 'xml' | 'query' | 'typescript' | 'jsonschema';

// ─────────────────────────────────────────────────────────────────────────────
// YAML Parser & Serializer (Zero-dependency, supports objects, arrays, quotes,
// inline collections, comments, booleans, numbers, null, multiline | / > blocks)
// ─────────────────────────────────────────────────────────────────────────────

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~' || s === 'Null' || s === 'NULL') return null;
  if (s === 'true' || s === 'True' || s === 'TRUE') return true;
  if (s === 'false' || s === 'False' || s === 'FALSE') return false;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.startsWith('"')) {
      try {
        return JSON.parse(s);
      } catch {
        return s.slice(1, -1);
      }
    }
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
    try {
      return safeDataJsonParse(s);
    } catch {
      if (s.startsWith('[') && s.endsWith(']')) {
        const inner = s.slice(1, -1).trim();
        if (!inner) return [];
        return splitTopLevel(inner, ',').map((part) => parseYamlScalar(part));
      }
      if (s.startsWith('{') && s.endsWith('}')) {
        const inner = s.slice(1, -1).trim();
        const obj: Record<string, unknown> = Object.create(null);
        if (!inner) return {};
        for (const pair of splitTopLevel(inner, ',')) {
          const colonIdx = findUnquotedChar(pair, ':');
          if (colonIdx > 0) {
            const k = stripQuotes(pair.slice(0, colonIdx).trim());
            if (isProtoKey(k)) continue;
            const v = parseYamlScalar(pair.slice(colonIdx + 1));
            obj[k] = v;
          }
        }
        return sanitizeDataObject(obj);
      }
    }
  }
  if (/^[+-]?0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
  if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

function stripQuotes(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]!))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line;
}

function findUnquotedChar(str: string, target: string): number {
  let inSingle = false;
  let inDouble = false;
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]!;
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && str[i - 1] !== '\\') inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '[' || ch === '{') depth++;
      else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (ch === target && depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevel(str: string, sep: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]!;
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && str[i - 1] !== '\\') inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '[' || ch === '{') depth++;
      else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (ch === sep && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts;
}

interface YamlLine {
  indent: number;
  text: string;
  raw: string;
}

export function parseYaml(input: string): unknown {
  const rawLines = input.replace(/\r\n/g, '\n').split('\n');
  const lines: YamlLine[] = [];
  for (const raw of rawLines) {
    const cleaned = stripYamlComment(raw);
    const trimmed = cleaned.trim();
    if (!trimmed || trimmed === '---' || trimmed === '...') continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, text: trimmed, raw });
  }
  if (lines.length === 0) return {};

  let idx = 0;

  function parseBlock(minIndent: number, depth = 0): unknown {
    if (depth > 64) throw new Error('YAML nesting depth limit exceeded (max 64)');
    if (idx >= lines.length) return null;
    const first = lines[idx]!;
    if (first.text.startsWith('- ') || first.text === '-') {
      return parseSequence(first.indent, depth + 1);
    }
    if (findUnquotedChar(first.text, ':') !== -1) {
      return parseMapping(first.indent, depth + 1);
    }
    idx++;
    return parseYamlScalar(first.text);
  }

  function parseSequence(seqIndent: number, depth = 0): unknown[] {
    if (depth > 64) throw new Error('YAML nesting depth limit exceeded (max 64)');
    const arr: unknown[] = [];
    while (idx < lines.length) {
      const line = lines[idx]!;
      if (line.indent < seqIndent) break;
      if (line.indent !== seqIndent || (!line.text.startsWith('- ') && line.text !== '-')) break;

      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      idx++;
      if (!rest) {
        if (idx < lines.length && lines[idx]!.indent > seqIndent) {
          arr.push(parseBlock(lines[idx]!.indent, depth + 1));
        } else {
          arr.push(null);
        }
      } else {
        const colonIdx = findUnquotedChar(rest, ':');
        const isInlineMap = colonIdx > 0 && (colonIdx === rest.length - 1 || rest[colonIdx + 1] === ' ');
        if (isInlineMap && !rest.startsWith('{') && !rest.startsWith('[')) {
          const itemObj: Record<string, unknown> = Object.create(null);
          const k = stripQuotes(rest.slice(0, colonIdx).trim());
          const vRaw = rest.slice(colonIdx + 1).trim();
          const itemIndent = seqIndent + 2;
          let firstVal: unknown;
          if (vRaw) {
            firstVal = parseYamlScalar(vRaw);
          } else if (idx < lines.length && lines[idx]!.indent > itemIndent) {
            firstVal = parseBlock(lines[idx]!.indent, depth + 1);
          } else {
            firstVal = null;
          }
          if (!isProtoKey(k)) itemObj[k] = firstVal;
          // Gather sibling keys belonging to this sequence item's object
          while (idx < lines.length && lines[idx]!.indent >= itemIndent) {
            const sub = lines[idx]!;
            if (sub.indent === seqIndent && sub.text.startsWith('-')) break;
            const subColon = findUnquotedChar(sub.text, ':');
            if (subColon === -1) break;
            const subKey = stripQuotes(sub.text.slice(0, subColon).trim());
            const subVal = sub.text.slice(subColon + 1).trim();
            idx++;
            let parsedSubVal: unknown;
            if (subVal === '|' || subVal === '>') {
              parsedSubVal = readMultiline(sub.indent, subVal === '>');
            } else if (subVal) {
              parsedSubVal = parseYamlScalar(subVal);
            } else if (idx < lines.length && lines[idx]!.indent > sub.indent) {
              parsedSubVal = parseBlock(lines[idx]!.indent, depth + 1);
            } else {
              parsedSubVal = null;
            }
            if (!isProtoKey(subKey)) itemObj[subKey] = parsedSubVal;
          }
          arr.push(itemObj);
        } else {
          arr.push(parseYamlScalar(rest));
        }
      }
    }
    return arr;
  }

  function readMultiline(parentIndent: number, folded: boolean): string {
    const chunks: string[] = [];
    while (idx < lines.length && lines[idx]!.indent > parentIndent) {
      chunks.push(lines[idx]!.text);
      idx++;
    }
    return chunks.join(folded ? ' ' : '\n');
  }

  function parseMapping(mapIndent: number, depth = 0): Record<string, unknown> {
    if (depth > 64) throw new Error('YAML nesting depth limit exceeded (max 64)');
    const obj: Record<string, unknown> = Object.create(null);
    while (idx < lines.length) {
      const line = lines[idx]!;
      if (line.indent < mapIndent) break;
      if (line.indent > mapIndent) break;
      if (line.text.startsWith('- ') || line.text === '-') break;
      const colonIdx = findUnquotedChar(line.text, ':');
      if (colonIdx === -1) {
        throw new Error(`Invalid YAML mapping line: "${line.text}"`);
      }
      const key = stripQuotes(line.text.slice(0, colonIdx).trim());
      const valRaw = line.text.slice(colonIdx + 1).trim();
      idx++;
      let parsedVal: unknown;
      if (valRaw === '|' || valRaw === '>') {
        parsedVal = readMultiline(mapIndent, valRaw === '>');
      } else if (valRaw !== '') {
        parsedVal = parseYamlScalar(valRaw);
      } else if (idx < lines.length && lines[idx]!.indent > mapIndent) {
        parsedVal = parseBlock(lines[idx]!.indent, depth + 1);
      } else if (idx < lines.length && lines[idx]!.indent === mapIndent && lines[idx]!.text.startsWith('-')) {
        parsedVal = parseSequence(mapIndent, depth + 1);
      } else {
        parsedVal = null;
      }
      if (!isProtoKey(key)) {
        obj[key] = parsedVal;
      }
    }
    return obj;
  }

  return sanitizeDataObject(parseBlock(lines[0]!.indent));
}

function needsYamlQuotes(str: string): boolean {
  if (str === '') return true;
  if (/^(true|false|null|~|yes|no|on|off)$/i.test(str)) return true;
  if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(str)) return true;
  if (/[:#\[\]{},&*!|>'"%@`\n\r\t]|^\s|\s$|^[-?]/.test(str)) return true;
  return false;
}

export function stringifyYaml(value: unknown, indent = 0): string {
  const pad = ' '.repeat(indent);
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (value.includes('\n')) {
      const blockPad = ' '.repeat(indent + 2);
      return `|\n${value
        .split('\n')
        .map((l) => `${blockPad}${l}`)
        .join('\n')}`;
    }
    return needsYamlQuotes(value) ? JSON.stringify(value) : value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          const nested = stringifyYaml(item, indent + 2);
          if (Array.isArray(item) && item.length === 0) return `${pad}- []`;
          if (!Array.isArray(item) && Object.keys(item).length === 0) return `${pad}- {}`;
          const nestedLines = nested.split('\n');
          return `${pad}- ${nestedLines[0]!.trimStart()}${nestedLines.length > 1 ? '\n' + nestedLines.slice(1).join('\n') : ''}`;
        }
        return `${pad}- ${stringifyYaml(item, indent + 2)}`;
      })
      .join('\n');
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return entries
    .map(([k, v]) => {
      const safeKey = needsYamlQuotes(k) ? JSON.stringify(k) : k;
      if (v !== null && typeof v === 'object') {
        if (Array.isArray(v) && v.length === 0) return `${pad}${safeKey}: []`;
        if (!Array.isArray(v) && Object.keys(v).length === 0) return `${pad}${safeKey}: {}`;
        return `${pad}${safeKey}:\n${stringifyYaml(v, indent + 2)}`;
      }
      return `${pad}${safeKey}: ${stringifyYaml(v, indent)}`;
    })
    .join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// TOML Parser & Serializer
// ─────────────────────────────────────────────────────────────────────────────

function parseTomlValue(raw: string, depth = 0): unknown {
  if (depth > 32) throw new Error('TOML inline nesting depth limit exceeded (max 32)');
  const s = raw.trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.startsWith('"')) return JSON.parse(s);
    return s.slice(1, -1);
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ',').map((part) => parseTomlValue(part, depth + 1));
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    const obj: Record<string, unknown> = Object.create(null);
    if (!inner) return {};
    for (const pair of splitTopLevel(inner, ',')) {
      const eq = findUnquotedChar(pair, '=');
      if (eq > 0) {
        const k = stripQuotes(pair.slice(0, eq).trim());
        if (!isProtoKey(k)) {
          obj[k] = parseTomlValue(pair.slice(eq + 1), depth + 1);
        }
      }
    }
    return sanitizeDataObject(obj);
  }
  const numCandidate = s.replace(/_/g, '');
  if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(numCandidate)) {
    return Number(numCandidate);
  }
  return s;
}

export function parseToml(input: string): Record<string, unknown> {
  const root: Record<string, unknown> = Object.create(null);
  let current: Record<string, unknown> = root;
  let ignoreCurrentTable = false;
  const lines = input.replace(/\r\n/g, '\n').split('\n');

  for (const rawLine of lines) {
    const line = stripYamlComment(rawLine).trim();
    if (!line) continue;

    if (line.startsWith('[[') && line.endsWith(']]')) {
      const pathParts = line
        .slice(2, -2)
        .split('.')
        .map((p) => stripQuotes(p.trim()));
      if (pathParts.some(isProtoKey)) {
        ignoreCurrentTable = true;
        continue;
      }
      ignoreCurrentTable = false;
      let target: Record<string, unknown> = root;
      for (let i = 0; i < pathParts.length - 1; i++) {
        const key = pathParts[i]!;
        if (!target[key] || typeof target[key] !== 'object') target[key] = Object.create(null);
        const next = target[key];
        target = Array.isArray(next) ? (next[next.length - 1] as Record<string, unknown>) : (next as Record<string, unknown>);
      }
      const last = pathParts[pathParts.length - 1]!;
      if (!Array.isArray(target[last])) target[last] = [];
      const newTable: Record<string, unknown> = Object.create(null);
      (target[last] as unknown[]).push(newTable);
      current = newTable;
      continue;
    }

    if (line.startsWith('[') && line.endsWith(']')) {
      const pathParts = line
        .slice(1, -1)
        .split('.')
        .map((p) => stripQuotes(p.trim()));
      if (pathParts.some(isProtoKey)) {
        ignoreCurrentTable = true;
        continue;
      }
      ignoreCurrentTable = false;
      let target: Record<string, unknown> = root;
      for (const key of pathParts) {
        if (!target[key] || typeof target[key] !== 'object') target[key] = Object.create(null);
        const next = target[key];
        target = Array.isArray(next) ? (next[next.length - 1] as Record<string, unknown>) : (next as Record<string, unknown>);
      }
      current = target;
      continue;
    }

    if (ignoreCurrentTable) continue;

    const eqIdx = findUnquotedChar(line, '=');
    if (eqIdx === -1) {
      throw new Error(`Invalid TOML line: "${line}"`);
    }
    const keyPath = line
      .slice(0, eqIdx)
      .split('.')
      .map((p) => stripQuotes(p.trim()));
    if (keyPath.some(isProtoKey)) continue;
    const val = parseTomlValue(line.slice(eqIdx + 1));
    let target = current;
    for (let i = 0; i < keyPath.length - 1; i++) {
      const k = keyPath[i]!;
      if (!target[k] || typeof target[k] !== 'object') target[k] = Object.create(null);
      target = target[k] as Record<string, unknown>;
    }
    target[keyPath[keyPath.length - 1]!] = val;
  }

  return sanitizeDataObject(root);
}

function formatTomlScalar(v: unknown): string {
  if (v === null || v === undefined) return '""';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) {
    return `[${v.map((item) => formatTomlScalar(item)).join(', ')}]`;
  }
  const pairs = Object.entries(v as Record<string, unknown>).map(([k, val]) => `${formatTomlKey(k)} = ${formatTomlScalar(val)}`);
  return `{ ${pairs.join(', ')} }`;
}

function formatTomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
}

export function stringifyToml(value: unknown, prefix = ''): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('TOML root must be an object/table');
  }
  const obj = value as Record<string, unknown>;
  const scalarLines: string[] = [];
  const sectionBlocks: string[] = [];

  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    const key = formatTomlKey(k);
    const fullPath = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(v) && v.length > 0 && v.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
      for (const item of v) {
        const body = stringifyToml(item, fullPath);
        sectionBlocks.push(`[[${fullPath}]]\n${body}`);
      }
    } else if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      const body = stringifyToml(v, fullPath);
      sectionBlocks.push(`[${fullPath}]\n${body}`);
    } else {
      scalarLines.push(`${key} = ${formatTomlScalar(v)}`);
    }
  }

  const out: string[] = [];
  if (scalarLines.length > 0) out.push(scalarLines.join('\n'));
  if (sectionBlocks.length > 0) out.push(sectionBlocks.join('\n\n'));
  return out.join('\n\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// CSV Parser & Serializer (RFC 4180)
// ─────────────────────────────────────────────────────────────────────────────

export function parseCsv(input: string, delimiter = ','): Record<string, unknown>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const text = input.replace(/\r\n/g, '\n');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  if (rows.length < 2) return [];

  const headers = rows[0]!.map((h) => h.trim());
  const records: Record<string, unknown>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const currentRow = rows[r]!;
    const obj: Record<string, unknown> = Object.create(null);
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c] || `col_${c}`;
      if (isProtoKey(header)) continue;
      const rawVal = currentRow[c] ?? '';
      if (rawVal === 'true') obj[header] = true;
      else if (rawVal === 'false') obj[header] = false;
      else if (rawVal !== '' && /^[+-]?\d+(\.\d+)?$/.test(rawVal)) obj[header] = Number(rawVal);
      else obj[header] = rawVal;
    }
    records.push(sanitizeDataObject(obj));
  }
  return records;
}

export function stringifyCsv(value: unknown, delimiter = ','): string {
  const rows = Array.isArray(value) ? value : [value];
  if (rows.length === 0) return '';
  const objects: Record<string, unknown>[] = rows.map((r) =>
    r && typeof r === 'object' && !Array.isArray(r) ? (r as Record<string, unknown>) : { value: r },
  );
  const headerSet = new Set<string>();
  for (const obj of objects) {
    for (const k of Object.keys(obj)) headerSet.add(k);
  }
  const headers = Array.from(headerSet);
  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (str.includes(delimiter) || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escapeCell).join(delimiter)];
  for (const obj of objects) {
    lines.push(headers.map((h) => escapeCell(obj[h])).join(delimiter));
  }
  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// URL Query String Parser & Serializer
// ─────────────────────────────────────────────────────────────────────────────

export function parseQueryString(input: string): Record<string, unknown> {
  const cleaned = input.trim().replace(/^[?#]/, '');
  const params = new URLSearchParams(cleaned);
  const out: Record<string, unknown> = Object.create(null);
  for (const [k, v] of params.entries()) {
    if (isProtoKey(k)) continue;
    if (k in out) {
      const existing = out[k];
      out[k] = Array.isArray(existing) ? [...existing, v] : [existing, v];
    } else {
      out[k] = v;
    }
  }
  return sanitizeDataObject(out);
}

export function stringifyQueryString(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Query string serialization requires a flat JSON object');
  }
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(v)) {
      for (const item of v) params.append(k, String(item ?? ''));
    } else if (v !== undefined && v !== null) {
      params.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
  }
  return params.toString();
}

// ─────────────────────────────────────────────────────────────────────────────
// JSON -> TypeScript Interface & JSON Schema Generator
// ─────────────────────────────────────────────────────────────────────────────

function toPascalCase(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ''))
    .join('');
  return cleaned || 'RootObject';
}

export function generateTypeScriptInterfaces(value: unknown, rootName = 'Root'): string {
  const definitions = new Map<string, string>();

  function inferType(val: unknown, nameHint: string): string {
    if (val === null) return 'null';
    if (typeof val === 'string') return 'string';
    if (typeof val === 'number') return 'number';
    if (typeof val === 'boolean') return 'boolean';
    if (Array.isArray(val)) {
      if (val.length === 0) return 'unknown[]';
      const itemTypes = Array.from(new Set(val.map((item) => inferType(item, `${nameHint}Item`))));
      return itemTypes.length === 1 ? `${itemTypes[0]}[]` : `(${itemTypes.join(' | ')})[]`;
    }
    if (typeof val === 'object') {
      const ifaceName = toPascalCase(nameHint);
      const entries = Object.entries(val as Record<string, unknown>);
      const lines = entries.map(([k, v]) => {
        const propName = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
        return `  ${propName}: ${inferType(v, k)};`;
      });
      definitions.set(ifaceName, `export interface ${ifaceName} {\n${lines.join('\n')}\n}`);
      return ifaceName;
    }
    return 'unknown';
  }

  const rootType = inferType(value, rootName);
  if (definitions.size === 0) {
    return `export type ${toPascalCase(rootName)} = ${rootType};`;
  }
  return Array.from(definitions.values()).reverse().join('\n\n');
}

export function generateJsonSchema(value: unknown, title = 'GeneratedSchema'): Record<string, unknown> {
  function inferSchema(val: unknown): Record<string, unknown> {
    if (val === null) return { type: 'null' };
    if (typeof val === 'boolean') return { type: 'boolean' };
    if (typeof val === 'number') return { type: Number.isInteger(val) ? 'integer' : 'number' };
    if (typeof val === 'string') {
      const schema: Record<string, unknown> = { type: 'string' };
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) schema.format = 'email';
      else if (/^https?:\/\/\S+$/.test(val)) schema.format = 'uri';
      else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val)) schema.format = 'uuid';
      else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) schema.format = 'date-time';
      return schema;
    }
    if (Array.isArray(val)) {
      return {
        type: 'array',
        items: val.length > 0 ? inferSchema(val[0]) : {},
      };
    }
    if (typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [k, v] of entries) {
        properties[k] = inferSchema(v);
        if (v !== null && v !== undefined) required.push(k);
      }
      return {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
      };
    }
    return {};
  }

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title,
    ...inferSchema(value),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// XML Parser & Serializer (Zero-dependency, XXE/DTD-safe, depth-limited)
// ─────────────────────────────────────────────────────────────────────────────

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, ent: string) => {
    if (ent === 'amp') return '&';
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent.startsWith('#x')) {
      const cp = parseInt(ent.slice(2), 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _m;
    }
    if (ent.startsWith('#')) {
      const cp = parseInt(ent.slice(1), 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _m;
    }
    return _m;
  });
}

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function coerceXmlScalar(raw: string): unknown {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return raw;
}

export function parseXml(xmlInput: string): Record<string, unknown> {
  const MAX_XML_DEPTH = 32;
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlInput)) {
    throw new Error('XML DOCTYPE/ENTITY declarations are blocked for XXE safety');
  }
  // Strip XML declaration and comments cleanly
  const src = xmlInput
    .replace(/^\uFEFF/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
  if (!src) throw new Error('XML input is empty');

  let pos = 0;

  function skipWs(): void {
    while (pos < src.length && /\s/.test(src[pos]!)) pos++;
  }

  function readName(): string {
    const start = pos;
    while (pos < src.length && /[A-Za-z0-9_.:-]/.test(src[pos]!)) pos++;
    const name = src.slice(start, pos);
    if (!name) throw new Error(`Expected XML name at offset ${pos}`);
    return name;
  }

  function parseElement(depth: number): { name: string; value: unknown } {
    if (depth > MAX_XML_DEPTH) {
      throw new Error(`XML nesting depth limit exceeded (${MAX_XML_DEPTH})`);
    }
    skipWs();
    if (src[pos] !== '<') throw new Error(`Expected '<' at offset ${pos}`);
    pos++;
    const tagName = readName();

    const attrs: Record<string, string> = Object.create(null);
    let hasAttrs = false;
    while (pos < src.length) {
      skipWs();
      if (src.startsWith('/>', pos)) {
        pos += 2;
        return { name: tagName, value: hasAttrs ? sanitizeDataObject(attrs) : '' };
      }
      if (src[pos] === '>') {
        pos++;
        break;
      }
      const attrName = readName();
      skipWs();
      if (src[pos] !== '=') throw new Error(`Expected '=' after attribute "${attrName}" at offset ${pos}`);
      pos++;
      skipWs();
      const quote = src[pos];
      if (quote !== '"' && quote !== "'") throw new Error(`Expected quoted value for attribute "${attrName}"`);
      pos++;
      const valStart = pos;
      while (pos < src.length && src[pos] !== quote) pos++;
      if (pos >= src.length) throw new Error(`Unterminated attribute value for "${attrName}"`);
      const attrVal = decodeXmlEntities(src.slice(valStart, pos));
      pos++;
      if (!isProtoKey(attrName)) {
        attrs[`@${attrName}`] = attrVal;
        hasAttrs = true;
      }
    }

    const children: Array<{ name: string; value: unknown }> = [];
    let textParts = '';

    while (pos < src.length) {
      if (src.startsWith('</', pos)) {
        pos += 2;
        const closeName = readName();
        skipWs();
        if (src[pos] !== '>') throw new Error(`Expected '>' after closing tag </${closeName}`);
        pos++;
        if (closeName !== tagName) {
          throw new Error(`Mismatched XML closing tag: expected </${tagName}>, got </${closeName}>`);
        }
        break;
      }
      if (src.startsWith('<![CDATA[', pos)) {
        const endCdata = src.indexOf(']]>', pos + 9);
        if (endCdata === -1) throw new Error('Unterminated CDATA section');
        textParts += src.slice(pos + 9, endCdata);
        pos = endCdata + 3;
        continue;
      }
      if (src[pos] === '<') {
        children.push(parseElement(depth + 1));
        continue;
      }
      const nextTag = src.indexOf('<', pos);
      if (nextTag === -1) throw new Error(`Unclosed XML tag <${tagName}>`);
      textParts += decodeXmlEntities(src.slice(pos, nextTag));
      pos = nextTag;
    }

    const trimmedText = textParts.trim();
    if (children.length === 0 && !hasAttrs) {
      return { name: tagName, value: coerceXmlScalar(trimmedText) };
    }
    const nodeObj: Record<string, unknown> = Object.create(null);
    if (hasAttrs) {
      for (const [k, v] of Object.entries(attrs)) {
        nodeObj[k] = v;
      }
    }
    for (const ch of children) {
      if (isProtoKey(ch.name)) continue;
      if (Object.prototype.hasOwnProperty.call(nodeObj, ch.name)) {
        const existing = nodeObj[ch.name];
        if (Array.isArray(existing)) existing.push(ch.value);
        else nodeObj[ch.name] = [existing, ch.value];
      } else {
        nodeObj[ch.name] = ch.value;
      }
    }
    if (trimmedText) {
      nodeObj['#text'] = coerceXmlScalar(trimmedText);
    }
    return { name: tagName, value: sanitizeDataObject(nodeObj) };
  }

  const root = parseElement(0);
  if (isProtoKey(root.name)) throw new Error(`Invalid XML root tag: ${root.name}`);
  const rootObj: Record<string, unknown> = Object.create(null);
  rootObj[root.name] = root.value;
  return sanitizeDataObject(rootObj);
}

function sanitizeXmlTagName(key: string): string {
  const clean = key.replace(/[^A-Za-z0-9_.-]/g, '_');
  if (!clean || /^[^A-Za-z_]/.test(clean)) return `n_${clean || 'item'}`;
  return clean;
}

export function stringifyXml(value: unknown, rootName = 'root', indentSize = 2): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];

  function emit(tagRaw: string, val: unknown, depth: number): void {
    const tag = sanitizeXmlTagName(tagRaw);
    const pad = indentSize > 0 ? ' '.repeat(depth * indentSize) : '';

    if (val === null || val === undefined) {
      lines.push(`${pad}<${tag} />`);
      return;
    }
    if (Array.isArray(val)) {
      if (val.length === 0) {
        lines.push(`${pad}<${tag} />`);
        return;
      }
      for (const item of val) emit(tag, item, depth);
      return;
    }
    if (typeof val !== 'object') {
      lines.push(`${pad}<${tag}>${escapeXmlText(String(val))}</${tag}>`);
      return;
    }

    const rec = val as Record<string, unknown>;
    const attrPairs: string[] = [];
    const childEntries: Array<[string, unknown]> = [];
    let textVal: unknown;

    for (const [k, v] of Object.entries(rec)) {
      if (k.startsWith('@') && k.length > 1) {
        attrPairs.push(`${sanitizeXmlTagName(k.slice(1))}="${escapeXmlText(String(v ?? ''))}"`);
      } else if (k === '#text') {
        textVal = v;
      } else {
        childEntries.push([k, v]);
      }
    }

    const attrStr = attrPairs.length ? ` ${attrPairs.join(' ')}` : '';
    if (childEntries.length === 0 && textVal === undefined) {
      lines.push(`${pad}<${tag}${attrStr} />`);
      return;
    }
    if (childEntries.length === 0 && textVal !== undefined) {
      lines.push(`${pad}<${tag}${attrStr}>${escapeXmlText(String(textVal))}</${tag}>`);
      return;
    }
    lines.push(`${pad}<${tag}${attrStr}>`);
    if (textVal !== undefined) {
      lines.push(`${indentSize > 0 ? ' '.repeat((depth + 1) * indentSize) : ''}${escapeXmlText(String(textVal))}`);
    }
    for (const [ck, cv] of childEntries) {
      emit(ck, cv, depth + 1);
    }
    lines.push(`${pad}</${tag}>`);
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value as Record<string, unknown>);
    if (keys.length === 1 && !keys[0]!.startsWith('@') && keys[0] !== '#text') {
      const onlyKey = keys[0]!;
      emit(onlyKey, (value as Record<string, unknown>)[onlyKey], 0);
      return lines.join(indentSize > 0 ? '\n' : '');
    }
  }
  emit(rootName, value, 0);
  return lines.join(indentSize > 0 ? '\n' : '');
}

// ─────────────────────────────────────────────────────────────────────────────
// Unified Data Converter
// ─────────────────────────────────────────────────────────────────────────────

export function convertData(
  input: string,
  from: Exclude<DataFormat, 'typescript' | 'jsonschema'>,
  to: DataFormat,
  options: { indent?: number; sortKeys?: boolean; minify?: boolean } = {},
): string {
  let data: unknown;
  switch (from) {
    case 'json':
      data = safeDataJsonParse(input);
      break;
    case 'yaml':
      data = parseYaml(input);
      break;
    case 'toml':
      data = parseToml(input);
      break;
    case 'csv':
      data = parseCsv(input);
      break;
    case 'xml':
      data = parseXml(input);
      break;
    case 'query':
      data = parseQueryString(input);
      break;
    default:
      throw new Error(`Unsupported source format: ${String(from)}`);
  }

  if (options.sortKeys) {
    data = sortKeysDeep(data);
  }

  const indent = options.minify ? 0 : (options.indent ?? 2);
  switch (to) {
    case 'json':
      return JSON.stringify(data, null, indent);
    case 'yaml':
      return stringifyYaml(data);
    case 'toml':
      return stringifyToml(data);
    case 'csv':
      return stringifyCsv(data);
    case 'xml':
      return stringifyXml(data, 'root', indent);
    case 'query':
      return stringifyQueryString(data);
    case 'typescript':
      return generateTypeScriptInterfaces(data);
    case 'jsonschema':
      return JSON.stringify(generateJsonSchema(data), null, 2);
    default:
      throw new Error(`Unsupported target format: ${String(to)}`);
  }
}

function sortKeysDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortKeysDeep);
  if (val && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      if (isProtoKey(k)) continue;
      Object.defineProperty(sorted, k, {
        value: sortKeysDeep((val as Record<string, unknown>)[k]),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return sorted;
  }
  return val;
}

// ─────────────────────────────────────────────────────────────────────────────
// Lightweight JSONPath Evaluator ($.a.b[0], $.items[*].name, $..key)
// ─────────────────────────────────────────────────────────────────────────────

export function queryJsonPath(data: unknown, expression: string): unknown[] {
  const expr = expression.trim();
  if (!expr || expr === '$') return [data];

  const normalized = expr.startsWith('$') ? expr.slice(1) : expr;
  const tokens: Array<{ type: 'prop' | 'wildcard' | 'index' | 'recursive'; value: string }> = [];
  let i = 0;
  while (i < normalized.length) {
    if (normalized.startsWith('..', i)) {
      i += 2;
      let name = '';
      while (i < normalized.length && !'.['.includes(normalized[i]!)) {
        name += normalized[i]!;
        i++;
      }
      if (name) tokens.push({ type: 'recursive', value: name });
    } else if (normalized[i] === '.') {
      i++;
      if (normalized[i] === '*') {
        tokens.push({ type: 'wildcard', value: '*' });
        i++;
      } else {
        let name = '';
        while (i < normalized.length && !'.['.includes(normalized[i]!)) {
          name += normalized[i]!;
          i++;
        }
        if (name) tokens.push({ type: 'prop', value: name });
      }
    } else if (normalized[i] === '[') {
      const end = normalized.indexOf(']', i);
      if (end === -1) throw new Error('Unclosed "[" in JSONPath expression');
      const inner = normalized.slice(i + 1, end).trim();
      i = end + 1;
      if (inner === '*') {
        tokens.push({ type: 'wildcard', value: '*' });
      } else if (/^-?\d+$/.test(inner)) {
        tokens.push({ type: 'index', value: inner });
      } else {
        tokens.push({ type: 'prop', value: stripQuotes(inner) });
      }
    } else {
      let name = '';
      while (i < normalized.length && !'.['.includes(normalized[i]!)) {
        name += normalized[i]!;
        i++;
      }
      if (name) tokens.push({ type: 'prop', value: name });
    }
  }

  let results: unknown[] = [data];
  for (const tok of tokens) {
    const next: unknown[] = [];
    for (const item of results) {
      if (item === null || typeof item !== 'object') continue;
      if (tok.type === 'prop') {
        if (
          !Array.isArray(item) &&
          !isDangerousKey(tok.value) &&
          Object.prototype.hasOwnProperty.call(item, tok.value)
        ) {
          next.push((item as Record<string, unknown>)[tok.value]);
        }
      } else if (tok.type === 'index') {
        if (Array.isArray(item)) {
          const idx = Number(tok.value);
          const resolved = idx < 0 ? item.length + idx : idx;
          if (resolved >= 0 && resolved < item.length) next.push(item[resolved]);
        }
      } else if (tok.type === 'wildcard') {
        if (Array.isArray(item)) next.push(...item);
        else next.push(...Object.values(item as Record<string, unknown>));
      } else if (tok.type === 'recursive') {
        collectRecursive(item, tok.value, next);
      }
    }
    results = next;
  }
  return results;
}

function collectRecursive(node: unknown, key: string, acc: unknown[], depth = 0): void {
  if (depth > 32 || !node || typeof node !== 'object' || isDangerousKey(key)) return;
  if (Array.isArray(node)) {
    for (const el of node) collectRecursive(el, key, acc, depth + 1);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(obj, key)) acc.push(obj[key]);
  for (const val of Object.values(obj)) {
    collectRecursive(val, key, acc, depth + 1);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SQL Formatter (Preserves strings/comments, formats major clauses cleanly)
// ─────────────────────────────────────────────────────────────────────────────

const SQL_CLAUSE_BREAKS = [
  'LEFT OUTER JOIN',
  'RIGHT OUTER JOIN',
  'FULL OUTER JOIN',
  'INNER JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'CROSS JOIN',
  'ORDER BY',
  'GROUP BY',
  'INSERT INTO',
  'DELETE FROM',
  'UNION ALL',
  'SELECT',
  'FROM',
  'WHERE',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'VALUES',
  'UPDATE',
  'SET',
  'JOIN',
  'UNION',
  'RETURNING',
];

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'AS', 'ON',
  'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'GROUP', 'BY',
  'ORDER', 'ASC', 'DESC', 'HAVING', 'LIMIT', 'OFFSET', 'DISTINCT', 'UNION',
  'ALL', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE',
  'TABLE', 'INDEX', 'DROP', 'ALTER', 'ADD', 'PRIMARY', 'KEY', 'FOREIGN',
  'REFERENCES', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'COUNT', 'SUM', 'AVG',
  'MIN', 'MAX', 'COALESCE', 'LIKE', 'ILIKE', 'BETWEEN', 'EXISTS', 'RETURNING',
  'WITH', 'TRUE', 'FALSE',
]);

export function formatSql(sql: string): string {
  // Mask single-quoted and double-quoted literals so formatting never mutates data
  const placeholders: string[] = [];
  const masked = sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"/g, (match) => {
    const id = `__SQL_STR_${placeholders.length}__`;
    placeholders.push(match);
    return id;
  });

  let normalized = masked.replace(/\s+/g, ' ').trim();
  // Uppercase SQL keywords
  normalized = normalized.replace(/\b[A-Za-z_]+\b/g, (word) => {
    const up = word.toUpperCase();
    return SQL_KEYWORDS.has(up) ? up : word;
  });

  for (const clause of SQL_CLAUSE_BREAKS) {
    const re = new RegExp(`\\s+${clause.replace(/\s+/g, '\\s+')}\\b`, 'g');
    normalized = normalized.replace(re, `\n${clause}`);
  }
  normalized = normalized
    .replace(/\s+(AND|OR)\b/g, '\n  $1')
    .replace(/,\s*/g, ',\n  ');

  // Restore literals
  return normalized.replace(/__SQL_STR_(\d+)__/g, (_, i: string) => placeholders[Number(i)] ?? '');
}

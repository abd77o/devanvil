import { isProtoKey, sanitizeDataObject } from '../security.js';
import { findUnquotedChar, splitTopLevel, stripHashComment, stripQuotes } from './helpers.js';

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
    const line = stripHashComment(rawLine).trim();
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

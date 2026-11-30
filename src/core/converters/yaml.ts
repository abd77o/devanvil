import { isProtoKey, safeDataJsonParse, sanitizeDataObject } from '../security.js';
import { findUnquotedChar, splitTopLevel, stripHashComment, stripQuotes } from './helpers.js';

const MAX_YAML_ANCHORS = 128;
const MAX_YAML_ALIAS_EXPANSIONS = 256;
const MAX_YAML_CLONE_NODES = 10_000;
const ANCHOR_RE = /^&([A-Za-z0-9_.-]+)(?:\s+(.*))?$/;
const ALIAS_RE = /^\*([A-Za-z0-9_.-]+)$/;

function extractLeadingAnchor(valRaw: string): { anchor?: string; rest: string } {
  const m = ANCHOR_RE.exec(valRaw);
  if (!m) return { rest: valRaw };
  return { anchor: m[1]!, rest: (m[2] ?? '').trim() };
}

interface YamlLine {
  indent: number;
  text: string;
  raw: string;
  rawIdx: number;
}

export function parseYaml(input: string): unknown {
  const rawLines = input.replace(/\r\n/g, '\n').split('\n');
  const lines: YamlLine[] = [];
  for (let r = 0; r < rawLines.length; r++) {
    const raw = rawLines[r]!;
    const cleaned = stripHashComment(raw);
    const trimmed = cleaned.trim();
    if (!trimmed || trimmed === '---' || trimmed === '...') continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, text: trimmed, raw, rawIdx: r });
  }
  if (lines.length === 0) return {};

  const anchors = new Map<string, unknown>();
  let aliasExpansions = 0;
  let totalClonedNodes = 0;
  let idx = 0;

  function registerAnchor(name: string, value: unknown): void {
    if (!anchors.has(name) && anchors.size >= MAX_YAML_ANCHORS) {
      throw new Error(`YAML anchor limit exceeded (max ${MAX_YAML_ANCHORS})`);
    }
    anchors.set(name, value);
  }

  function deepCloneSafe(val: unknown, depth = 0): unknown {
    if (depth > 64) throw new Error('YAML alias nesting depth limit exceeded (max 64)');
    totalClonedNodes++;
    if (totalClonedNodes > MAX_YAML_CLONE_NODES) {
      throw new Error('YAML alias expansion node limit exceeded (potential YAML bomb)');
    }
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) {
      return val.map((item) => deepCloneSafe(item, depth + 1));
    }
    const out: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (isProtoKey(k)) continue;
      out[k] = deepCloneSafe(v, depth + 1);
    }
    return out;
  }

  function resolveAlias(name: string): unknown {
    if (!anchors.has(name)) {
      throw new Error(`Unknown YAML alias: *${name}`);
    }
    aliasExpansions++;
    if (aliasExpansions > MAX_YAML_ALIAS_EXPANSIONS) {
      throw new Error('YAML alias expansion limit exceeded (potential YAML bomb)');
    }
    return deepCloneSafe(anchors.get(name));
  }

  function applyMerge(
    target: Record<string, unknown>,
    explicitKeys: Set<string>,
    mergeVal: unknown,
  ): void {
    const sources = Array.isArray(mergeVal) ? mergeVal : [mergeVal];
    for (const src of sources) {
      if (!src || typeof src !== 'object' || Array.isArray(src)) {
        throw new Error('YAML merge key (<<) requires a mapping or sequence of mappings');
      }
      for (const [mk, mv] of Object.entries(src as Record<string, unknown>)) {
        if (isProtoKey(mk)) continue;
        if (!explicitKeys.has(mk) && !(mk in target)) {
          target[mk] = deepCloneSafe(mv);
        }
      }
    }
  }

  function parseYamlScalar(raw: string): unknown {
    const s = raw.trim();
    if (s === '' || s === 'null' || s === '~' || s === 'Null' || s === 'NULL') return null;
    if (s === 'true' || s === 'True' || s === 'TRUE') return true;
    if (s === 'false' || s === 'False' || s === 'FALSE') return false;

    const aliasMatch = ALIAS_RE.exec(s);
    if (aliasMatch) {
      return resolveAlias(aliasMatch[1]!);
    }
    const anchorInfo = extractLeadingAnchor(s);
    if (anchorInfo.anchor) {
      const innerVal = anchorInfo.rest ? parseYamlScalar(anchorInfo.rest) : null;
      registerAnchor(anchorInfo.anchor, innerVal);
      return innerVal;
    }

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
          const explicitKeys = new Set<string>();
          if (!inner) return {};
          for (const pair of splitTopLevel(inner, ',')) {
            const colonIdx = findUnquotedChar(pair, ':');
            if (colonIdx > 0) {
              const k = stripQuotes(pair.slice(0, colonIdx).trim());
              if (isProtoKey(k)) continue;
              const v = parseYamlScalar(pair.slice(colonIdx + 1));
              if (k === '<<') {
                applyMerge(obj, explicitKeys, v);
              } else {
                explicitKeys.add(k);
                obj[k] = v;
              }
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

  function parseValueWithAnchor(
    valRaw: string,
    parentIndent: number,
    rawIdx: number,
    depth: number,
    allowSameIndentSeq: boolean,
  ): unknown {
    const { anchor, rest } = extractLeadingAnchor(valRaw);
    let parsedVal: unknown;
    if (/^[|>][+-]?$/.test(rest)) {
      parsedVal = readMultiline(parentIndent, rest.startsWith('>'), rawIdx, rest);
    } else if (rest !== '') {
      parsedVal = parseYamlScalar(rest);
    } else if (idx < lines.length && lines[idx]!.indent > parentIndent) {
      parsedVal = parseBlock(lines[idx]!.indent, depth + 1);
    } else if (
      allowSameIndentSeq &&
      idx < lines.length &&
      lines[idx]!.indent === parentIndent &&
      (lines[idx]!.text.startsWith('- ') || lines[idx]!.text === '-')
    ) {
      parsedVal = parseSequence(parentIndent, depth + 1);
    } else {
      parsedVal = null;
    }
    if (anchor) {
      registerAnchor(anchor, parsedVal);
    }
    return parsedVal;
  }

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

      const rawRest = line.text === '-' ? '' : line.text.slice(2).trim();
      const { anchor: itemAnchor, rest } = extractLeadingAnchor(rawRest);
      idx++;
      let itemVal: unknown;
      if (!rest) {
        if (idx < lines.length && lines[idx]!.indent > seqIndent) {
          itemVal = parseBlock(lines[idx]!.indent, depth + 1);
        } else {
          itemVal = null;
        }
      } else if (/^[|>][+-]?$/.test(rest)) {
        itemVal = readMultiline(seqIndent, rest.startsWith('>'), line.rawIdx, rest);
      } else {
        const colonIdx = findUnquotedChar(rest, ':');
        const isInlineMap = colonIdx > 0 && (colonIdx === rest.length - 1 || rest[colonIdx + 1] === ' ');
        if (isInlineMap && !rest.startsWith('{') && !rest.startsWith('[')) {
          const itemObj: Record<string, unknown> = Object.create(null);
          const explicitKeys = new Set<string>();
          const k = stripQuotes(rest.slice(0, colonIdx).trim());
          const vRaw = rest.slice(colonIdx + 1).trim();
          const itemIndent = seqIndent + 2;
          const firstVal = parseValueWithAnchor(vRaw, itemIndent, line.rawIdx, depth, false);
          if (k === '<<') {
            applyMerge(itemObj, explicitKeys, firstVal);
          } else if (!isProtoKey(k)) {
            explicitKeys.add(k);
            itemObj[k] = firstVal;
          }
          while (idx < lines.length && lines[idx]!.indent >= itemIndent) {
            const sub = lines[idx]!;
            if (sub.indent === seqIndent && sub.text.startsWith('-')) break;
            const subColon = findUnquotedChar(sub.text, ':');
            if (subColon === -1) break;
            const subKey = stripQuotes(sub.text.slice(0, subColon).trim());
            const subVal = sub.text.slice(subColon + 1).trim();
            idx++;
            const parsedSubVal = parseValueWithAnchor(subVal, sub.indent, sub.rawIdx, depth, true);
            if (subKey === '<<') {
              applyMerge(itemObj, explicitKeys, parsedSubVal);
            } else if (!isProtoKey(subKey)) {
              explicitKeys.add(subKey);
              itemObj[subKey] = parsedSubVal;
            }
          }
          itemVal = itemObj;
        } else {
          itemVal = parseYamlScalar(rest);
        }
      }
      if (itemAnchor) {
        registerAnchor(itemAnchor, itemVal);
      }
      arr.push(itemVal);
    }
    return arr;
  }

  function readMultiline(parentIndent: number, folded: boolean, headerRawIdx: number, chompIndicator = '|'): string {
    // Scan directly over rawLines so `#` inside block scalars, relative indentation, and blank lines are preserved!
    const collected: Array<{ blank: boolean; raw: string; indent: number }> = [];
    let endRawIdx = headerRawIdx;

    for (let r = headerRawIdx + 1; r < rawLines.length; r++) {
      const rawLine = rawLines[r]!;
      if (rawLine.trim() === '') {
        collected.push({ blank: true, raw: '', indent: 0 });
        endRawIdx = r;
        continue;
      }
      const lineIndent = rawLine.length - rawLine.trimStart().length;
      if (lineIndent <= parentIndent) {
        break;
      }
      collected.push({ blank: false, raw: rawLine, indent: lineIndent });
      endRawIdx = r;
    }

    // Advance pre-parsed lines index past every line consumed by this block scalar
    while (idx < lines.length && lines[idx]!.rawIdx <= endRawIdx) {
      idx++;
    }

    // Determine block content indentation (minimum indent among non-blank lines)
    let contentIndent = Infinity;
    for (const item of collected) {
      if (!item.blank && item.indent < contentIndent) {
        contentIndent = item.indent;
      }
    }
    if (!Number.isFinite(contentIndent)) return '';

    // Trim trailing blank lines (unless chompIndicator ends with '+')
    const keepTrailing = chompIndicator.endsWith('+');
    let end = collected.length;
    if (!keepTrailing) {
      while (end > 0 && collected[end - 1]!.blank) end--;
    }

    const normalized = collected.slice(0, end).map((item) => (item.blank ? '' : item.raw.slice(contentIndent)));
    if (!folded) {
      return normalized.join('\n');
    }

    // Folded scalar (`>`): join adjacent non-empty non-more-indented lines with spaces, preserve blank-line paragraph breaks
    let out = '';
    for (let i = 0; i < normalized.length; i++) {
      const cur = normalized[i]!;
      if (i === 0) {
        out = cur;
      } else if (cur === '') {
        out += '\n';
      } else if (normalized[i - 1] === '') {
        out += `\n${cur}`;
      } else if (cur.startsWith(' ') || normalized[i - 1]!.startsWith(' ')) {
        out += `\n${cur}`;
      } else {
        out += ` ${cur}`;
      }
    }
    return out;
  }

  function parseMapping(mapIndent: number, depth = 0): Record<string, unknown> {
    if (depth > 64) throw new Error('YAML nesting depth limit exceeded (max 64)');
    const obj: Record<string, unknown> = Object.create(null);
    const explicitKeys = new Set<string>();
    while (idx < lines.length) {
      const line = lines[idx]!;
      if (line.indent < mapIndent) break;
      if (line.indent > mapIndent) {
        throw new Error(`Unexpected YAML indentation at line ${line.rawIdx + 1}: "${line.text}"`);
      }
      if (line.text.startsWith('- ') || line.text === '-') break;
      const colonIdx = findUnquotedChar(line.text, ':');
      if (colonIdx === -1) {
        throw new Error(`Invalid YAML mapping line: "${line.text}"`);
      }
      const key = stripQuotes(line.text.slice(0, colonIdx).trim());
      const valRaw = line.text.slice(colonIdx + 1).trim();
      idx++;
      const parsedVal = parseValueWithAnchor(valRaw, mapIndent, line.rawIdx, depth, true);
      if (key === '<<') {
        applyMerge(obj, explicitKeys, parsedVal);
      } else if (!isProtoKey(key)) {
        explicitKeys.add(key);
        obj[key] = parsedVal;
      }
    }
    return obj;
  }

  const root = parseBlock(lines[0]!.indent);
  if (idx < lines.length) {
    const leftover = lines[idx]!;
    throw new Error(`Unexpected trailing YAML content at line ${leftover.rawIdx + 1}: "${leftover.text}"`);
  }
  return sanitizeDataObject(root);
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

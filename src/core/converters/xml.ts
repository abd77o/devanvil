import { isProtoKey, sanitizeDataObject } from '../security.js';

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

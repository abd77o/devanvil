import { deflateSync, gunzipSync, gzipSync, inflateSync } from 'node:zlib';
import { DEFAULT_MAX_DECOMPRESS_BYTES } from './security.js';

export type EncodingCodec =
  | 'base64'
  | 'base64url'
  | 'hex'
  | 'url'
  | 'html'
  | 'unicode'
  | 'gzip-base64'
  | 'deflate-base64'
  | 'binary'
  | 'rot13';

const HTML_ENCODE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const HTML_NAMED_DECODE: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  copy: '\u00a9',
  reg: '\u00ae',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
};

function rot13(input: string): string {
  return input.replace(/[a-zA-Z]/g, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
  });
}

export function encodeText(input: string, codec: EncodingCodec): string {
  switch (codec) {
    case 'base64':
      return Buffer.from(input, 'utf8').toString('base64');
    case 'base64url':
      return Buffer.from(input, 'utf8').toString('base64url');
    case 'hex':
      return Buffer.from(input, 'utf8').toString('hex');
    case 'url':
      return encodeURIComponent(input);
    case 'html':
      return input.replace(/[&<>"']/g, (ch) => HTML_ENCODE_MAP[ch] ?? ch);
    case 'unicode': {
      let out = '';
      for (const ch of input) {
        const cp = ch.codePointAt(0)!;
        if (cp <= 0xffff) {
          out += `\\u${cp.toString(16).padStart(4, '0')}`;
        } else {
          out += `\\u{${cp.toString(16)}}`;
        }
      }
      return out;
    }
    case 'gzip-base64':
      return gzipSync(Buffer.from(input, 'utf8')).toString('base64');
    case 'deflate-base64':
      return deflateSync(Buffer.from(input, 'utf8')).toString('base64');
    case 'binary':
      return Array.from(Buffer.from(input, 'utf8'))
        .map((b) => b.toString(2).padStart(8, '0'))
        .join(' ');
    case 'rot13':
      return rot13(input);
    default:
      throw new Error(`Unsupported encoding codec: ${String(codec)}`);
  }
}

export function decodeText(
  input: string,
  codec: EncodingCodec,
  maxOutputBytes = DEFAULT_MAX_DECOMPRESS_BYTES,
): string {
  switch (codec) {
    case 'base64': {
      const cleaned = input.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 === 1) {
        throw new Error('Invalid Base64 input');
      }
      return Buffer.from(cleaned, 'base64').toString('utf8');
    }
    case 'base64url': {
      const cleaned = input.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9_-]*={0,2}$/.test(cleaned)) {
        throw new Error('Invalid Base64URL input');
      }
      return Buffer.from(cleaned, 'base64url').toString('utf8');
    }
    case 'hex': {
      const cleaned = input.replace(/[\s:,-]+/g, '').replace(/^0x/i, '');
      if (cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(cleaned)) {
        throw new Error('Invalid hexadecimal string');
      }
      return Buffer.from(cleaned, 'hex').toString('utf8');
    }
    case 'url':
      try {
        return decodeURIComponent(input.replace(/\+/g, '%20'));
      } catch {
        throw new Error('Malformed percent-encoded URL string');
      }
    case 'html':
      return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
          const code = parseInt(entity.slice(2), 16);
          return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
        }
        if (entity.startsWith('#')) {
          const code = parseInt(entity.slice(1), 10);
          return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
        }
        return Object.prototype.hasOwnProperty.call(HTML_NAMED_DECODE, entity) ? HTML_NAMED_DECODE[entity]! : match;
      });
    case 'unicode':
      return input.replace(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})/g, (match, braced: string, fixed: string) => {
        const hex = braced || fixed;
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
      });
    case 'gzip-base64': {
      const buf = Buffer.from(input.replace(/\s+/g, ''), 'base64');
      // Guard against zip-bomb payloads using maxOutputLength
      const out = gunzipSync(buf, { maxOutputLength: maxOutputBytes });
      return out.toString('utf8');
    }
    case 'deflate-base64': {
      const buf = Buffer.from(input.replace(/\s+/g, ''), 'base64');
      const out = inflateSync(buf, { maxOutputLength: maxOutputBytes });
      return out.toString('utf8');
    }
    case 'binary': {
      const tokens = input.trim().split(/\s+/).filter(Boolean);
      const bytes: number[] = [];
      for (const tok of tokens) {
        if (!/^[01]{1,8}$/.test(tok)) {
          throw new Error(`Invalid binary byte token: "${tok}"`);
        }
        bytes.push(parseInt(tok, 2));
      }
      return Buffer.from(bytes).toString('utf8');
    }
    case 'rot13':
      return rot13(input);
    default:
      throw new Error(`Unsupported decoding codec: ${String(codec)}`);
  }
}

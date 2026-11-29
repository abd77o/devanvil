import * as crypto from 'node:crypto';
import { decodeJwt } from './jwt.js';
import { isDangerousKey, timingSafeEqualStr } from './security.js';

type DecodedJwt = ReturnType<typeof decodeJwt>;

// ─────────────────────────────────────────────────────────────────────────────
// 1. OAuth 2.0 / OIDC PKCE (RFC 7636) Generator, Verifier & Callback Debugger
// ─────────────────────────────────────────────────────────────────────────────

export interface PkceBundle {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  state: string;
  nonce: string;
  authorizationUrl?: string;
}

export interface PkceGenerateOptions {
  verifierLength?: number;
  authorizationEndpoint?: string;
  clientId?: string;
  redirectUri?: string;
  scope?: string;
  audience?: string;
}

export interface OAuthCallbackAnalysis {
  valid: boolean;
  hasError: boolean;
  error?: string;
  errorDescription?: string;
  code?: string;
  state?: string;
  stateMatches?: boolean;
  tokenType?: string;
  expiresIn?: string;
  scope?: string;
  decodedIdToken?: DecodedJwt;
  decodedAccessToken?: DecodedJwt;
  nonceMatches?: boolean;
  pkceChallengeVerified?: boolean;
  securityFindings: Array<{ severity: 'pass' | 'warn' | 'fail'; message: string }>;
}

export function computePkceS256Challenge(codeVerifier: string): string {
  if (codeVerifier.length < 43 || codeVerifier.length > 128) {
    throw new Error('RFC 7636 code_verifier length must be between 43 and 128 characters');
  }
  return crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
}

export function generatePkceBundle(options: PkceGenerateOptions = {}): PkceBundle {
  const len = Math.min(Math.max(Math.trunc(options.verifierLength ?? 64), 43), 128);
  // RFC 7636 unreserved characters (base64url produces [A-Za-z0-9-_])
  const codeVerifier = crypto.randomBytes(96).toString('base64url').slice(0, len);
  const codeChallenge = computePkceS256Challenge(codeVerifier);
  const state = crypto.randomBytes(18).toString('base64url');
  const nonce = crypto.randomBytes(18).toString('base64url');

  let authorizationUrl: string | undefined;
  if (options.authorizationEndpoint && options.authorizationEndpoint.trim()) {
    const u = new URL(options.authorizationEndpoint.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      throw new Error('Authorization endpoint must use https:// or http://');
    }
    u.searchParams.set('response_type', 'code');
    if (options.clientId) u.searchParams.set('client_id', options.clientId);
    if (options.redirectUri) u.searchParams.set('redirect_uri', options.redirectUri);
    u.searchParams.set('scope', options.scope?.trim() || 'openid profile email');
    u.searchParams.set('state', state);
    u.searchParams.set('nonce', nonce);
    u.searchParams.set('code_challenge', codeChallenge);
    u.searchParams.set('code_challenge_method', 'S256');
    if (options.audience) u.searchParams.set('audience', options.audience);
    authorizationUrl = u.toString();
  }

  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
    state,
    nonce,
    ...(authorizationUrl ? { authorizationUrl } : {}),
  };
}

export function analyzeOAuthCallback(
  callbackUrl: string,
  expected: { state?: string; nonce?: string; codeVerifier?: string; codeChallenge?: string } = {},
): OAuthCallbackAnalysis {
  const trimmed = callbackUrl.trim();
  if (!trimmed) throw new Error('Callback URL is required');
  const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://callback.local/?${trimmed.replace(/^[?#]/, '')}`);

  const params = new URLSearchParams(parsed.search);
  if (parsed.hash && parsed.hash.length > 1) {
    const hashParams = new URLSearchParams(parsed.hash.slice(1));
    hashParams.forEach((v, k) => {
      if (!params.has(k)) params.set(k, v);
    });
  }

  const securityFindings: Array<{ severity: 'pass' | 'warn' | 'fail'; message: string }> = [];
  const error = params.get('error') ?? undefined;
  const errorDescription = params.get('error_description') ?? undefined;
  const code = params.get('code') ?? undefined;
  const state = params.get('state') ?? undefined;
  const idTokenRaw = params.get('id_token') ?? undefined;
  const accessTokenRaw = params.get('access_token') ?? undefined;

  if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    securityFindings.push({
      severity: 'fail',
      message: 'Non-localhost redirect URI uses plaintext HTTP instead of HTTPS.',
    });
  }

  let stateMatches: boolean | undefined;
  if (expected.state) {
    stateMatches = typeof state === 'string' && timingSafeEqualStr(state, expected.state);
    securityFindings.push({
      severity: stateMatches ? 'pass' : 'fail',
      message: stateMatches
        ? 'CSRF state parameter matches expected value.'
        : 'CSRF WARNING: callback state does NOT match expected state!',
    });
  } else if (!state) {
    securityFindings.push({
      severity: 'warn',
      message: 'No "state" parameter present — CSRF protection cannot be verified.',
    });
  }

  let pkceChallengeVerified: boolean | undefined;
  if (expected.codeVerifier && expected.codeChallenge) {
    try {
      const computed = computePkceS256Challenge(expected.codeVerifier);
      pkceChallengeVerified = computed === expected.codeChallenge;
      securityFindings.push({
        severity: pkceChallengeVerified ? 'pass' : 'fail',
        message: pkceChallengeVerified
          ? 'PKCE S256 code_verifier matches code_challenge.'
          : 'PKCE mismatch: SHA256(code_verifier) does not equal code_challenge.',
      });
    } catch (err) {
      pkceChallengeVerified = false;
      securityFindings.push({ severity: 'fail', message: (err as Error).message });
    }
  }

  let decodedIdToken: DecodedJwt | undefined;
  let nonceMatches: boolean | undefined;
  if (idTokenRaw && idTokenRaw.split('.').length === 3) {
    try {
      decodedIdToken = decodeJwt(idTokenRaw);
      if (expected.nonce) {
        nonceMatches = decodedIdToken.payload.nonce === expected.nonce;
        securityFindings.push({
          severity: nonceMatches ? 'pass' : 'fail',
          message: nonceMatches
            ? 'OIDC id_token nonce matches expected value (replay protected).'
            : 'OIDC WARNING: id_token nonce mismatch!',
        });
      }
    } catch {
      securityFindings.push({ severity: 'warn', message: 'id_token present but could not be decoded as JWT.' });
    }
  }

  let decodedAccessToken: DecodedJwt | undefined;
  if (accessTokenRaw) {
    if (parsed.hash.includes('access_token=')) {
      securityFindings.push({
        severity: 'warn',
        message: 'Implicit Flow detected (access_token in URL fragment). Prefer Authorization Code + PKCE (S256).',
      });
    }
    if (accessTokenRaw.split('.').length === 3) {
      try {
        decodedAccessToken = decodeJwt(accessTokenRaw);
      } catch {
        // Opaque access token
      }
    }
  }

  if (code) {
    securityFindings.push({ severity: 'pass', message: 'Authorization code received cleanly.' });
  }

  const hasFail = securityFindings.some((f) => f.severity === 'fail');
  return {
    valid: !error && !hasFail,
    hasError: Boolean(error),
    error,
    errorDescription,
    code,
    state,
    stateMatches,
    tokenType: params.get('token_type') ?? undefined,
    expiresIn: params.get('expires_in') ?? undefined,
    scope: params.get('scope') ?? undefined,
    decodedIdToken,
    decodedAccessToken,
    nonceMatches,
    pkceChallengeVerified,
    securityFindings,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Zero-Dependency Protobuf Binary Wire Decoder & Lightweight .proto Mapper
// ─────────────────────────────────────────────────────────────────────────────

export type ProtoWireTypeName = 'varint' | 'fixed64' | 'length-delimited' | 'start-group' | 'end-group' | 'fixed32';

export interface DecodedProtoField {
  fieldNumber: number;
  wireType: number;
  wireTypeName: ProtoWireTypeName;
  fieldName?: string;
  schemaType?: string;
  value: unknown;
  alternatives?: Record<string, unknown>;
  nested?: DecodedProtoField[];
}

export interface ProtobufDecodeResult {
  byteLength: number;
  inputEncoding: 'hex' | 'base64';
  fields: DecodedProtoField[];
  mappedObject?: Record<string, unknown>;
  schemaMessage?: string;
}

interface ProtoFieldDef {
  number: number;
  name: string;
  type: string;
  repeated: boolean;
}

interface ProtoMessageDef {
  name: string;
  fields: Map<number, ProtoFieldDef>;
}

const WIRE_TYPE_NAMES: Record<number, ProtoWireTypeName> = {
  0: 'varint',
  1: 'fixed64',
  2: 'length-delimited',
  3: 'start-group',
  4: 'end-group',
  5: 'fixed32',
};

function parseProtoSchema(protoText: string): Map<string, ProtoMessageDef> {
  const cleaned = protoText.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const messages = new Map<string, ProtoMessageDef>();
  const msgRe = /\bmessage\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = msgRe.exec(cleaned)) !== null) {
    const msgName = m[1]!;
    const body = m[2] ?? '';
    const fields = new Map<number, ProtoFieldDef>();
    const fieldRe = /(?:(repeated|optional|required)\s+)?([A-Za-z0-9_.]+)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(\d+)\s*(?:\[[^\]]*\])?\s*;/g;
    let fm: RegExpExecArray | null;
    while ((fm = fieldRe.exec(body)) !== null) {
      const num = Number(fm[4]);
      fields.set(num, {
        number: num,
        name: fm[3]!,
        type: fm[2]!,
        repeated: fm[1] === 'repeated',
      });
    }
    messages.set(msgName, { name: msgName, fields });
  }
  return messages;
}

function readVarint(buf: Buffer, offset: number): { value: bigint; nextOffset: number } {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const byte = BigInt(buf[pos]!);
    result |= (byte & 0x7fn) << shift;
    pos++;
    if ((byte & 0x80n) === 0n) {
      return { value: result, nextOffset: pos };
    }
    shift += 7n;
    if (shift > 63n) throw new Error(`Malformed varint (>10 bytes) at offset ${offset}`);
  }
  throw new Error(`Truncated varint at offset ${offset}`);
}

function decodeZigZag(n: bigint): bigint {
  return (n >> 1n) ^ -(n & 1n);
}

function isLikelyPrintableUtf8(buf: Buffer): boolean {
  if (buf.length === 0) return true;
  const text = buf.toString('utf8');
  if (text.includes('\uFFFD')) return false;
  let printable = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127)) printable++;
  }
  return printable / text.length >= 0.9;
}

function bigIntToSafeJson(n: bigint): number | string {
  if (n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(n);
  }
  return n.toString();
}

function decodeBufferInternal(
  buf: Buffer,
  schemas: Map<string, ProtoMessageDef>,
  msgDef?: ProtoMessageDef,
  depth = 0,
): DecodedProtoField[] {
  if (depth > 8) throw new Error('Protobuf nesting depth limit exceeded');
  const fields: DecodedProtoField[] = [];
  let pos = 0;

  while (pos < buf.length) {
    const tagRes = readVarint(buf, pos);
    pos = tagRes.nextOffset;
    const fieldBig = tagRes.value >> 3n;
    const wireType = Number(tagRes.value & 7n);
    const wireTypeName = WIRE_TYPE_NAMES[wireType];
    // Official Protobuf field numbers are 1..536,870,911 (2^29 - 1)
    if (!wireTypeName || fieldBig <= 0n || fieldBig > 536_870_911n) {
      throw new Error(`Invalid Protobuf tag (field=${fieldBig.toString()}, wireType=${wireType}) at offset ${pos}`);
    }
    const fieldNumber = Number(fieldBig);

    const def = msgDef?.fields.get(fieldNumber);
    const entry: DecodedProtoField = {
      fieldNumber,
      wireType,
      wireTypeName,
      ...(def ? { fieldName: def.name, schemaType: def.type } : {}),
      value: null,
    };

    if (wireType === 0) {
      const v = readVarint(buf, pos);
      pos = v.nextOffset;
      const unsigned = bigIntToSafeJson(v.value);
      const zigZag = bigIntToSafeJson(decodeZigZag(v.value));
      if (def?.type === 'bool') {
        entry.value = v.value !== 0n;
      } else if (def?.type === 'sint32' || def?.type === 'sint64') {
        entry.value = zigZag;
      } else {
        entry.value = unsigned;
      }
      entry.alternatives = { uint: unsigned, sintZigZag: zigZag, bool: v.value !== 0n };
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) throw new Error(`Truncated fixed64 at offset ${pos}`);
      const sub = buf.subarray(pos, pos + 8);
      pos += 8;
      const dbl = sub.readDoubleLE(0);
      const u64 = bigIntToSafeJson(sub.readBigUInt64LE(0));
      const i64 = bigIntToSafeJson(sub.readBigInt64LE(0));
      entry.value = def?.type === 'double' ? dbl : def?.type === 'sfixed64' ? i64 : u64;
      entry.alternatives = { fixed64: u64, sfixed64: i64, double: dbl };
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) throw new Error(`Truncated fixed32 at offset ${pos}`);
      const sub = buf.subarray(pos, pos + 4);
      pos += 4;
      const flt = Math.round(sub.readFloatLE(0) * 1e6) / 1e6;
      const u32 = sub.readUInt32LE(0);
      const i32 = sub.readInt32LE(0);
      entry.value = def?.type === 'float' ? flt : def?.type === 'sfixed32' ? i32 : u32;
      entry.alternatives = { fixed32: u32, sfixed32: i32, float: flt };
    } else if (wireType === 2) {
      const lenRes = readVarint(buf, pos);
      pos = lenRes.nextOffset;
      const len = Number(lenRes.value);
      if (len < 0 || pos + len > buf.length) {
        throw new Error(`Length-delimited field #${fieldNumber} overflows buffer (${len} bytes)`);
      }
      const slice = buf.subarray(pos, pos + len);
      pos += len;

      const subMsgDef = def ? schemas.get(def.type.split('.').pop() ?? '') : undefined;
      if (subMsgDef) {
        entry.nested = decodeBufferInternal(slice, schemas, subMsgDef, depth + 1);
        entry.value = buildMappedObject(entry.nested);
      } else if (def?.type === 'string') {
        entry.value = slice.toString('utf8');
      } else if (def?.type === 'bytes') {
        entry.value = slice.toString('base64');
        entry.alternatives = { hex: slice.toString('hex') };
      } else {
        // Heuristic: try UTF-8 text first, else attempt embedded Protobuf submessage
        if (isLikelyPrintableUtf8(slice) && slice.length > 0) {
          entry.value = slice.toString('utf8');
          entry.alternatives = { hex: slice.toString('hex'), base64: slice.toString('base64') };
        } else {
          let nestedDecoded: DecodedProtoField[] | undefined;
          if (slice.length >= 2) {
            try {
              nestedDecoded = decodeBufferInternal(slice, schemas, undefined, depth + 1);
            } catch {
              nestedDecoded = undefined;
            }
          }
          if (nestedDecoded && nestedDecoded.length > 0) {
            entry.nested = nestedDecoded;
            entry.value = buildMappedObject(nestedDecoded);
          } else {
            entry.value = slice.toString('hex');
            entry.alternatives = { base64: slice.toString('base64'), bytes: slice.length };
          }
        }
      }
    } else {
      throw new Error(`Legacy Protobuf wireType ${wireType} (groups) is not supported`);
    }

    fields.push(entry);
  }

  return fields;
}

function buildMappedObject(fields: DecodedProtoField[]): Record<string, unknown> {
  const out: Record<string, unknown> = Object.create(null);
  for (const f of fields) {
    const rawKey = f.fieldName ?? `field_${f.fieldNumber}`;
    const key = isDangerousKey(rawKey) ? `field_${f.fieldNumber}` : rawKey;
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      const prev = out[key];
      out[key] = Array.isArray(prev) ? [...prev, f.value] : [prev, f.value];
    } else {
      out[key] = f.value;
    }
  }
  return Object.assign({}, out);
}

/**
 * Decodes raw binary Protobuf payloads (hex or base64) into structured wire fields
 * and optionally maps field numbers/types using a `.proto` message schema.
 */
export function decodeProtobufWire(
  input: string,
  options: { encoding?: 'auto' | 'hex' | 'base64'; protoSchema?: string; messageName?: string } = {},
): ProtobufDecodeResult {
  const cleaned = input.replace(/\s+/g, '');
  if (!cleaned) throw new Error('Protobuf payload (hex or base64) is required');

  const encOpt = options.encoding ?? 'auto';
  const isHex = encOpt === 'hex' || (encOpt === 'auto' && cleaned.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(cleaned));
  const inputEncoding: 'hex' | 'base64' = isHex ? 'hex' : 'base64';
  const buf = Buffer.from(cleaned, inputEncoding);
  if (buf.length === 0) throw new Error('Decoded Protobuf buffer is empty');
  if (buf.length > 1024 * 1024) throw new Error('Protobuf payload exceeds 1 MB limit');

  const schemas = options.protoSchema ? parseProtoSchema(options.protoSchema) : new Map<string, ProtoMessageDef>();
  let targetMsg: ProtoMessageDef | undefined;
  if (schemas.size > 0) {
    targetMsg = options.messageName ? schemas.get(options.messageName) : schemas.values().next().value;
  }

  const fields = decodeBufferInternal(buf, schemas, targetMsg);
  return {
    byteLength: buf.length,
    inputEncoding,
    fields,
    mappedObject: buildMappedObject(fields),
    ...(targetMsg ? { schemaMessage: targetMsg.name } : {}),
  };
}

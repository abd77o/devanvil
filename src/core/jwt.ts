import { createHmac, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
import { safeJsonParse, timingSafeEqualStr } from './security.js';

export type JwtAlgorithm = 'HS256' | 'HS384' | 'HS512' | 'RS256' | 'RS384' | 'RS512' | 'ES256' | 'ES384' | 'ES512';

export const JWT_ALGORITHMS: readonly JwtAlgorithm[] = [
  'HS256',
  'HS384',
  'HS512',
  'RS256',
  'RS384',
  'RS512',
  'ES256',
  'ES384',
  'ES512',
];

const HMAC_ALGOS: Record<string, string> = {
  HS256: 'sha256',
  HS384: 'sha384',
  HS512: 'sha512',
};

const ASYMMETRIC_ALGOS: Record<string, { digest: string; dsaEncoding?: 'ieee-p1363' }> = {
  RS256: { digest: 'RSA-SHA256' },
  RS384: { digest: 'RSA-SHA384' },
  RS512: { digest: 'RSA-SHA512' },
  ES256: { digest: 'SHA256', dsaEncoding: 'ieee-p1363' },
  ES384: { digest: 'SHA384', dsaEncoding: 'ieee-p1363' },
  ES512: { digest: 'SHA512', dsaEncoding: 'ieee-p1363' },
};

const SENSITIVE_CLAIM_RE = /(pass(word|wd)?|secret|private[_-]?key|api[_-]?key|ssn|credit[_-]?card|cvv|pin)/i;

export interface JwtAuditFinding {
  severity: 'critical' | 'warning' | 'info' | 'pass';
  code: string;
  message: string;
}

export interface JwtDecodedResult {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
  algorithm: string;
  timestamps: {
    iat?: string;
    nbf?: string;
    exp?: string;
    expired?: boolean;
    notYetValid?: boolean;
    expiresInSeconds?: number;
  };
  audit: JwtAuditFinding[];
}

function decodeBase64UrlJson(part: string, label: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) {
    throw new Error(`Invalid Base64URL encoding in JWT ${label}`);
  }
  const raw = Buffer.from(part, 'base64url').toString('utf8');
  const parsed = safeJsonParse<unknown>(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`JWT ${label} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

export function decodeJwt(token: string, nowSec = Math.floor(Date.now() / 1000)): JwtDecodedResult {
  const trimmed = token.trim().replace(/^Bearer\s+/i, '');
  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT: expected 3 dot-separated segments (header.payload.signature)');
  }
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = decodeBase64UrlJson(headerPart, 'header');
  const payload = decodeBase64UrlJson(payloadPart, 'payload');
  const algorithm = typeof header.alg === 'string' ? header.alg : 'unknown';

  const timestamps: JwtDecodedResult['timestamps'] = {};
  const audit: JwtAuditFinding[] = [];

  // Algorithm security checks
  if (algorithm.toLowerCase() === 'none') {
    audit.push({
      severity: 'critical',
      code: 'ALG_NONE',
      message: 'Token uses "alg: none" (unsigned). Servers MUST reject unsigned JWTs.',
    });
  } else if (algorithm in HMAC_ALGOS || algorithm in ASYMMETRIC_ALGOS) {
    audit.push({
      severity: 'pass',
      code: 'ALG_SUPPORTED',
      message: `Uses standard signing algorithm ${algorithm}.`,
    });
  } else {
    audit.push({
      severity: 'warning',
      code: 'ALG_UNCOMMON',
      message: `Algorithm "${algorithm}" is uncommon or unrecognized by DevAnvil verifier.`,
    });
  }

  if (!signaturePart) {
    audit.push({
      severity: 'critical',
      code: 'EMPTY_SIGNATURE',
      message: 'JWT signature segment is empty.',
    });
  }

  const safeIso = (epochSec: number): string | undefined => {
    const ms = epochSec * 1000;
    if (!Number.isFinite(ms)) return undefined;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  };

  if (typeof payload.iat === 'number') {
    const iso = safeIso(payload.iat);
    if (iso) timestamps.iat = iso;
  }
  if (typeof payload.nbf === 'number') {
    const iso = safeIso(payload.nbf);
    if (iso) timestamps.nbf = iso;
    timestamps.notYetValid = nowSec < payload.nbf;
    if (timestamps.notYetValid) {
      audit.push({
        severity: 'warning',
        code: 'NOT_YET_VALID',
        message: `Token is not valid yet (nbf: ${timestamps.nbf ?? payload.nbf}).`,
      });
    }
  }
  if (typeof payload.exp === 'number') {
    const iso = safeIso(payload.exp);
    if (iso) timestamps.exp = iso;
    timestamps.expiresInSeconds = payload.exp - nowSec;
    timestamps.expired = nowSec >= payload.exp;
    if (timestamps.expired) {
      audit.push({
        severity: 'warning',
        code: 'TOKEN_EXPIRED',
        message: `Token expired at ${timestamps.exp ?? payload.exp}.`,
      });
    } else if (typeof payload.iat === 'number' && payload.exp - payload.iat > 86400 * 30) {
      audit.push({
        severity: 'warning',
        code: 'LONG_LIFETIME',
        message: 'Token lifetime exceeds 30 days; prefer short-lived access tokens with refresh rotation.',
      });
    } else {
      audit.push({
        severity: 'pass',
        code: 'VALID_EXP',
        message: `Expiration claim set (${timestamps.exp ?? payload.exp}).`,
      });
    }
  } else {
    audit.push({
      severity: 'warning',
      code: 'MISSING_EXP',
      message: 'Token has no "exp" (expiration) claim; non-expiring tokens increase breach blast radius.',
    });
  }

  // Detect sensitive payload fields (JWT payloads are readable by anyone!)
  const sensitiveKeys = Object.keys(payload).filter((k) => SENSITIVE_CLAIM_RE.test(k));
  if (sensitiveKeys.length > 0) {
    audit.push({
      severity: 'warning',
      code: 'SENSITIVE_PAYLOAD_DATA',
      message: `Potentially sensitive claim(s) in plaintext JWT payload: ${sensitiveKeys.join(', ')}. JWTs are Base64-encoded, not encrypted.`,
    });
  }

  return {
    header,
    payload,
    signature: signaturePart,
    algorithm,
    timestamps,
    audit,
  };
}

export function signJwt(
  payload: Record<string, unknown>,
  secretOrPrivateKey: string,
  options: {
    alg?: JwtAlgorithm;
    expiresInSeconds?: number;
    headerExtra?: Record<string, unknown>;
  } = {},
): string {
  const alg = options.alg ?? 'HS256';
  if (!(alg in HMAC_ALGOS) && !(alg in ASYMMETRIC_ALGOS)) {
    throw new Error(`Unsupported JWT signing algorithm: ${String(alg)}`);
  }
  if (!secretOrPrivateKey) {
    throw new Error('Secret or private key is required to sign a JWT');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload: Record<string, unknown> = { ...payload };
  if (fullPayload.iat === undefined) {
    fullPayload.iat = nowSec;
  }
  if (options.expiresInSeconds !== undefined && options.expiresInSeconds > 0 && fullPayload.exp === undefined) {
    fullPayload.exp = nowSec + Math.floor(options.expiresInSeconds);
  }

  const header: Record<string, unknown> = {
    ...(options.headerExtra ?? {}),
    alg,
    typ: 'JWT',
  };

  const encodedHeader = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url');
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  let signatureB64: string;
  if (alg in HMAC_ALGOS) {
    const hashAlg = HMAC_ALGOS[alg]!;
    signatureB64 = createHmac(hashAlg, secretOrPrivateKey).update(signingInput, 'utf8').digest('base64url');
  } else {
    const cfg = ASYMMETRIC_ALGOS[alg]!;
    const sigBuf = cryptoSign(
      cfg.digest,
      Buffer.from(signingInput, 'utf8'),
      cfg.dsaEncoding
        ? { key: secretOrPrivateKey, dsaEncoding: cfg.dsaEncoding }
        : secretOrPrivateKey,
    );
    signatureB64 = sigBuf.toString('base64url');
  }

  return `${signingInput}.${signatureB64}`;
}

export interface JwtVerifyResult {
  valid: boolean;
  signatureValid: boolean;
  claimsValid: boolean;
  reason?: string;
  decoded: JwtDecodedResult;
}

export function verifyJwt(
  token: string,
  secretOrPublicKey: string,
  options: {
    allowedAlgorithms?: JwtAlgorithm[];
    clockToleranceSec?: number;
    nowSec?: number;
  } = {},
): JwtVerifyResult {
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const tolerance = Math.max(options.clockToleranceSec ?? 0, 0);
  const decoded = decodeJwt(token, nowSec);
  const alg = decoded.algorithm;

  // Hard rejection of alg: none
  if (alg.toLowerCase() === 'none') {
    return {
      valid: false,
      signatureValid: false,
      claimsValid: false,
      reason: 'Rejected unsigned token ("alg: none")',
      decoded,
    };
  }

  const allowed = options.allowedAlgorithms ?? ([...JWT_ALGORITHMS] as JwtAlgorithm[]);
  if (!allowed.includes(alg as JwtAlgorithm)) {
    return {
      valid: false,
      signatureValid: false,
      claimsValid: false,
      reason: `Algorithm "${alg}" is not in allowed algorithms [${allowed.join(', ')}]`,
      decoded,
    };
  }

  // Prevent RSA/EC public-key or X.509 certificate-as-HMAC algorithm confusion when PEM key/cert is passed with HS*
  if (alg in HMAC_ALGOS && /-----BEGIN (?:(?:RSA |EC )?PUBLIC KEY|CERTIFICATE)-----/.test(secretOrPublicKey)) {
    return {
      valid: false,
      signatureValid: false,
      claimsValid: false,
      reason: 'Algorithm confusion blocked: refusing to use an asymmetric PEM public key as an HMAC secret',
      decoded,
    };
  }

  const trimmed = token.trim().replace(/^Bearer\s+/i, '');
  const parts = trimmed.split('.');
  const signingInput = `${parts[0]}.${parts[1]}`;
  const signaturePart = parts[2] ?? '';

  let signatureValid = false;
  try {
    if (alg in HMAC_ALGOS) {
      const expected = createHmac(HMAC_ALGOS[alg]!, secretOrPublicKey).update(signingInput, 'utf8').digest('base64url');
      signatureValid = timingSafeEqualStr(signaturePart, expected);
    } else if (alg in ASYMMETRIC_ALGOS) {
      const cfg = ASYMMETRIC_ALGOS[alg]!;
      const sigBuf = Buffer.from(signaturePart, 'base64url');
      signatureValid = cryptoVerify(
        cfg.digest,
        Buffer.from(signingInput, 'utf8'),
        cfg.dsaEncoding
          ? { key: secretOrPublicKey, dsaEncoding: cfg.dsaEncoding }
          : secretOrPublicKey,
        sigBuf,
      );
    }
  } catch (err) {
    return {
      valid: false,
      signatureValid: false,
      claimsValid: false,
      reason: `Cryptographic verification error: ${(err as Error).message}`,
      decoded,
    };
  }

  if (!signatureValid) {
    return {
      valid: false,
      signatureValid: false,
      claimsValid: false,
      reason: 'Invalid cryptographic signature',
      decoded,
    };
  }

  let claimsValid = true;
  let reason: string | undefined;
  if (typeof decoded.payload.exp === 'number' && nowSec >= decoded.payload.exp + tolerance) {
    claimsValid = false;
    reason = `Token expired at ${decoded.timestamps.exp}`;
  } else if (typeof decoded.payload.nbf === 'number' && nowSec + tolerance < decoded.payload.nbf) {
    claimsValid = false;
    reason = `Token not active until ${decoded.timestamps.nbf}`;
  }

  return {
    valid: signatureValid && claimsValid,
    signatureValid,
    claimsValid,
    ...(reason ? { reason } : {}),
    decoded,
  };
}

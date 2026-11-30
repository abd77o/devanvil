import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  generateKeyPairSync,
  pbkdf2Sync,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
} from 'node:crypto';

export type HashAlgorithm = 'sha256' | 'sha384' | 'sha512' | 'sha1' | 'md5' | 'blake2b512' | 'blake2s256';

export const HASH_ALGORITHMS: readonly HashAlgorithm[] = [
  'md5',
  'sha1',
  'sha256',
  'sha384',
  'sha512',
  'blake2b512',
  'blake2s256',
];

const ALLOWED_HASH_ALGOS = new Set<HashAlgorithm>(HASH_ALGORITHMS);

export interface HashResult {
  algorithm: HashAlgorithm;
  hex: string;
  base64: string;
  bits: number;
  warning?: string;
}

export function hashText(input: string, algorithm: HashAlgorithm = 'sha256'): HashResult {
  if (!ALLOWED_HASH_ALGOS.has(algorithm)) {
    throw new Error(`Unsupported hash algorithm: ${String(algorithm)}`);
  }
  const digest = createHash(algorithm).update(input, 'utf8').digest();
  const warning =
    algorithm === 'md5' || algorithm === 'sha1'
      ? `${algorithm.toUpperCase()} is cryptographically broken for collision resistance; use SHA-256 or BLAKE2b for security.`
      : undefined;
  return {
    algorithm,
    hex: digest.toString('hex'),
    base64: digest.toString('base64'),
    bits: digest.length * 8,
    ...(warning ? { warning } : {}),
  };
}

export function hmacText(input: string, secret: string, algorithm: HashAlgorithm = 'sha256'): HashResult {
  if (!ALLOWED_HASH_ALGOS.has(algorithm)) {
    throw new Error(`Unsupported HMAC algorithm: ${String(algorithm)}`);
  }
  const digest = createHmac(algorithm, secret).update(input, 'utf8').digest();
  return {
    algorithm,
    hex: digest.toString('hex'),
    base64: digest.toString('base64'),
    bits: digest.length * 8,
  };
}

/**
 * Authenticated AES-256-GCM encryption with random 16-byte salt (scrypt KDF) and 12-byte IV.
 * Output envelope: v1:<salt_b64url>:<iv_b64url>:<authTag_b64url>:<ciphertext_b64url>
 */
export function encryptAesGcm(plaintext: string, passphrase: string): string {
  if (!passphrase) {
    throw new Error('Passphrase is required for AES-256-GCM encryption');
  }
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    'v1',
    salt.toString('base64url'),
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

export function decryptAesGcm(envelope: string, passphrase: string): string {
  if (!passphrase) {
    throw new Error('Passphrase is required for AES-256-GCM decryption');
  }
  const parts = envelope.trim().split(':');
  if (parts.length !== 5 || parts[0] !== 'v1') {
    throw new Error('Invalid AES-256-GCM envelope format (expected v1:salt:iv:tag:ciphertext)');
  }
  const [, saltB64, ivB64, tagB64, ctB64] = parts;
  const salt = Buffer.from(saltB64!, 'base64url');
  const iv = Buffer.from(ivB64!, 'base64url');
  const authTag = Buffer.from(tagB64!, 'base64url');
  const ciphertext = Buffer.from(ctB64!, 'base64url');

  if (salt.length !== 16 || iv.length !== 12 || authTag.length !== 16) {
    throw new Error('Corrupted cryptographic parameters in AES-256-GCM envelope');
  }

  const key = scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  try {
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch {
    throw new Error('Decryption failed: wrong passphrase or tampered ciphertext');
  }
}

export function deriveKey(
  password: string,
  options: { kdf?: 'scrypt' | 'pbkdf2'; saltHex?: string; iterations?: number; keyLength?: number } = {},
): { kdf: string; saltHex: string; derivedHex: string; derivedBase64: string } {
  const kdf = options.kdf ?? 'scrypt';
  const keyLength = Math.min(Math.max(options.keyLength ?? 32, 16), 64);
  let salt: Buffer;
  if (options.saltHex !== undefined && options.saltHex !== '') {
    const cleanSalt = options.saltHex.trim();
    if (!/^[0-9a-fA-F]+$/.test(cleanSalt) || cleanSalt.length % 2 !== 0 || cleanSalt.length < 16) {
      throw new Error('saltHex must be a valid even-length hexadecimal string of at least 8 bytes (16 hex chars)');
    }
    salt = Buffer.from(cleanSalt, 'hex');
  } else {
    salt = randomBytes(16);
  }
  let derived: Buffer;
  if (kdf === 'pbkdf2') {
    const iterations = Math.min(Math.max(options.iterations ?? 210_000, 10_000), 1_000_000);
    derived = pbkdf2Sync(password, salt, iterations, keyLength, 'sha512');
  } else {
    derived = scryptSync(password, salt, keyLength, { N: 16384, r: 8, p: 1 });
  }
  return {
    kdf,
    saltHex: salt.toString('hex'),
    derivedHex: derived.toString('hex'),
    derivedBase64: derived.toString('base64'),
  };
}

export interface PasswordOptions {
  length?: number;
  uppercase?: boolean;
  lowercase?: boolean;
  numbers?: boolean;
  symbols?: boolean;
  excludeAmbiguous?: boolean;
}

export interface PasswordResult {
  password: string;
  entropyBits: number;
  strength: 'weak' | 'fair' | 'strong' | 'very-strong';
  crackTimeEstimate: string;
}

function formatCrackTime(entropyBits: number): string {
  // Assume 1e10 guesses/sec (modern GPU cluster offline hash crack benchmark)
  const guessesPerSec = 1e10;
  const seconds = Math.pow(2, Math.max(entropyBits - 1, 0)) / guessesPerSec;
  if (seconds < 1) return 'Instant';
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hours`;
  if (seconds < 86400 * 365) return `${Math.round(seconds / 86400)} days`;
  const years = seconds / (86400 * 365.25);
  if (years < 1e3) return `${Math.round(years)} years`;
  if (years < 1e6) return `${(years / 1e3).toFixed(1)}k years`;
  if (years < 1e9) return `${(years / 1e6).toFixed(1)}M years`;
  if (years < 1e12) return `${(years / 1e9).toFixed(1)}B years`;
  return 'Centuries+ (Heat death of universe)';
}

export function generatePassword(options: PasswordOptions = {}): PasswordResult {
  const rawLength = options.length ?? 20;
  if (typeof rawLength !== 'number' || !Number.isFinite(rawLength) || !Number.isInteger(rawLength) || rawLength < 1) {
    throw new Error(`Invalid password length: expected a positive finite integer, got ${String(options.length)}`);
  }
  const length = Math.min(Math.max(rawLength, 6), 128);
  const excludeAmbiguous = Boolean(options.excludeAmbiguous);
  const stripAmb = (s: string) => (excludeAmbiguous ? s.replace(/[0O1lI|`'"]/g, '') : s);

  const pools: string[] = [];
  if (options.lowercase !== false) pools.push(stripAmb('abcdefghijklmnopqrstuvwxyz'));
  if (options.uppercase !== false) pools.push(stripAmb('ABCDEFGHIJKLMNOPQRSTUVWXYZ'));
  if (options.numbers !== false) pools.push(stripAmb('0123456789'));
  if (options.symbols !== false) pools.push(stripAmb('!@#$%^&*()-_=+[]{}~?'));

  const activePools = pools.filter((p) => p.length > 0);
  if (!activePools.length) {
    throw new Error('At least one character set must be enabled');
  }

  const combined = activePools.join('');
  const chars: string[] = [];

  // Guarantee at least one character from each enabled pool
  for (const pool of activePools) {
    if (chars.length < length) {
      chars.push(pool[randomInt(0, pool.length)]!);
    }
  }
  while (chars.length < length) {
    chars.push(combined[randomInt(0, combined.length)]!);
  }

  // Cryptographically secure Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  const entropyBits = Math.round(length * Math.log2(combined.length) * 10) / 10;
  let strength: PasswordResult['strength'] = 'weak';
  if (entropyBits >= 96) strength = 'very-strong';
  else if (entropyBits >= 64) strength = 'strong';
  else if (entropyBits >= 45) strength = 'fair';

  return {
    password: chars.join(''),
    entropyBits,
    strength,
    crackTimeEstimate: formatCrackTime(entropyBits),
  };
}

export function generateUuidV4(): string {
  return randomUUID();
}

/**
 * RFC 9562 UUIDv7 (48-bit Unix epoch ms timestamp + 4-bit version 7 + 12-bit rand_a + 2-bit variant + 62-bit rand_b)
 */
export function generateUuidV7(nowMs = Date.now()): string {
  const bytes = randomBytes(16);
  const ts = BigInt(nowMs);
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);
  // Set version 7 (0111)
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  // Set RFC 4122/9562 variant (10xx)
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const CROCKFORD_B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Monotonic-friendly Crockford Base32 ULID (48-bit ms timestamp + 80-bit CSPRNG randomness)
 */
export function generateUlid(nowMs = Date.now()): string {
  let time = nowMs;
  const timeChars = new Array<string>(10);
  for (let i = 9; i >= 0; i--) {
    timeChars[i] = CROCKFORD_B32[time % 32]!;
    time = Math.floor(time / 32);
  }
  const randChars = new Array<string>(16);
  for (let i = 0; i < 16; i++) {
    randChars[i] = CROCKFORD_B32[randomInt(0, 32)]!;
  }
  return timeChars.join('') + randChars.join('');
}

const NANOID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-';

export function generateNanoId(size = 21): string {
  if (typeof size !== 'number' || !Number.isFinite(size) || !Number.isInteger(size) || size < 1) {
    throw new Error(`Invalid NanoID size: expected a positive finite integer, got ${String(size)}`);
  }
  const len = Math.min(Math.max(size, 4), 128);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += NANOID_ALPHABET[randomInt(0, NANOID_ALPHABET.length)]!;
  }
  return out;
}

export function generateApiKey(prefix = 'da_live'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'key';
  const token = randomBytes(24).toString('base64url');
  return `${cleanPrefix}_${token}`;
}

export function generateAsymmetricKeyPair(
  type: 'rsa' | 'ec' = 'ec',
  curve: 'prime256v1' | 'secp384r1' | 'secp521r1' = 'prime256v1',
): {
  type: 'rsa' | 'ec';
  algorithmHint: 'RS256' | 'ES256' | 'ES384' | 'ES512';
  publicKeyPem: string;
  privateKeyPem: string;
} {
  if (type === 'rsa') {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    return { type: 'rsa', algorithmHint: 'RS256', publicKeyPem: publicKey, privateKeyPem: privateKey };
  }
  const curveToAlg: Record<'prime256v1' | 'secp384r1' | 'secp521r1', 'ES256' | 'ES384' | 'ES512'> = {
    prime256v1: 'ES256',
    secp384r1: 'ES384',
    secp521r1: 'ES512',
  };
  const namedCurve = curve in curveToAlg ? curve : 'prime256v1';
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { type: 'ec', algorithmHint: curveToAlg[namedCurve], publicKeyPem: publicKey, privateKeyPem: privateKey };
}

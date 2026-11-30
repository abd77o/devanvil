import * as crypto from 'node:crypto';
import * as net from 'node:net';
import * as tls from 'node:tls';
import { validateProxyTargetUrl } from './security.js';

export interface CertificateInspection {
  subject: string;
  issuer: string;
  serialNumber: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  expired: boolean;
  expiringSoon: boolean;
  notYetValid: boolean;
  isCa: boolean;
  selfSigned: boolean;
  subjectAltNames: string[];
  publicKeyType: string;
  publicKeyBits?: number;
  fingerprint256: string;
  warnings: string[];
}

export interface RemoteTlsInspection {
  host: string;
  port: number;
  resolvedAddress: string;
  tlsProtocol: string;
  cipherName: string;
  authorized: boolean;
  authorizationError?: string;
  handshakeMs: number;
  leaf: CertificateInspection;
  chain: CertificateInspection[];
}

function parseSanList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function inspectX509Object(cert: crypto.X509Certificate): CertificateInspection {
  const nowMs = Date.now();
  const validFromMs = Date.parse(cert.validFrom);
  const validToMs = Date.parse(cert.validTo);
  const daysRemaining = Number.isFinite(validToMs)
    ? Math.floor((validToMs - nowMs) / 86_400_000)
    : 0;
  const expired = Number.isFinite(validToMs) && validToMs < nowMs;
  const notYetValid = Number.isFinite(validFromMs) && validFromMs > nowMs;
  const expiringSoon = !expired && daysRemaining <= 30;
  const selfSigned = cert.subject === cert.issuer;
  const keyDetails = cert.publicKey.asymmetricKeyDetails;
  const publicKeyType = cert.publicKey.asymmetricKeyType ?? 'unknown';
  const publicKeyBits =
    typeof keyDetails?.modulusLength === 'number'
      ? keyDetails.modulusLength
      : typeof keyDetails?.namedCurve === 'string'
        ? keyDetails.namedCurve.includes('384')
          ? 384
          : keyDetails.namedCurve.includes('521')
            ? 521
            : 256
        : undefined;

  const warnings: string[] = [];
  if (expired) warnings.push(`Certificate expired ${Math.abs(daysRemaining)} day(s) ago`);
  else if (expiringSoon) warnings.push(`Certificate expires soon (${daysRemaining} day(s) remaining)`);
  if (notYetValid) warnings.push('Certificate validFrom timestamp is in the future');
  if (selfSigned) warnings.push('Certificate is self-signed (subject equals issuer)');
  if (publicKeyType === 'rsa' && publicKeyBits !== undefined && publicKeyBits < 2048) {
    warnings.push(`Weak RSA key size (${publicKeyBits} bits; minimum 2048 bits recommended)`);
  }

  return {
    subject: cert.subject,
    issuer: cert.issuer,
    serialNumber: cert.serialNumber,
    validFrom: Number.isFinite(validFromMs) ? new Date(validFromMs).toISOString() : cert.validFrom,
    validTo: Number.isFinite(validToMs) ? new Date(validToMs).toISOString() : cert.validTo,
    daysRemaining,
    expired,
    expiringSoon,
    notYetValid,
    isCa: cert.ca,
    selfSigned,
    subjectAltNames: parseSanList(cert.subjectAltName),
    publicKeyType,
    publicKeyBits,
    fingerprint256: cert.fingerprint256,
    warnings,
  };
}

/**
 * Inspects one or more PEM-encoded X.509 certificates completely offline using Node's
 * native `crypto.X509Certificate` API (zero runtime dependencies).
 */
export function inspectPemCertificates(pemInput: string): CertificateInspection[] {
  const matches = pemInput.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  if (!matches || matches.length === 0) {
    throw new Error('No valid PEM certificate block (-----BEGIN CERTIFICATE-----) found');
  }
  if (matches.length > 12) {
    throw new Error('PEM chain exceeds 12-certificate safety limit');
  }
  return matches.map((block) => inspectX509Object(new crypto.X509Certificate(block)));
}

/**
 * Performs an SSRF-guarded, DNS-pinned TLS handshake to inspect a remote host's live
 * X.509 certificate chain, TLS protocol version, cipher suite, and expiration warnings.
 */
export async function inspectRemoteTls(
  rawTarget: string,
  options: { port?: number; allowPrivate?: boolean; timeoutMs?: number } = {},
): Promise<RemoteTlsInspection> {
  const trimmed = rawTarget.trim();
  if (!trimmed) throw new Error('Target domain or HTTPS URL is required');
  const urlCandidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(urlCandidate);
  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not permitted in TLS inspection target');
  }
  const port = options.port ?? (parsed.port ? Number(parsed.port) : 443);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid TCP port "${port}"`);
  }

  const target = await validateProxyTargetUrl(`https://${parsed.hostname}:${port}`, {
    allowPrivate: options.allowPrivate,
  });
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 6000, 500), 15_000);
  const startedAt = performance.now();
  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
  const candidates =
    target.resolvedAddresses.length > 0
      ? target.resolvedAddresses
      : [{ address: target.resolvedAddress, family: target.family }];

  const attemptAddress = (addr: { address: string; family: 4 | 6 }): Promise<RemoteTlsInspection> =>
    new Promise<RemoteTlsInspection>((resolve, reject) => {
      let settled = false;
      const finishErr = (err: Error) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(err);
      };

      const socket = tls.connect(
        {
          host: addr.address,
          port,
          ...(net.isIP(cleanHost) === 0 ? { servername: cleanHost } : {}),
          rejectUnauthorized: false,
          timeout: timeoutMs,
        },
        () => {
          if (settled) return;
          settled = true;
          try {
            const handshakeMs = Math.round((performance.now() - startedAt) * 10) / 10;
            const peer = socket.getPeerCertificate(true);
            if (!peer || !peer.raw) {
              socket.destroy();
              reject(new Error('Remote server did not present an X.509 certificate'));
              return;
            }

            const chain: CertificateInspection[] = [];
            const seen = new Set<string>();
            let cursor: tls.DetailedPeerCertificate | undefined = peer;
            let depth = 0;
            while (cursor && cursor.raw && depth < 10) {
              const x509 = new crypto.X509Certificate(cursor.raw);
              if (seen.has(x509.fingerprint256)) break;
              seen.add(x509.fingerprint256);
              chain.push(inspectX509Object(x509));
              cursor = cursor.issuerCertificate as tls.DetailedPeerCertificate | undefined;
              depth++;
            }

            const cipher = socket.getCipher();
            const result: RemoteTlsInspection = {
              host: parsed.hostname,
              port,
              resolvedAddress: addr.address,
              tlsProtocol: socket.getProtocol() ?? 'unknown',
              cipherName: cipher?.name ?? 'unknown',
              authorized: socket.authorized,
              authorizationError: socket.authorizationError
                ? String(socket.authorizationError)
                : undefined,
              handshakeMs,
              leaf: chain[0]!,
              chain,
            };
            socket.end();
            resolve(result);
          } catch (err) {
            socket.destroy();
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        },
      );

      socket.on('timeout', () => finishErr(new Error(`TLS handshake timed out after ${timeoutMs}ms`)));
      socket.on('error', (err) => finishErr(err));
    });

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    try {
      return await attemptAddress(candidates[i]!);
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException)?.code;
      const retryable = code === 'ECONNREFUSED' || code === 'ENETUNREACH' || code === 'EHOSTUNREACH';
      if (!retryable || i === candidates.length - 1) throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('TLS inspection failed');
}

import * as crypto from 'node:crypto';
import * as net from 'node:net';
import * as tls from 'node:tls';
import { validateProxyTargetUrl } from '../core/security.js';

export interface WsProbeMessage {
  direction: 'sent' | 'received';
  opcode: 'text' | 'binary' | 'pong' | 'close';
  data: string;
  deltaMs: number;
}

export interface WsProbeResult {
  url: string;
  connected: boolean;
  connectMs: number;
  totalMs: number;
  messages: WsProbeMessage[];
  closeCode?: number;
  stoppedReason: 'completed' | 'closed' | 'max_messages' | 'timeout';
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function buildClientFrame(opcode: number, payload: Buffer): Buffer {
  const maskKey = crypto.randomBytes(4);
  const len = payload.length;
  let header: Buffer;

  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | len;
    maskKey.copy(header, 2);
  } else if (len <= 0xffff) {
    header = Buffer.alloc(8);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    maskKey.copy(header, 4);
  } else {
    throw new Error('WebSocket outbound frame exceeds 64 KB safety limit');
  }

  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i]! ^ maskKey[i % 4]!;
  }
  return Buffer.concat([header, masked]);
}

function tryParseServerFrame(
  buf: Buffer,
): { opcode: number; payload: Buffer; consumed: number } | null {
  if (buf.length < 2) return null;
  const b0 = buf[0]!;
  const b1 = buf[1]!;
  const opcode = b0 & 0x0f;
  const isMasked = (b1 & 0x80) !== 0;
  let payloadLen = b1 & 0x7f;
  let offset = 2;

  if (payloadLen === 126) {
    if (buf.length < 4) return null;
    payloadLen = buf.readUInt16BE(2);
    offset = 4;
  } else if (payloadLen === 127) {
    if (buf.length < 10) return null;
    const big = buf.readBigUInt64BE(2);
    if (big > 1_048_576n) throw new Error('WebSocket inbound frame exceeds 1 MB limit');
    payloadLen = Number(big);
    offset = 10;
  }

  const maskLen = isMasked ? 4 : 0;
  const total = offset + maskLen + payloadLen;
  if (buf.length < total) return null;

  let payload = buf.subarray(offset + maskLen, total);
  if (isMasked) {
    const mask = buf.subarray(offset, offset + 4);
    const unmasked = Buffer.alloc(payloadLen);
    for (let i = 0; i < payloadLen; i++) {
      unmasked[i] = payload[i]! ^ mask[i % 4]!;
    }
    payload = unmasked;
  }

  return { opcode, payload, consumed: total };
}

/**
 * Zero-dependency RFC 6455 WebSocket client tester with full SSRF & DNS-pinning defense.
 * Connects to `ws://` or `wss://`, sends optional test payloads, captures inbound frames
 * with millisecond timing, automatically answers server Ping frames, and closes cleanly.
 */
export async function executeWebSocketProbe(
  input: {
    url: string;
    headers?: Record<string, string>;
    messages?: string[];
    maxMessages?: number;
    maxDurationMs?: number;
  },
  options: { allowPrivate?: boolean } = {},
): Promise<WsProbeResult> {
  const rawUrl = input.url.trim();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid WebSocket URL format');
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    throw new Error(`Unsupported WebSocket protocol "${parsed.protocol}". Use ws:// or wss://`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not permitted in WebSocket URL; use headers instead');
  }

  const isTls = parsed.protocol === 'wss:';
  const port = parsed.port ? Number(parsed.port) : isTls ? 443 : 80;
  const httpEquivalent = `${isTls ? 'https' : 'http'}://${parsed.host}${parsed.pathname}${parsed.search}`;
  const target = await validateProxyTargetUrl(httpEquivalent, { allowPrivate: options.allowPrivate });

  const outbound = (input.messages ?? []).slice(0, 20);
  const maxMessages = Math.min(Math.max(input.maxMessages ?? 15, 1), 100);
  const maxDurationMs = Math.min(Math.max(input.maxDurationMs ?? 3000, 300), 15_000);
  const wsKey = crypto.randomBytes(16).toString('base64');
  const expectedAccept = crypto.createHash('sha1').update(wsKey + WS_GUID).digest('base64');

  const startedAt = performance.now();
  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
  const candidates =
    target.resolvedAddresses && target.resolvedAddresses.length > 0
      ? target.resolvedAddresses
      : [{ address: target.resolvedAddress, family: target.family }];

  const attemptProbe = (addr: { address: string; family: 4 | 6 }): Promise<WsProbeResult> =>
    new Promise<WsProbeResult>((resolve, reject) => {
      let settled = false;
      let upgraded = false;
      let connectMs = 0;
      let closeCode: number | undefined;
      let rawBuf: Buffer = Buffer.alloc(0);
      const captured: WsProbeMessage[] = [];

      const socket: net.Socket = isTls
        ? tls.connect({
            host: addr.address,
            port,
            ...(net.isIP(cleanHost) === 0 ? { servername: cleanHost } : {}),
          })
        : net.connect({
            host: addr.address,
            port,
          });

      const finish = (reason: WsProbeResult['stoppedReason']) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          if (upgraded && !socket.destroyed) {
            socket.write(buildClientFrame(0x8, Buffer.alloc(0)));
          }
        } catch {
          // ignore close-frame errors
        }
        socket.destroy();
        resolve({
          url: rawUrl,
          connected: upgraded,
          connectMs,
          totalMs: Math.round((performance.now() - startedAt) * 10) / 10,
          messages: captured,
          closeCode,
          stoppedReason: reason,
        });
      };

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        reject(err);
      };

      const timer = setTimeout(() => {
        if (!upgraded) fail(new Error(`WebSocket connection timed out after ${maxDurationMs}ms`));
        else finish('timeout');
      }, maxDurationMs);

      const onConnected = () => {
        const reqLines = [
          `GET ${parsed.pathname || '/'}${parsed.search} HTTP/1.1`,
          `Host: ${parsed.host}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${wsKey}`,
          'Sec-WebSocket-Version: 13',
        ];
        for (const [k, v] of Object.entries(input.headers ?? {})) {
          const cleanK = k.trim();
          if (!cleanK || /[\r\n]/.test(cleanK) || /[\r\n]/.test(v)) continue;
          if (/^(host|upgrade|connection|sec-websocket-key|sec-websocket-version)$/i.test(cleanK)) continue;
          reqLines.push(`${cleanK}: ${v}`);
        }
        socket.write(`${reqLines.join('\r\n')}\r\n\r\n`);
      };

      if (isTls) socket.once('secureConnect', onConnected);
      else socket.once('connect', onConnected);

      const MAX_WS_BUFFER_BYTES = 2 * 1024 * 1024;
      socket.on('data', (chunk: Buffer) => {
        if (settled) return;
        if (rawBuf.length + chunk.length > MAX_WS_BUFFER_BYTES) {
          fail(new Error('WebSocket receive buffer exceeded 2 MB safety limit'));
          return;
        }
        rawBuf = Buffer.concat([rawBuf, chunk]);

        if (!upgraded) {
          const headerEnd = rawBuf.indexOf('\r\n\r\n');
          if (headerEnd === -1) {
            if (rawBuf.length > 16_384) fail(new Error('Oversized WebSocket HTTP upgrade response'));
            return;
          }
          const headerText = rawBuf.subarray(0, headerEnd).toString('utf8');
          rawBuf = rawBuf.subarray(headerEnd + 4);

          const lines = headerText.split('\r\n');
          const statusLine = lines[0] ?? '';
          if (!statusLine.includes(' 101 ')) {
            fail(new Error(`WebSocket upgrade rejected: ${statusLine}`));
            return;
          }
          const acceptLine = lines.find((l) => l.toLowerCase().startsWith('sec-websocket-accept:'));
          const actualAccept = acceptLine ? acceptLine.slice(acceptLine.indexOf(':') + 1).trim() : '';
          if (actualAccept !== expectedAccept) {
            fail(new Error('Invalid Sec-WebSocket-Accept handshake digest'));
            return;
          }

          upgraded = true;
          connectMs = Math.round((performance.now() - startedAt) * 10) / 10;

          for (const msg of outbound) {
            socket.write(buildClientFrame(0x1, Buffer.from(msg, 'utf8')));
            captured.push({
              direction: 'sent',
              opcode: 'text',
              data: msg,
              deltaMs: Math.round((performance.now() - startedAt) * 10) / 10,
            });
          }
        }

        // Parse all complete WebSocket frames currently buffered
        try {
          while (rawBuf.length >= 2) {
            const frame = tryParseServerFrame(rawBuf);
            if (!frame) break;
            rawBuf = rawBuf.subarray(frame.consumed);
            const deltaMs = Math.round((performance.now() - startedAt) * 10) / 10;

            if (frame.opcode === 0x1 || frame.opcode === 0x2) {
              captured.push({
                direction: 'received',
                opcode: frame.opcode === 0x1 ? 'text' : 'binary',
                data: frame.opcode === 0x1 ? frame.payload.toString('utf8') : frame.payload.toString('base64'),
                deltaMs,
              });
              const receivedCount = captured.filter((m) => m.direction === 'received').length;
              if (receivedCount >= maxMessages) {
                finish('max_messages');
                return;
              }
            } else if (frame.opcode === 0x9) {
              // Respond to Ping with masked Pong
              socket.write(buildClientFrame(0xa, frame.payload));
            } else if (frame.opcode === 0xa) {
              captured.push({ direction: 'received', opcode: 'pong', data: frame.payload.toString('utf8'), deltaMs });
            } else if (frame.opcode === 0x8) {
              closeCode = frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1000;
              finish('closed');
              return;
            }
          }
        } catch (err) {
          fail(err instanceof Error ? err : new Error(String(err)));
        }
      });

      socket.on('close', () => {
        if (!settled) {
          if (upgraded) finish('closed');
          else fail(new Error('Connection closed before WebSocket handshake completed'));
        }
      });
      socket.on('error', (err) => fail(err));
    });

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    try {
      return await attemptProbe(candidates[i]!);
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException)?.code;
      const retryable = code === 'ECONNREFUSED' || code === 'ENETUNREACH' || code === 'EHOSTUNREACH';
      if (!retryable || i === candidates.length - 1) throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('WebSocket probe failed');
}

/**
 * Standard minimal GraphQL introspection query used by GraphQL Studio to discover
 * available Query, Mutation, and Subscription fields on any GraphQL endpoint.
 */
export const GRAPHQL_INTROSPECTION_QUERY = `query DevAnvilIntrospection {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      fields(includeDeprecated: false) {
        name
        args { name type { name kind ofType { name kind } } }
        type { name kind ofType { name kind } }
      }
    }
  }
}`;

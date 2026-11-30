import type { ServerResponse } from 'node:http';
import { generateUuidV7 } from '../core/crypto.js';
import { assertSafeChannelName } from '../core/security.js';

export interface WebhookEvent {
  id: string;
  channel: string;
  receivedAt: string;
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: string;
  contentType: string;
  sizeBytes: number;
  truncated?: boolean;
  remoteAddress: string;
}

export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024; // 64 KB per webhook payload
export const MAX_TOTAL_WEBHOOK_BYTES = 8 * 1024 * 1024; // 8 MB global cap across all channels
const MAX_EVENTS_PER_CHANNEL = 100;
const MAX_CHANNELS = 50;
const MAX_SSE_CLIENTS = 50;

function estimateEventBytes(ev: WebhookEvent): number {
  let bytes = Buffer.byteLength(ev.body, 'utf8') + Buffer.byteLength(ev.path, 'utf8') + 256;
  for (const [k, v] of Object.entries(ev.headers)) {
    bytes += k.length + v.length + 8;
  }
  for (const [k, v] of Object.entries(ev.query)) {
    bytes += k.length + v.length + 8;
  }
  return bytes;
}

interface ActiveListener {
  res: ServerResponse;
  heartbeat: ReturnType<typeof setInterval>;
}

export class WebhookStore {
  private channels = new Map<string, WebhookEvent[]>();
  private eventByteSizes = new WeakMap<WebhookEvent, number>();
  private totalBytes = 0;
  private listeners = new Map<string, Set<ActiveListener>>();

  private removeEventCost(ev: WebhookEvent): void {
    const cost = this.eventByteSizes.get(ev) ?? 0;
    this.totalBytes = Math.max(0, this.totalBytes - cost);
  }

  private evictChannel(channel: string): void {
    const list = this.channels.get(channel);
    if (list) {
      for (const ev of list) this.removeEventCost(ev);
    }
    this.channels.delete(channel);
  }

  private enforceMemoryBudget(): void {
    while (this.totalBytes > MAX_TOTAL_WEBHOOK_BYTES) {
      let oldestChannel: string | undefined;
      let oldestTime = Infinity;
      for (const [ch, list] of this.channels.entries()) {
        if (list.length === 0) continue;
        const tail = list[list.length - 1]!;
        const ts = Date.parse(tail.receivedAt) || 0;
        if (ts < oldestTime) {
          oldestTime = ts;
          oldestChannel = ch;
        }
      }
      if (!oldestChannel) break;
      const list = this.channels.get(oldestChannel)!;
      const evicted = list.pop();
      if (evicted) this.removeEventCost(evicted);
      if (list.length === 0) this.channels.delete(oldestChannel);
    }
  }

  capture(input: Omit<WebhookEvent, 'id' | 'receivedAt'>): WebhookEvent {
    const channel = assertSafeChannelName(input.channel);
    if (!this.channels.has(channel) && this.channels.size >= MAX_CHANNELS) {
      const oldestKey = this.channels.keys().next().value;
      if (oldestKey) this.evictChannel(oldestKey);
    }

    let body = input.body;
    let truncated = false;
    if (Buffer.byteLength(body, 'utf8') > MAX_WEBHOOK_BODY_BYTES) {
      body = Buffer.from(body, 'utf8').subarray(0, MAX_WEBHOOK_BODY_BYTES).toString('utf8');
      truncated = true;
    }

    const event: WebhookEvent = {
      ...input,
      channel,
      body,
      sizeBytes: Buffer.byteLength(body, 'utf8'),
      ...(truncated ? { truncated: true } : {}),
      id: generateUuidV7(),
      receivedAt: new Date().toISOString(),
    };

    const cost = estimateEventBytes(event);
    this.eventByteSizes.set(event, cost);
    this.totalBytes += cost;

    const list = this.channels.get(channel) ?? [];
    list.unshift(event);
    while (list.length > MAX_EVENTS_PER_CHANNEL) {
      const removed = list.pop();
      if (removed) this.removeEventCost(removed);
    }
    this.channels.set(channel, list);
    this.enforceMemoryBudget();

    this.broadcast(channel, 'webhook', event);
    return event;
  }

  list(rawChannel: string): WebhookEvent[] {
    const channel = assertSafeChannelName(rawChannel);
    return [...(this.channels.get(channel) ?? [])];
  }

  listChannels(): Array<{ channel: string; count: number; lastReceivedAt?: string }> {
    return Array.from(this.channels.entries()).map(([channel, events]) => ({
      channel,
      count: events.length,
      ...(events[0] ? { lastReceivedAt: events[0].receivedAt } : {}),
    }));
  }

  clear(rawChannel: string): void {
    const channel = assertSafeChannelName(rawChannel);
    const prev = this.channels.get(channel);
    if (prev) {
      for (const ev of prev) this.removeEventCost(ev);
    }
    this.channels.set(channel, []);
    this.broadcast(channel, 'cleared', { channel });
  }

  totalBytesStored(): number {
    return this.totalBytes;
  }

  totalListeners(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  canSubscribe(): boolean {
    return this.totalListeners() < MAX_SSE_CLIENTS;
  }

  subscribe(rawChannel: string, res: ServerResponse): () => void {
    const channel = assertSafeChannelName(rawChannel);
    if (this.totalListeners() >= MAX_SSE_CLIENTS) {
      throw new Error(`Maximum concurrent SSE listeners (${MAX_SSE_CLIENTS}) reached`);
    }
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        try {
          res.write(': heartbeat\n\n');
        } catch {
          cleanup();
        }
      }
    }, 20_000);
    heartbeat.unref();

    const entry: ActiveListener = { res, heartbeat };
    set.add(entry);

    const cleanup = () => {
      clearInterval(heartbeat);
      set?.delete(entry);
      if (set && set.size === 0) {
        this.listeners.delete(channel);
      }
    };

    return cleanup;
  }

  /**
   * Cleanly ends every active SSE response and clears all heartbeat timers so
   * `server.close()` completes immediately during SIGINT / SIGTERM shutdown.
   */
  closeAllStreams(): void {
    for (const set of this.listeners.values()) {
      for (const entry of set) {
        clearInterval(entry.heartbeat);
        try {
          if (!entry.res.writableEnded) {
            entry.res.end();
          }
        } catch {
          // Ignore already-closed sockets
        }
      }
      set.clear();
    }
    this.listeners.clear();
  }

  private broadcast(channel: string, eventName: string, payload: unknown): void {
    const set = this.listeners.get(channel);
    if (!set || set.size === 0) return;
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const entry of Array.from(set)) {
      if (!entry.res.writableEnded) {
        try {
          entry.res.write(frame);
        } catch {
          clearInterval(entry.heartbeat);
          set.delete(entry);
        }
      }
    }
  }
}

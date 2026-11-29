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
  remoteAddress: string;
}

const MAX_EVENTS_PER_CHANNEL = 100;
const MAX_CHANNELS = 50;
const MAX_SSE_CLIENTS = 50;

export class WebhookStore {
  private channels = new Map<string, WebhookEvent[]>();
  private listeners = new Map<string, Set<ServerResponse>>();

  capture(input: Omit<WebhookEvent, 'id' | 'receivedAt'>): WebhookEvent {
    const channel = assertSafeChannelName(input.channel);
    if (!this.channels.has(channel) && this.channels.size >= MAX_CHANNELS) {
      // Evict oldest channel to stay bounded
      const oldestKey = this.channels.keys().next().value;
      if (oldestKey) this.channels.delete(oldestKey);
    }

    const event: WebhookEvent = {
      ...input,
      channel,
      id: generateUuidV7(),
      receivedAt: new Date().toISOString(),
    };

    const list = this.channels.get(channel) ?? [];
    list.unshift(event);
    if (list.length > MAX_EVENTS_PER_CHANNEL) {
      list.length = MAX_EVENTS_PER_CHANNEL;
    }
    this.channels.set(channel, list);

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
    this.channels.set(channel, []);
    this.broadcast(channel, 'cleared', { channel });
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
    set.add(res);

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        try {
          res.write(': heartbeat\n\n');
        } catch {
          set?.delete(res);
        }
      }
    }, 20_000);
    heartbeat.unref();

    return () => {
      clearInterval(heartbeat);
      set?.delete(res);
      if (set && set.size === 0) {
        this.listeners.delete(channel);
      }
    };
  }

  private broadcast(channel: string, eventName: string, payload: unknown): void {
    const set = this.listeners.get(channel);
    if (!set || set.size === 0) return;
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of set) {
      if (!res.writableEnded) {
        try {
          res.write(frame);
        } catch {
          set.delete(res);
        }
      }
    }
  }
}

import { scanSecrets } from './secrets.js';
import { safeJsonParse } from './security.js';

export interface ErrorFingerprintGroup {
  fingerprint: string;
  count: number;
  level: string;
  sampleLine: number;
  sampleMessage: string;
}

export interface LogAnalysisReport {
  totalLines: number;
  parsedJsonLines: number;
  levels: Record<'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'other', number>;
  httpStatusClasses: Record<'2xx' | '3xx' | '4xx' | '5xx', number>;
  latencyStats?: {
    samples: number;
    minMs: number;
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    maxMs: number;
  };
  topErrors: ErrorFingerprintGroup[];
  secretFindingsCount: number;
}

function normalizeFingerprint(msg: string): string {
  return msg
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>')
    .replace(/\b\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g, '<TS>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<IP>')
    .replace(/\b0x[0-9a-f]+\b/gi, '<HEX>')
    .replace(/\b\d+(?:\.\d+)?(ms|us|ns|s|kb|mb|gb)?\b/gi, (_m, unit: string | undefined) => (unit ? `<N>${unit.toLowerCase()}` : '<N>'))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function classifyLevel(raw: string): 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'other' {
  const s = raw.trim().toLowerCase();
  if (s === 'fatal' || s === 'crit' || s === 'critical' || s === 'emerg' || s === '60') return 'fatal';
  if (s === 'err' || s === 'error' || s === '50') return 'error';
  if (s === 'warn' || s === 'warning' || s === '40') return 'warn';
  if (s === 'info' || s === 'notice' || s === '30') return 'info';
  if (s === 'debug' || s === 'trace' || s === '20' || s === '10') return 'debug';
  return 'other';
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]! * 100) / 100;
}

/**
 * Offline structured & unstructured log analyzer (NDJSON/JSONL, Pino, Winston, Nginx, Syslog).
 * Computes level breakdown, HTTP status classes, latency percentiles (P50/P95/P99),
 * deduplicated error fingerprints, and flags accidentally logged credentials.
 */
export function analyzeLogs(input: string): LogAnalysisReport {
  if (input.length > 2_000_000) {
    throw new Error('Log input exceeds 2 MB safety limit');
  }
  const lines = input.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const levels: LogAnalysisReport['levels'] = { fatal: 0, error: 0, warn: 0, info: 0, debug: 0, other: 0 };
  const httpStatusClasses: LogAnalysisReport['httpStatusClasses'] = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  const latencies: number[] = [];
  const errorMap = new Map<string, ErrorFingerprintGroup>();
  let parsedJsonLines = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const lineNum = i + 1;
    let level: keyof LogAnalysisReport['levels'] = 'other';
    let message = line;
    let status: number | undefined;
    let latMs: number | undefined;

    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        const obj = safeJsonParse<Record<string, unknown>>(line);
        if (obj && typeof obj === 'object') {
          parsedJsonLines++;
          const rawLvl = obj.level ?? obj.severity ?? obj.lvl;
          if (rawLvl !== undefined) level = classifyLevel(String(rawLvl));
          const rawMsg = obj.msg ?? obj.message ?? obj.error ?? obj.err;
          if (typeof rawMsg === 'string') message = rawMsg;
          else if (rawMsg && typeof rawMsg === 'object' && 'message' in (rawMsg as Record<string, unknown>)) {
            message = String((rawMsg as Record<string, unknown>).message);
          }
          const rawStatus = obj.status ?? obj.statusCode ?? obj.httpStatus;
          if (typeof rawStatus === 'number' && rawStatus >= 100 && rawStatus <= 599) status = rawStatus;
          const rawLat = obj.latencyMs ?? obj.durationMs ?? obj.responseTime ?? obj.duration;
          if (typeof rawLat === 'number' && Number.isFinite(rawLat) && rawLat >= 0) latMs = rawLat;
        }
      } catch {
        // Fallback to plain-text parsing below
      }
    }

    if (level === 'other') {
      const m = line.match(/\b(FATAL|CRITICAL|ERROR|ERR|WARN|WARNING|INFO|DEBUG|TRACE)\b/i);
      if (m) level = classifyLevel(m[1]!);
    }
    if (status === undefined) {
      const sm = line.match(/(?:HTTP\/[12](?:\.\d)?"?\s+|\bstatus[=:\s]+)([2345]\d{2})\b/i);
      if (sm) status = Number(sm[1]);
    }
    if (latMs === undefined) {
      const lm = line.match(/\b(?:latency|duration|time|took)[=:\s]+(\d+(?:\.\d+)?)\s*ms\b/i);
      if (lm) latMs = Number(lm[1]);
    }

    levels[level]++;
    if (status !== undefined) {
      if (status >= 200 && status < 300) httpStatusClasses['2xx']++;
      else if (status >= 300 && status < 400) httpStatusClasses['3xx']++;
      else if (status >= 400 && status < 500) httpStatusClasses['4xx']++;
      else if (status >= 500 && status < 600) httpStatusClasses['5xx']++;
    }
    if (latMs !== undefined && Number.isFinite(latMs)) {
      latencies.push(latMs);
    }

    if (level === 'error' || level === 'fatal' || (status !== undefined && status >= 500)) {
      const fp = normalizeFingerprint(message);
      const existing = errorMap.get(fp);
      if (existing) {
        existing.count++;
      } else {
        errorMap.set(fp, {
          fingerprint: fp,
          count: 1,
          level: level === 'other' ? 'error' : level,
          sampleLine: lineNum,
          sampleMessage: message.slice(0, 240),
        });
      }
    }
  }

  let latencyStats: LogAnalysisReport['latencyStats'];
  if (latencies.length > 0) {
    latencies.sort((a, b) => a - b);
    const sum = latencies.reduce((a, b) => a + b, 0);
    latencyStats = {
      samples: latencies.length,
      minMs: Math.round(latencies[0]! * 100) / 100,
      avgMs: Math.round((sum / latencies.length) * 100) / 100,
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
      p99Ms: percentile(latencies, 99),
      maxMs: Math.round(latencies[latencies.length - 1]! * 100) / 100,
    };
  }

  const topErrors = Array.from(errorMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  const secretFindingsCount = scanSecrets(input.slice(0, 500_000), { checkHighEntropy: false }).totalFindings;

  return {
    totalLines: lines.length,
    parsedJsonLines,
    levels,
    httpStatusClasses,
    latencyStats,
    topErrors,
    secretFindingsCount,
  };
}

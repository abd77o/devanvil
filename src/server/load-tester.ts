import { validateProxyTargetUrl } from '../core/security.js';
import { executeProxyRequest } from './http-proxy.js';

export interface LoadTestThresholds {
  maxP95Ms?: number;
  minRps?: number;
  maxErrorRatePct?: number;
}

export interface LoadTestInput {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  totalRequests?: number;
  concurrency?: number;
  timeoutMs?: number;
  thresholds?: LoadTestThresholds;
}

export interface LatencyBucket {
  label: string;
  count: number;
  percent: number;
}

export interface LoadTestReport {
  url: string;
  method: string;
  totalRequests: number;
  concurrency: number;
  completedRequests: number;
  succeededRequests: number;
  failedRequests: number;
  totalDurationMs: number;
  requestsPerSec: number;
  throughputKbPerSec: number;
  statusCodes: Record<string, number>;
  latencyMs: {
    min: number;
    mean: number;
    p50: number;
    p90: number;
    p95: number;
    p99: number;
    max: number;
  };
  histogram: LatencyBucket[];
  sampleErrors: string[];
  thresholdsPassed: boolean;
  thresholdViolations: string[];
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]! * 10) / 10;
}

/**
 * Zero-dependency SSRF-guarded concurrent HTTP Load & Latency Benchmarker
 * (lightweight offline alternative to k6 / autocannon).
 */
export async function executeLoadTest(
  input: LoadTestInput,
  options: { allowPrivate?: boolean } = {},
): Promise<LoadTestReport> {
  const url = input.url.trim();
  if (!url) throw new Error('Target URL is required for load testing');
  const method = (input.method ?? 'GET').toUpperCase();
  const totalRequests = Math.min(Math.max(Math.trunc(input.totalRequests ?? 50), 1), 1000);
  const concurrency = Math.min(Math.max(Math.trunc(input.concurrency ?? 10), 1), 50, totalRequests);
  const timeoutMs = Math.min(Math.max(Math.trunc(input.timeoutMs ?? 8000), 500), 20_000);

  const latencies: number[] = [];
  // Pre-validate URL against SSRF guard once before spawning concurrent workers
  await validateProxyTargetUrl(url, { allowPrivate: options.allowPrivate });

  const statusCodes: Record<string, number> = {};
  const sampleErrors: string[] = [];
  let totalBytes = 0;
  let succeeded = 0;
  let failed = 0;
  let nextIdx = 0;
  let aborted = false;

  const startedAt = performance.now();

  async function worker(): Promise<void> {
    while (!aborted) {
      const idx = nextIdx++;
      if (idx >= totalRequests) break;
      const t0 = performance.now();
      try {
        const resp = await executeProxyRequest(
          {
            method,
            url,
            headers: input.headers,
            body: input.body,
            timeoutMs,
            followRedirects: true,
            discardBody: true,
          },
          { allowPrivate: options.allowPrivate },
        );
        if (aborted) break;
        const dt = performance.now() - t0;
        latencies.push(dt);
        totalBytes += resp.sizeBytes;
        const codeKey = String(resp.status);
        statusCodes[codeKey] = (statusCodes[codeKey] ?? 0) + 1;
        if (resp.status >= 200 && resp.status < 400) succeeded++;
        else failed++;
      } catch (err) {
        if (aborted) break;
        const dt = performance.now() - t0;
        latencies.push(dt);
        failed++;
        statusCodes['ERR'] = (statusCodes['ERR'] ?? 0) + 1;
        if (sampleErrors.length < 5) {
          sampleErrors.push(err instanceof Error ? err.message : String(err));
        }
        // Fail fast and halt all sibling workers if SSRF Guard blocks request
        if (err instanceof Error && /SSRF Guard|Blocked protocol/i.test(err.message)) {
          aborted = true;
          throw err;
        }
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const totalDurationMs = Math.max(0.1, Math.round((performance.now() - startedAt) * 10) / 10);
  latencies.sort((a, b) => a - b);
  const sum = latencies.reduce((a, b) => a + b, 0);
  const minVal = latencies[0] ?? 0;
  const maxVal = latencies[latencies.length - 1] ?? 0;

  // Build 6 clean histogram buckets
  const bucketCount = 6;
  const span = Math.max(maxVal - minVal, 1);
  const step = span / bucketCount;
  const counts = new Array<number>(bucketCount).fill(0);
  for (const v of latencies) {
    const b = Math.min(bucketCount - 1, Math.floor((v - minVal) / step));
    counts[b]!++;
  }
  const histogram: LatencyBucket[] = counts.map((count, i) => {
    const lo = Math.round((minVal + i * step) * 10) / 10;
    const hi = Math.round((minVal + (i + 1) * step) * 10) / 10;
    return {
      label: `${lo}–${hi}ms`,
      count,
      percent: latencies.length ? Math.round((count / latencies.length) * 1000) / 10 : 0,
    };
  });

  const requestsPerSec = Math.round((latencies.length / (totalDurationMs / 1000)) * 10) / 10;
  const p95 = pct(latencies, 95);
  const errorRatePct = latencies.length ? Math.round((failed / latencies.length) * 1000) / 10 : 0;
  const thresholdViolations: string[] = [];
  const th = input.thresholds;
  if (th) {
    if (th.maxP95Ms !== undefined && p95 > th.maxP95Ms) {
      thresholdViolations.push(`P95 latency ${p95}ms exceeded threshold maxP95Ms=${th.maxP95Ms}ms`);
    }
    if (th.minRps !== undefined && requestsPerSec < th.minRps) {
      thresholdViolations.push(`Throughput ${requestsPerSec} req/s dropped below minRps=${th.minRps}`);
    }
    if (th.maxErrorRatePct !== undefined && errorRatePct > th.maxErrorRatePct) {
      thresholdViolations.push(`Error rate ${errorRatePct}% exceeded maxErrorRatePct=${th.maxErrorRatePct}%`);
    }
  }

  return {
    url,
    method,
    totalRequests,
    concurrency,
    completedRequests: latencies.length,
    succeededRequests: succeeded,
    failedRequests: failed,
    totalDurationMs,
    requestsPerSec,
    throughputKbPerSec: Math.round(((totalBytes / 1024) / (totalDurationMs / 1000)) * 10) / 10,
    statusCodes,
    latencyMs: {
      min: Math.round(minVal * 10) / 10,
      mean: latencies.length ? Math.round((sum / latencies.length) * 10) / 10 : 0,
      p50: pct(latencies, 50),
      p90: pct(latencies, 90),
      p95,
      p99: pct(latencies, 99),
      max: Math.round(maxVal * 10) / 10,
    },
    histogram,
    sampleErrors,
    thresholdsPassed: thresholdViolations.length === 0,
    thresholdViolations,
  };
}

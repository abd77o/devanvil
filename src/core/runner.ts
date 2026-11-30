import { queryJsonPath } from './converters.js';
import {
  interpolateRequestWithEnv,
  type RequestAssertion,
  type SavedApiRequest,
} from './importers.js';
import { safeJsonParse } from './security.js';
import { executeProxyRequest } from '../server/http-proxy.js';

export interface AssertionResult {
  type: RequestAssertion['type'];
  target?: string;
  expected?: string | number | boolean;
  actual?: unknown;
  passed: boolean;
  message: string;
}

export interface RequestRunResult {
  requestId: string;
  name: string;
  method: string;
  resolvedUrl: string;
  status?: number;
  latencyMs: number;
  passed: boolean;
  error?: string;
  assertions: AssertionResult[];
  extracted?: Record<string, string>;
}

export interface CollectionRunReport {
  collectionName: string;
  environmentName?: string;
  startedAt: string;
  totalDurationMs: number;
  totalRequests: number;
  passedRequests: number;
  failedRequests: number;
  passed: boolean;
  results: RequestRunResult[];
}

function evaluateAssertion(
  assertion: RequestAssertion,
  response: { status: number; headers: Record<string, string>; body: string; latencyMs: number },
): AssertionResult {
  switch (assertion.type) {
    case 'status': {
      const expected = Number(assertion.expected ?? 200);
      const passed = response.status === expected;
      return {
        type: 'status',
        expected,
        actual: response.status,
        passed,
        message: passed
          ? `HTTP status == ${expected}`
          : `Expected HTTP ${expected}, got ${response.status}`,
      };
    }

    case 'maxLatencyMs': {
      const limit = Number(assertion.expected ?? 1000);
      const passed = response.latencyMs <= limit;
      return {
        type: 'maxLatencyMs',
        expected: limit,
        actual: response.latencyMs,
        passed,
        message: passed
          ? `Latency ${response.latencyMs}ms <= ${limit}ms`
          : `Latency ${response.latencyMs}ms exceeded max ${limit}ms`,
      };
    }

    case 'headerContains': {
      const hdrName = (assertion.target ?? '').toLowerCase();
      const needle = String(assertion.expected ?? '');
      const entry = Object.entries(response.headers).find(([k]) => k.toLowerCase() === hdrName);
      const actual = entry?.[1] ?? '';
      const passed = Boolean(hdrName) && actual.toLowerCase().includes(needle.toLowerCase());
      return {
        type: 'headerContains',
        target: assertion.target,
        expected: needle,
        actual,
        passed,
        message: passed
          ? `Header "${assertion.target}" contains "${needle}"`
          : `Header "${assertion.target}" ("${actual}") does not contain "${needle}"`,
      };
    }

    case 'bodyContains': {
      const needle = String(assertion.expected ?? '');
      const passed = response.body.includes(needle);
      return {
        type: 'bodyContains',
        expected: needle,
        passed,
        message: passed
          ? `Response body contains "${needle}"`
          : `Response body missing expected substring "${needle}"`,
      };
    }

    case 'jsonPathEquals': {
      const expr = assertion.target ?? '$';
      try {
        const parsed = safeJsonParse<unknown>(response.body);
        const matches = queryJsonPath(parsed, expr);
        if (matches.length === 0) {
          return {
            type: 'jsonPathEquals',
            target: expr,
            expected: assertion.expected,
            actual: undefined,
            passed: false,
            message: `JSONPath ${expr} matched no values (expected ${JSON.stringify(assertion.expected)})`,
          };
        }
        const actual = matches.length === 1 ? matches[0] : matches;
        const passed =
          actual === assertion.expected ||
          (typeof actual === 'object' &&
            actual !== null &&
            typeof assertion.expected === 'object' &&
            assertion.expected !== null &&
            JSON.stringify(actual) === JSON.stringify(assertion.expected));
        return {
          type: 'jsonPathEquals',
          target: expr,
          expected: assertion.expected,
          actual,
          passed,
          message: passed
            ? `JSONPath ${expr} == ${JSON.stringify(assertion.expected)}`
            : `JSONPath ${expr} expected ${JSON.stringify(assertion.expected)}, got ${JSON.stringify(actual)}`,
        };
      } catch (err) {
        return {
          type: 'jsonPathEquals',
          target: expr,
          expected: assertion.expected,
          passed: false,
          message: `JSONPath ${expr} failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    default:
      return {
        type: assertion.type,
        passed: false,
        message: `Unsupported assertion type "${String(assertion.type)}"`,
      };
  }
}

/**
 * Executes all requests in a DevAnvil Collection sequentially with active environment &
 * optional `{{env.*}}` interpolation, SSRF protection, and declarative assertions.
 * Zero-dependency alternative to Newman for local & CI API testing.
 */
export async function runCollection(
  collection: { name: string; requests: SavedApiRequest[] },
  options: {
    environmentName?: string;
    variables?: Record<string, string>;
    processEnv?: Record<string, string | undefined>;
    allowPrivate?: boolean;
    timeoutMs?: number;
    stopOnFailure?: boolean;
  } = {},
): Promise<CollectionRunReport> {
  const startedAt = new Date().toISOString();
  const suiteStart = performance.now();
  // Clone variable map so request chaining (`extract`) mutates only this run
  const vars: Record<string, string> = { ...(options.variables ?? {}) };
  const results: RequestRunResult[] = [];

  for (const req of collection.requests) {
    if (!req || typeof req.url !== 'string' || !req.url.trim()) {
      results.push({
        requestId: req?.id || 'invalid',
        name: req?.name || 'Invalid Request',
        method: typeof req?.method === 'string' ? req.method : 'GET',
        resolvedUrl: '',
        latencyMs: 0,
        passed: false,
        error: 'Request is missing a valid "url" string',
        assertions: [],
      });
      if (options.stopOnFailure) break;
      continue;
    }
    const resolved = interpolateRequestWithEnv(
      { method: typeof req.method === 'string' && req.method.trim() ? req.method : 'GET', url: req.url, headers: req.headers, body: req.body },
      vars,
      { processEnv: options.processEnv },
    );
    const reqStart = performance.now();

    try {
      const resp = await executeProxyRequest(
        {
          method: resolved.method,
          url: resolved.url,
          headers: resolved.headers,
          body: resolved.body,
          timeoutMs: options.timeoutMs ?? 10_000,
        },
        { allowPrivate: options.allowPrivate },
      );

      const latencyMs = Math.round((performance.now() - reqStart) * 10) / 10;

      // Request Chaining: extract variables from JSONPath or response headers for subsequent requests
      const extracted: Record<string, string> = {};
      if (Array.isArray(req.extract) && req.extract.length > 0) {
        let parsedBody: unknown;
        let bodyParsed = false;
        for (const ext of req.extract) {
          if (!ext || typeof ext !== 'object') continue;
          const varName = typeof ext.variable === 'string' ? ext.variable.trim() : '';
          const expr = typeof ext.expression === 'string' ? ext.expression.trim() : '';
          if (!varName || !expr || /^(?:__proto__|constructor|prototype)$/.test(varName)) continue;
          if (ext.source === 'header') {
            const targetHdr = expr.toLowerCase();
            const hit = Object.entries(resp.headers).find(([k]) => k.toLowerCase() === targetHdr);
            if (hit) {
              vars[varName] = hit[1];
              extracted[varName] = hit[1];
            }
          } else if (ext.source === 'jsonPath') {
            try {
              if (!bodyParsed) {
                parsedBody = safeJsonParse<unknown>(resp.body);
                bodyParsed = true;
              }
              const matches = queryJsonPath(parsedBody, expr);
              if (matches.length > 0 && matches[0] !== undefined && matches[0] !== null) {
                const val = typeof matches[0] === 'string' ? matches[0] : JSON.stringify(matches[0]);
                vars[varName] = val;
                extracted[varName] = val;
              }
            } catch {
              // Ignore non-JSON body on extraction
            }
          }
        }
      }

      const assertionsToRun: RequestAssertion[] =
        req.assertions && req.assertions.length > 0
          ? req.assertions
          : [{ type: 'status', expected: resp.status >= 200 && resp.status < 300 ? resp.status : 200 }];

      const assertionResults = assertionsToRun.map((a) =>
        evaluateAssertion(a, {
          status: resp.status,
          headers: resp.headers,
          body: resp.body,
          latencyMs,
        }),
      );
      const passed = assertionResults.every((r) => r.passed);
      results.push({
        requestId: req.id,
        name: req.name,
        method: resolved.method,
        resolvedUrl: resolved.url,
        status: resp.status,
        latencyMs,
        passed,
        assertions: assertionResults,
        ...(Object.keys(extracted).length > 0 ? { extracted } : {}),
      });

      if (!passed && options.stopOnFailure) break;
    } catch (err) {
      const latencyMs = Math.round((performance.now() - reqStart) * 10) / 10;
      results.push({
        requestId: req.id,
        name: req.name,
        method: resolved.method,
        resolvedUrl: resolved.url,
        latencyMs,
        passed: false,
        error: err instanceof Error ? err.message : String(err),
        assertions: [],
      });
      if (options.stopOnFailure) break;
    }
  }

  const totalDurationMs = Math.round((performance.now() - suiteStart) * 10) / 10;
  const passedRequests = results.filter((r) => r.passed).length;
  const failedRequests = results.length - passedRequests;

  return {
    collectionName: collection.name,
    environmentName: options.environmentName,
    startedAt,
    totalDurationMs,
    totalRequests: results.length,
    passedRequests,
    failedRequests,
    passed: failedRequests === 0,
    results,
  };
}

function xmlEsc(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Formats a DevAnvil CollectionRunReport into standard JUnit XML for GitHub Actions,
 * GitLab CI, Azure DevOps, and Jenkins test result panels.
 */
export function formatRunReportAsJunitXml(report: CollectionRunReport): string {
  const cases = report.results
    .map((r) => {
      const secs = (r.latencyMs / 1000).toFixed(3);
      const nameAttr = xmlEsc(`${r.method} ${r.name}`);
      const classAttr = xmlEsc(report.collectionName);
      if (r.passed) {
        return `    <testcase classname="${classAttr}" name="${nameAttr}" time="${secs}" />`;
      }
      const failureMsg =
        r.error ??
        r.assertions
          .filter((a) => !a.passed)
          .map((a) => a.message)
          .join('; ');
      return `    <testcase classname="${classAttr}" name="${nameAttr}" time="${secs}">\n      <failure message="${xmlEsc(failureMsg)}" />\n    </testcase>`;
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites tests="${report.totalRequests}" failures="${report.failedRequests}" time="${(report.totalDurationMs / 1000).toFixed(3)}">`,
    `  <testsuite name="${xmlEsc(report.collectionName)}" tests="${report.totalRequests}" failures="${report.failedRequests}" timestamp="${xmlEsc(report.startedAt)}">`,
    cases,
    '  </testsuite>',
    '</testsuites>',
  ].join('\n');
}

import { safeJsonParse } from './security.js';

export interface DiffLine {
  type: 'equal' | 'add' | 'remove';
  leftLine?: number;
  rightLine?: number;
  text: string;
}

export interface TextDiffResult {
  lines: DiffLine[];
  stats: { added: number; removed: number; unchanged: number };
  unified: string;
}

/**
 * Computes an exact line-by-line LCS diff (capped gracefully for huge files).
 */
export function diffText(left: string, right: string): TextDiffResult {
  const a = left.replace(/\r\n/g, '\n').split('\n');
  const b = right.replace(/\r\n/g, '\n').split('\n');
  const m = a.length;
  const n = b.length;

  // Guard DP matrix memory for very large texts (> 2,500 lines each)
  if (m * n > 6_250_000) {
    throw new Error('Diff input too large for exact LCS (exceeds 2,500 x 2,500 line matrix)');
  }

  const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i]![j] = dp[i + 1]![j + 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ type: 'equal', leftLine: i + 1, rightLine: j + 1, text: a[i]! });
      unchanged++;
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      lines.push({ type: 'remove', leftLine: i + 1, text: a[i]! });
      removed++;
      i++;
    } else {
      lines.push({ type: 'add', rightLine: j + 1, text: b[j]! });
      added++;
      j++;
    }
  }
  while (i < m) {
    lines.push({ type: 'remove', leftLine: i + 1, text: a[i]! });
    removed++;
    i++;
  }
  while (j < n) {
    lines.push({ type: 'add', rightLine: j + 1, text: b[j]! });
    added++;
    j++;
  }

  const unified = lines
    .map((l) => (l.type === 'add' ? `+ ${l.text}` : l.type === 'remove' ? `- ${l.text}` : `  ${l.text}`))
    .join('\n');

  return { lines, stats: { added, removed, unchanged }, unified };
}

export interface SemanticChange {
  path: string;
  kind: 'added' | 'removed' | 'changed' | 'type_changed';
  before?: unknown;
  after?: unknown;
}

export interface SemanticJsonDiffResult {
  equal: boolean;
  changes: SemanticChange[];
  summary: { added: number; removed: number; changed: number };
}

function compareJsonValues(a: unknown, b: unknown, path: string, changes: SemanticChange[]): void {
  if (Object.is(a, b)) return;

  const typeA = a === null ? 'null' : Array.isArray(a) ? 'array' : typeof a;
  const typeB = b === null ? 'null' : Array.isArray(b) ? 'array' : typeof b;

  if (typeA !== typeB) {
    changes.push({ path, kind: 'type_changed', before: a, after: b });
    return;
  }

  if (typeA === 'array') {
    const arrA = a as unknown[];
    const arrB = b as unknown[];
    const maxLen = Math.max(arrA.length, arrB.length);
    for (let i = 0; i < maxLen; i++) {
      const elemPath = `${path}[${i}]`;
      if (i >= arrA.length) {
        changes.push({ path: elemPath, kind: 'added', after: arrB[i] });
      } else if (i >= arrB.length) {
        changes.push({ path: elemPath, kind: 'removed', before: arrA[i] });
      } else {
        compareJsonValues(arrA[i], arrB[i], elemPath, changes);
      }
    }
    return;
  }

  if (typeA === 'object') {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const allKeys = Array.from(new Set([...Object.keys(objA), ...Object.keys(objB)])).sort();
    for (const key of allKeys) {
      const propPath = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
      if (!(key in objA)) {
        changes.push({ path: propPath, kind: 'added', after: objB[key] });
      } else if (!(key in objB)) {
        changes.push({ path: propPath, kind: 'removed', before: objA[key] });
      } else {
        compareJsonValues(objA[key], objB[key], propPath, changes);
      }
    }
    return;
  }

  changes.push({ path, kind: 'changed', before: a, after: b });
}

export function diffJsonSemantic(leftJson: string, rightJson: string): SemanticJsonDiffResult {
  const left = safeJsonParse(leftJson);
  const right = safeJsonParse(rightJson);
  const changes: SemanticChange[] = [];
  compareJsonValues(left, right, '$', changes);
  const summary = {
    added: changes.filter((c) => c.kind === 'added').length,
    removed: changes.filter((c) => c.kind === 'removed').length,
    changed: changes.filter((c) => c.kind === 'changed' || c.kind === 'type_changed').length,
  };
  return { equal: changes.length === 0, changes, summary };
}

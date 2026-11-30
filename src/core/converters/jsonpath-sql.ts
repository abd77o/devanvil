import { isDangerousKey } from '../security.js';
import { stripQuotes } from './helpers.js';

export function queryJsonPath(data: unknown, expression: string): unknown[] {
  const expr = expression.trim();
  if (!expr || expr === '$') return [data];

  const normalized = expr.startsWith('$') ? expr.slice(1) : expr;
  const tokens: Array<{ type: 'prop' | 'wildcard' | 'index' | 'recursive'; value: string }> = [];
  let i = 0;
  while (i < normalized.length) {
    if (normalized.startsWith('..', i)) {
      i += 2;
      let name = '';
      while (i < normalized.length && !'.['.includes(normalized[i]!)) {
        name += normalized[i]!;
        i++;
      }
      if (name) tokens.push({ type: 'recursive', value: name });
    } else if (normalized[i] === '.') {
      i++;
      if (normalized[i] === '*') {
        tokens.push({ type: 'wildcard', value: '*' });
        i++;
      } else {
        let name = '';
        while (i < normalized.length && !'.['.includes(normalized[i]!)) {
          name += normalized[i]!;
          i++;
        }
        if (name) tokens.push({ type: 'prop', value: name });
      }
    } else if (normalized[i] === '[') {
      const end = normalized.indexOf(']', i);
      if (end === -1) throw new Error('Unclosed "[" in JSONPath expression');
      const inner = normalized.slice(i + 1, end).trim();
      i = end + 1;
      if (inner === '*') {
        tokens.push({ type: 'wildcard', value: '*' });
      } else if (/^-?\d+$/.test(inner)) {
        tokens.push({ type: 'index', value: inner });
      } else {
        tokens.push({ type: 'prop', value: stripQuotes(inner) });
      }
    } else {
      let name = '';
      while (i < normalized.length && !'.['.includes(normalized[i]!)) {
        name += normalized[i]!;
        i++;
      }
      if (name) tokens.push({ type: 'prop', value: name });
    }
  }

  let results: unknown[] = [data];
  for (const tok of tokens) {
    const next: unknown[] = [];
    for (const item of results) {
      if (item === null || typeof item !== 'object') continue;
      if (tok.type === 'prop') {
        if (
          !Array.isArray(item) &&
          !isDangerousKey(tok.value) &&
          Object.prototype.hasOwnProperty.call(item, tok.value)
        ) {
          next.push((item as Record<string, unknown>)[tok.value]);
        }
      } else if (tok.type === 'index') {
        if (Array.isArray(item)) {
          const idx = Number(tok.value);
          const resolved = idx < 0 ? item.length + idx : idx;
          if (resolved >= 0 && resolved < item.length) next.push(item[resolved]);
        }
      } else if (tok.type === 'wildcard') {
        if (Array.isArray(item)) next.push(...item);
        else next.push(...Object.values(item as Record<string, unknown>));
      } else if (tok.type === 'recursive') {
        collectRecursive(item, tok.value, next);
      }
    }
    results = next;
  }
  return results;
}

function collectRecursive(node: unknown, key: string, acc: unknown[], depth = 0): void {
  if (depth > 32 || !node || typeof node !== 'object' || isDangerousKey(key)) return;
  if (Array.isArray(node)) {
    for (const el of node) collectRecursive(el, key, acc, depth + 1);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(obj, key)) acc.push(obj[key]);
  for (const val of Object.values(obj)) {
    collectRecursive(val, key, acc, depth + 1);
  }
}

const SQL_CLAUSE_BREAKS = [
  'LEFT OUTER JOIN',
  'RIGHT OUTER JOIN',
  'FULL OUTER JOIN',
  'INNER JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'CROSS JOIN',
  'ORDER BY',
  'GROUP BY',
  'INSERT INTO',
  'DELETE FROM',
  'UNION ALL',
  'SELECT',
  'FROM',
  'WHERE',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'VALUES',
  'UPDATE',
  'SET',
  'JOIN',
  'UNION',
  'RETURNING',
];

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'AS', 'ON',
  'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'GROUP', 'BY',
  'ORDER', 'ASC', 'DESC', 'HAVING', 'LIMIT', 'OFFSET', 'DISTINCT', 'UNION',
  'ALL', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE',
  'TABLE', 'INDEX', 'DROP', 'ALTER', 'ADD', 'PRIMARY', 'KEY', 'FOREIGN',
  'REFERENCES', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'COUNT', 'SUM', 'AVG',
  'MIN', 'MAX', 'COALESCE', 'LIKE', 'ILIKE', 'BETWEEN', 'EXISTS', 'RETURNING',
  'WITH', 'TRUE', 'FALSE',
]);

const SQL_CLAUSE_RE = new RegExp(
  `\\s+(${SQL_CLAUSE_BREAKS.map((c) => c.replace(/\s+/g, '\\s+')).join('|')})\\b`,
  'g',
);

export function formatSql(sql: string): string {
  const placeholders: string[] = [];
  const masked = sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"/g, (match) => {
    const id = `__SQL_STR_${placeholders.length}__`;
    placeholders.push(match);
    return id;
  });

  let normalized = masked.replace(/\s+/g, ' ').trim();
  normalized = normalized.replace(/\b[A-Za-z_]+\b/g, (word) => {
    const up = word.toUpperCase();
    return SQL_KEYWORDS.has(up) ? up : word;
  });

  normalized = normalized
    .replace(SQL_CLAUSE_RE, '\n$1')
    .replace(/\s+(AND|OR)\b/g, '\n  $1')
    .replace(/,\s*/g, ',\n  ');

  return normalized.replace(/__SQL_STR_(\d+)__/g, (_, i: string) => placeholders[Number(i)] ?? '');
}

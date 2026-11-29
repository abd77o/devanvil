import { createContext, Script } from 'node:vm';
import { sanitizeObject } from './security.js';

export interface ReDoSAnalysis {
  risk: 'safe' | 'caution' | 'high';
  findings: string[];
}

export interface RegexTokenExplanation {
  token: string;
  category: string;
  description: string;
}

export interface RegexMatchItem {
  index: number;
  end: number;
  match: string;
  groups: string[];
  namedGroups: Record<string, string>;
}

export interface RegexTestResult {
  pattern: string;
  flags: string;
  matches: RegexMatchItem[];
  matchCount: number;
  truncated: boolean;
  replaced?: string;
  executionMs: number;
  redos: ReDoSAnalysis;
  explanation: RegexTokenExplanation[];
}

export const REGEX_PRESETS: Array<{ id: string; name: string; pattern: string; flags: string; sample: string }> = [
  {
    id: 'email',
    name: 'Email Address',
    pattern: '(?<user>[a-zA-Z0-9._%+-]+)@(?<domain>[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})',
    flags: 'g',
    sample: 'Contact dev@devanvil.local or security.team+alerts@example.org for reports.',
  },
  {
    id: 'semver',
    name: 'Semantic Version (SemVer)',
    pattern: 'v?(?<major>0|[1-9]\\d*)\\.(?<minor>0|[1-9]\\d*)\\.(?<patch>0|[1-9]\\d*)(?:-(?<prerelease>[0-9A-Za-z.-]+))?',
    flags: 'g',
    sample: 'Releases: v1.0.0, 2.14.3-beta.1, 0.9.0-rc.2',
  },
  {
    id: 'ipv4',
    name: 'IPv4 Address',
    pattern: '\\b(?:(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\b',
    flags: 'g',
    sample: 'Gateways: 192.168.1.1, 10.0.0.254, invalid 999.1.2.3, public 1.1.1.1',
  },
  {
    id: 'uuid',
    name: 'UUID (v1-v8)',
    pattern: '\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\\b',
    flags: 'g',
    sample: 'req_id=019374f1-52b0-7b1a-9a14-6b9e2d8c4a01 parent=550e8400-e29b-41d4-a716-446655440000',
  },
  {
    id: 'iso8601',
    name: 'ISO-8601 Timestamp',
    pattern: '(?<date>\\d{4}-\\d{2}-\\d{2})T(?<time>\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?)(?<tz>Z|[+-]\\d{2}:\\d{2})',
    flags: 'g',
    sample: 'Started at 2026-11-28T19:00:00Z, finished 2026-11-28T21:15:30.250+02:00',
  },
  {
    id: 'url',
    name: 'HTTP/HTTPS URL',
    pattern: 'https?:\\/\\/[a-zA-Z0-9.-]+(?::\\d{1,5})?(?:\\/[^\\s"\'<>]*)?',
    flags: 'g',
    sample: 'Docs: https://github.com/abd77o/devanvil and http://api.example.com:8080/v1/health',
  },
];

/**
 * Static heuristic detector for Catastrophic Backtracking (ReDoS) anti-patterns.
 */
export function analyzeReDoS(pattern: string): ReDoSAnalysis {
  const findings: string[] = [];
  let risk: ReDoSAnalysis['risk'] = 'safe';

  // Track group stack to detect nested quantifiers like (a+)+, (\w*)*, (a+b?){2,}
  const stack: Array<{ hasQuantifier: boolean; hasAlternation: boolean; content: string }> = [];
  let inCharClass = false;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '[' && !inCharClass) {
      inCharClass = true;
      continue;
    }
    if (ch === ']' && inCharClass) {
      inCharClass = false;
      continue;
    }
    if (inCharClass) continue;

    if (ch === '(') {
      stack.push({ hasQuantifier: false, hasAlternation: false, content: '' });
    } else if (ch === ')') {
      const group = stack.pop();
      if (!group) continue;
      const next = pattern[i + 1];
      const groupIsQuantified = next === '+' || next === '*' || next === '{';
      if (groupIsQuantified && group.hasQuantifier) {
        risk = 'high';
        findings.push(
          `Nested quantifier detected in "(${group.content})${next}" — exponential backtracking risk (ReDoS).`,
        );
      }
      if (groupIsQuantified && group.hasAlternation) {
        const branches = group.content.split('|').map((b) => b.trim());
        const duplicateOrPrefix = branches.some((b, idx) =>
          branches.some((other, j) => idx !== j && b.length > 0 && (b === other || other.startsWith(b))),
        );
        if (duplicateOrPrefix) {
          risk = 'high';
          findings.push(
            `Overlapping quantified alternation "(${group.content})${next}" — can trigger exponential backtracking.`,
          );
        }
      }
      if (stack.length > 0 && (group.hasQuantifier || groupIsQuantified)) {
        stack[stack.length - 1]!.hasQuantifier = true;
      }
    } else {
      if (stack.length > 0) {
        const top = stack[stack.length - 1]!;
        if (ch === '|') top.hasAlternation = true;
        if (ch === '+' || ch === '*' || ch === '{') top.hasQuantifier = true;
        if (top.content.length < 40) top.content += ch;
      }
    }
  }

  // Adjacent unbounded greedy wildcards e.g. .*.* or .+.+
  if (/\.\*[^\n]*\.\*|\.\+[^\n]*\.\+/.test(pattern)) {
    if (risk === 'safe') risk = 'caution';
    findings.push('Multiple greedy ".*" / ".+" wildcards can cause quadratic O(n^2) backtracking on non-matching input.');
  }

  // Backreference inside quantifier e.g. (\w+)\1+
  if (/\\[1-9][+*]|\\[1-9]\{/.test(pattern)) {
    risk = 'high';
    findings.push('Quantified backreference detected (e.g., \\1+) — super-polynomial matching complexity.');
  }

  if (findings.length === 0) {
    findings.push('No common catastrophic backtracking (ReDoS) patterns detected.');
  }
  return { risk, findings };
}

/**
 * Produces a readable token-by-token explanation of a regular expression.
 */
export function explainRegex(pattern: string): RegexTokenExplanation[] {
  const tokens: RegexTokenExplanation[] = [];
  let i = 0;
  const ESCAPES: Record<string, string> = {
    d: 'Any digit (0-9)',
    D: 'Any non-digit character',
    w: 'Any word character (a-z, A-Z, 0-9, _)',
    W: 'Any non-word character',
    s: 'Any whitespace character (space, tab, newline)',
    S: 'Any non-whitespace character',
    b: 'Word boundary',
    B: 'Non-word boundary',
    n: 'Newline character',
    r: 'Carriage return',
    t: 'Tab character',
  };

  while (i < pattern.length && tokens.length < 80) {
    const ch = pattern[i]!;
    if (ch === '\\' && i + 1 < pattern.length) {
      const next = pattern[i + 1]!;
      const tok = `\\${next}`;
      const desc = ESCAPES[next] ?? (/[1-9]/.test(next) ? `Backreference to group #${next}` : `Escaped literal "${next}"`);
      tokens.push({ token: tok, category: 'escape', description: desc });
      i += 2;
    } else if (ch === '[') {
      let j = i + 1;
      while (j < pattern.length) {
        if (pattern[j] === '\\') j += 2;
        else if (pattern[j] === ']') break;
        else j++;
      }
      const cls = pattern.slice(i, j + 1);
      const negated = cls.startsWith('[^');
      tokens.push({
        token: cls,
        category: 'charClass',
        description: negated ? `Any character NOT in set ${cls.slice(2, -1)}` : `Any character in set ${cls.slice(1, -1)}`,
      });
      i = j + 1;
    } else if (ch === '(') {
      if (pattern.startsWith('(?:', i)) {
        tokens.push({ token: '(?:', category: 'group', description: 'Start non-capturing group' });
        i += 3;
      } else if (pattern.startsWith('(?=', i)) {
        tokens.push({ token: '(?=', category: 'lookaround', description: 'Start positive lookahead' });
        i += 3;
      } else if (pattern.startsWith('(?!', i)) {
        tokens.push({ token: '(?!', category: 'lookaround', description: 'Start negative lookahead' });
        i += 3;
      } else if (pattern.startsWith('(?<=', i)) {
        tokens.push({ token: '(?<=', category: 'lookaround', description: 'Start positive lookbehind' });
        i += 4;
      } else if (pattern.startsWith('(?<!', i)) {
        tokens.push({ token: '(?<!', category: 'lookaround', description: 'Start negative lookbehind' });
        i += 4;
      } else if (pattern.startsWith('(?<', i)) {
        const end = pattern.indexOf('>', i + 3);
        if (end !== -1) {
          const name = pattern.slice(i + 3, end);
          tokens.push({ token: pattern.slice(i, end + 1), category: 'group', description: `Start named capturing group "${name}"` });
          i = end + 1;
        } else {
          tokens.push({ token: '(', category: 'group', description: 'Start capturing group' });
          i++;
        }
      } else {
        tokens.push({ token: '(', category: 'group', description: 'Start capturing group' });
        i++;
      }
    } else if (ch === ')') {
      tokens.push({ token: ')', category: 'group', description: 'End group' });
      i++;
    } else if (ch === '{') {
      const m = /^\{(\d+)(?:,(\d*))?\}\??/.exec(pattern.slice(i));
      if (m) {
        const lazy = m[0].endsWith('?') ? ' (lazy)' : '';
        const desc =
          m[2] === undefined
            ? `Exactly ${m[1]} times${lazy}`
            : m[2] === ''
              ? `${m[1]} or more times${lazy}`
              : `Between ${m[1]} and ${m[2]} times${lazy}`;
        tokens.push({ token: m[0], category: 'quantifier', description: desc });
        i += m[0].length;
      } else {
        tokens.push({ token: '{', category: 'literal', description: 'Literal "{"' });
        i++;
      }
    } else if (ch === '*' || ch === '+' || ch === '?') {
      const lazy = pattern[i + 1] === '?';
      const tok = lazy ? `${ch}?` : ch;
      const base = ch === '*' ? '0 or more times' : ch === '+' ? '1 or more times' : 'Optional (0 or 1 time)';
      tokens.push({ token: tok, category: 'quantifier', description: lazy ? `${base} (lazy)` : base });
      i += lazy ? 2 : 1;
    } else if (ch === '^') {
      tokens.push({ token: '^', category: 'anchor', description: 'Start of string (or line with /m)' });
      i++;
    } else if (ch === '$') {
      tokens.push({ token: '$', category: 'anchor', description: 'End of string (or line with /m)' });
      i++;
    } else if (ch === '|') {
      tokens.push({ token: '|', category: 'alternation', description: 'OR (alternation branch)' });
      i++;
    } else if (ch === '.') {
      tokens.push({ token: '.', category: 'wildcard', description: 'Any character (except newline unless /s)' });
      i++;
    } else {
      let lit = ch;
      i++;
      while (i < pattern.length && !'\\[](){}*+?^$|.'.includes(pattern[i]!)) {
        lit += pattern[i]!;
        i++;
      }
      tokens.push({ token: lit, category: 'literal', description: `Literal text "${lit}"` });
    }
  }
  return tokens;
}

const VALID_FLAGS = new Set(['g', 'i', 'm', 's', 'u', 'd']);

// Pre-compiled VM script avoids re-parsing runner source on every regex test call
const REGEX_RUNNER_SCRIPT = new Script(`
  const re = new RegExp(pattern, flags);
  const out = [];
  if (flags.includes('g')) {
    let m;
    while ((m = re.exec(text)) !== null) {
      out.push({
        index: m.index,
        end: m.index + m[0].length,
        match: m[0],
        groups: Array.prototype.slice.call(m, 1).map(g => g === undefined ? '' : String(g)),
        namedGroups: m.groups ? Object.assign({}, m.groups) : {}
      });
      if (out.length >= maxMatches) {
        result.truncated = true;
        break;
      }
      if (m[0].length === 0) re.lastIndex++;
    }
  } else {
    const m = re.exec(text);
    if (m) {
      out.push({
        index: m.index,
        end: m.index + m[0].length,
        match: m[0],
        groups: Array.prototype.slice.call(m, 1).map(g => g === undefined ? '' : String(g)),
        namedGroups: m.groups ? Object.assign({}, m.groups) : {}
      });
    }
  }
  result.matches = out;
  if (typeof replacement === 'string') {
    result.replaced = text.replace(new RegExp(pattern, flags), replacement);
  }
`);

/**
 * Safely tests a regular expression inside an isolated VM context with a hard 250ms timeout.
 */
export function testRegex(
  pattern: string,
  flags: string,
  text: string,
  options: { replacement?: string; timeoutMs?: number; maxMatches?: number } = {},
): RegexTestResult {
  if (pattern.length > 2000) {
    throw new Error('Regex pattern exceeds 2,000 character safety limit');
  }
  if (text.length > 250_000) {
    throw new Error('Test input exceeds 250,000 character safety limit');
  }
  if (typeof options.replacement === 'string' && options.replacement.length > 10_000) {
    throw new Error('Replacement string exceeds 10,000 character safety limit');
  }

  const sanitizedFlags = Array.from(new Set(flags.split('').filter((f) => VALID_FLAGS.has(f)))).join('');
  // Validate regex syntax upfront
  new RegExp(pattern, sanitizedFlags);

  const redos = analyzeReDoS(pattern);
  const explanation = explainRegex(pattern);
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 250, 20), 1000);
  const maxMatches = Math.min(Math.max(options.maxMatches ?? 500, 1), 2000);

  const start = performance.now();
  const sandbox = {
    pattern,
    flags: sanitizedFlags,
    text,
    replacement: options.replacement,
    maxMatches,
    result: { matches: [] as RegexMatchItem[], truncated: false, replaced: undefined as string | undefined },
  };
  const ctx = createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });

  try {
    REGEX_RUNNER_SCRIPT.runInContext(ctx, { timeout: timeoutMs });
  } catch (err) {
    const msg = (err as Error).message || '';
    if (msg.includes('timed out')) {
      throw new Error(`Regex execution aborted after ${timeoutMs}ms (possible ReDoS catastrophic backtracking)`);
    }
    throw err;
  }

  const executionMs = Math.round((performance.now() - start) * 100) / 100;
  const cleanMatches = sandbox.result.matches.map((m) => ({
    ...m,
    namedGroups: sanitizeObject(m.namedGroups) as Record<string, string>,
  }));
  return {
    pattern,
    flags: sanitizedFlags,
    matches: cleanMatches,
    matchCount: cleanMatches.length,
    truncated: sandbox.result.truncated,
    ...(sandbox.result.replaced !== undefined ? { replaced: sandbox.result.replaced } : {}),
    executionMs,
    redos,
    explanation,
  };
}

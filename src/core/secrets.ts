import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDangerousKey } from './security.js';
import { DEVANVIL_VERSION } from './version.js';

export interface SecretRule {
  id: string;
  name: string;
  severity: 'critical' | 'high' | 'medium';
  pattern: string;
  flags?: string;
}

export interface SecretFinding {
  ruleId: string;
  name: string;
  severity: 'critical' | 'high' | 'medium';
  line: number;
  column: number;
  start: number;
  end: number;
  masked: string;
  entropy: number;
}

export interface SecretScanResult {
  clean: boolean;
  totalFindings: number;
  summary: { critical: number; high: number; medium: number };
  findings: SecretFinding[];
  redactedText: string;
}

// All rules are strictly linear-time (zero nested quantifiers / ReDoS-safe)
export const SECRET_RULES: SecretRule[] = [
  { id: 'GITHUB_PAT', name: 'GitHub Personal Access Token', severity: 'critical', pattern: '\\bghp_[A-Za-z0-9]{30,64}\\b' },
  { id: 'GITHUB_FINE_GRAINED', name: 'GitHub Fine-Grained PAT', severity: 'critical', pattern: '\\bgithub_pat_[A-Za-z0-9_]{30,120}\\b' },
  { id: 'GITHUB_OAUTH', name: 'GitHub OAuth / App Token', severity: 'critical', pattern: '\\bgh[ousr]_[A-Za-z0-9]{30,64}\\b' },
  { id: 'AWS_ACCESS_KEY', name: 'AWS Access Key ID', severity: 'critical', pattern: '\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b' },
  { id: 'OPENAI_KEY', name: 'OpenAI API Key', severity: 'critical', pattern: '\\bsk-(?:proj-|live-|svcacct-)?[A-Za-z0-9_-]{24,120}\\b' },
  { id: 'ANTHROPIC_KEY', name: 'Anthropic API Key', severity: 'critical', pattern: '\\bsk-ant-[A-Za-z0-9_-]{24,140}\\b' },
  { id: 'GOOGLE_API_KEY', name: 'Google Cloud / Gemini API Key', severity: 'high', pattern: '\\bAIza[0-9A-Za-z_-]{35}\\b' },
  { id: 'STRIPE_SECRET', name: 'Stripe Secret / Restricted Key', severity: 'critical', pattern: '\\b[sr]k_(?:live|test)_[0-9A-Za-z]{20,99}\\b' },
  { id: 'SLACK_TOKEN', name: 'Slack API Token', severity: 'critical', pattern: '\\bxox[baprs]-[0-9A-Za-z-]{16,80}\\b' },
  { id: 'SLACK_WEBHOOK', name: 'Slack Incoming Webhook URL', severity: 'high', pattern: 'https://hooks\\.slack\\.com/services/T[A-Z0-9]{6,}/B[A-Z0-9]{6,}/[A-Za-z0-9]{16,}' },
  { id: 'DISCORD_WEBHOOK', name: 'Discord Webhook URL', severity: 'high', pattern: 'https://(?:ptb\\.|canary\\.)?discord(?:app)?\\.com/api/webhooks/\\d{15,22}/[A-Za-z0-9_-]{30,90}' },
  { id: 'SENDGRID_KEY', name: 'SendGrid API Key', severity: 'critical', pattern: '\\bSG\\.[A-Za-z0-9_-]{16,32}\\.[A-Za-z0-9_-]{32,64}\\b' },
  { id: 'NPM_TOKEN', name: 'npm Access Token', severity: 'critical', pattern: '\\bnpm_[A-Za-z0-9]{30,64}\\b' },
  { id: 'PYPI_TOKEN', name: 'PyPI API Token', severity: 'critical', pattern: '\\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{30,180}\\b' },
  { id: 'PRIVATE_KEY_PEM', name: 'Private Cryptographic Key (PEM)', severity: 'critical', pattern: '-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----' },
  { id: 'DB_URI_CREDS', name: 'Database Connection String with Password', severity: 'critical', pattern: '\\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\\+srv)?|rediss?)://[^\\s:/@]{1,64}:[^\\s/@]{4,128}@[^\\s/]+' },
  { id: 'JWT_TOKEN', name: 'JSON Web Token (JWT)', severity: 'medium', pattern: '\\beyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{10,}\\b' },
  { id: 'GENERIC_SECRET_ASSIGN', name: 'Hardcoded Secret / Password Assignment', severity: 'high', pattern: '\\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret|db[_-]?password|password)\\s*[:=]\\s*["\']?([A-Za-z0-9_/+=-]{14,128})["\']?', flags: 'gi' },
];

export function calculateShannonEntropy(value: string): number {
  if (!value.length) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = value.length;
  for (const c of counts.values()) {
    const p = c / len;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 100) / 100;
}

function maskSecret(raw: string): string {
  if (raw.length <= 8) return '****';
  return `${raw.slice(0, 4)}…${raw.slice(-4)}`;
}

function buildLineOffsets(text: string): number[] {
  const offsets = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') offsets.push(i + 1);
  }
  return offsets;
}

function indexToLineCol(offsets: number[], index: number): { line: number; column: number } {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid]! <= index) lo = mid + 1;
    else hi = mid - 1;
  }
  const lineIdx = Math.max(0, hi);
  return { line: lineIdx + 1, column: index - offsets[lineIdx]! + 1 };
}

export const DEFAULT_SCAN_MAX_CHARS = 512 * 1024; // 524,288 chars — aligned with directory/staged byte cap
const HARD_MAX_SCAN_CHARS = 4 * 1024 * 1024;

export function scanSecrets(
  input: string,
  options: { checkHighEntropy?: boolean; entropyThreshold?: number; maxChars?: number } = {},
): SecretScanResult {
  const maxChars = Math.min(Math.max(options.maxChars ?? DEFAULT_SCAN_MAX_CHARS, 1024), HARD_MAX_SCAN_CHARS);
  if (input.length > maxChars) {
    throw new Error(`Secret scanner input exceeds ${maxChars.toLocaleString('en-US')} character safety limit`);
  }

  const checkEntropy = options.checkHighEntropy !== false;
  const entropyThreshold = options.entropyThreshold ?? 4.3;
  const lineOffsets = buildLineOffsets(input);
  const suppressedLines = new Set<number>();
  const splitLines = input.split('\n');
  for (let i = 0; i < splitLines.length; i++) {
    const ln = splitLines[i]!;
    if (/devanvil[-:]ignore-next-line/i.test(ln)) {
      suppressedLines.add(i + 2); // 1-based next line
    } else if (/devanvil[-:]ignore\b/i.test(ln)) {
      suppressedLines.add(i + 1); // 1-based current line
    }
  }
  const rawFindings: SecretFinding[] = [];

  for (const rule of SECRET_RULES) {
    const flags = rule.flags ?? 'g';
    const re = new RegExp(rule.pattern, flags.includes('g') ? flags : `${flags}g`);
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const matched = m[1] ?? m[0];
      const matchStart = m[1] ? m.index + m[0].indexOf(m[1]) : m.index;
      const matchEnd = matchStart + matched.length;

      // Skip obvious placeholders in generic rule
      if (
        rule.id === 'GENERIC_SECRET_ASSIGN' &&
        /^(?:your[_-]|changeme|example|placeholder|redacted|xxxxxxxx|00000000|\$\{|process\.env)/i.test(matched)
      ) {
        if (m[0].length === 0) re.lastIndex++;
        continue;
      }

      const loc = indexToLineCol(lineOffsets, matchStart);
      if (suppressedLines.has(loc.line)) {
        if (m[0].length === 0) re.lastIndex++;
        continue;
      }
      rawFindings.push({
        ruleId: rule.id,
        name: rule.name,
        severity: rule.severity,
        line: loc.line,
        column: loc.column,
        start: matchStart,
        end: matchEnd,
        masked: maskSecret(matched),
        entropy: calculateShannonEntropy(matched),
      });
      if (m[0].length === 0) re.lastIndex++;
    }
  }

  function isLikelySequentialAlphabet(s: string): boolean {
    if (s.includes('0123456789') || s.includes('ABCDEFGH') || s.includes('abcdefgh') || s.includes('QWERTYUI')) {
      return true;
    }
    // Check long ascending ASCII runs (e.g. Base32/Base64/NanoID charset tables)
    let run = 1;
    let maxRun = 1;
    for (let i = 1; i < s.length; i++) {
      if (s.charCodeAt(i) === s.charCodeAt(i - 1) + 1) {
        run++;
        if (run > maxRun) maxRun = run;
      } else {
        run = 1;
      }
    }
    return maxRun >= 7;
  }

  // Optional high-entropy quoted/assigned token scan
  if (checkEntropy) {
    const entropyRe = /["'=\s]([A-Za-z0-9_/+=-]{24,96})["'\s,;]?/g;
    let m: RegExpExecArray | null;
    while ((m = entropyRe.exec(input)) !== null) {
      const candidate = m[1]!;
      const start = m.index + m[0].indexOf(candidate);
      const end = start + candidate.length;
      // Ignore file paths, pure hex hashes, URLs, charset alphabets, or already-covered spans
      if (candidate.includes('/') && candidate.split('/').length > 3) continue;
      if (/^[0-9a-f]{32,64}$/i.test(candidate)) continue;
      if (isLikelySequentialAlphabet(candidate)) continue;
      if (rawFindings.some((f) => start < f.end && end > f.start)) continue;

      const hasMixedClasses = /[a-z]/.test(candidate) && /[A-Z]/.test(candidate) && /\d/.test(candidate);
      const ent = calculateShannonEntropy(candidate);
      if (hasMixedClasses && ent >= entropyThreshold) {
        const loc = indexToLineCol(lineOffsets, start);
        if (suppressedLines.has(loc.line)) continue;
        rawFindings.push({
          ruleId: 'HIGH_ENTROPY_TOKEN',
          name: 'High-Entropy Secret Candidate',
          severity: 'medium',
          line: loc.line,
          column: loc.column,
          start,
          end,
          masked: maskSecret(candidate),
          entropy: ent,
        });
      }
    }
  }

  // Sort by position and remove overlapping lower-priority duplicates
  const sevRank: Record<SecretFinding['severity'], number> = { critical: 3, high: 2, medium: 1 };
  rawFindings.sort((a, b) => a.start - b.start || sevRank[b.severity] - sevRank[a.severity]);

  const findings: SecretFinding[] = [];
  for (const f of rawFindings) {
    const prev = findings[findings.length - 1];
    if (prev && f.start < prev.end) {
      if (sevRank[f.severity] > sevRank[prev.severity]) {
        findings[findings.length - 1] = f;
      }
      continue;
    }
    findings.push(f);
  }

  // Build redacted output cleanly from right to left
  let redacted = input;
  for (let i = findings.length - 1; i >= 0; i--) {
    const f = findings[i]!;
    redacted = `${redacted.slice(0, f.start)}[REDACTED:${f.ruleId}]${redacted.slice(f.end)}`;
  }

  const summary = {
    critical: findings.filter((f) => f.severity === 'critical').length,
    high: findings.filter((f) => f.severity === 'high').length,
    medium: findings.filter((f) => f.severity === 'medium').length,
  };

  return {
    clean: findings.length === 0,
    totalFindings: findings.length,
    summary,
    findings,
    redactedText: redacted,
  };
}

export interface EnvValidationIssue {
  line: number;
  key?: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface EnvAnalysisResult {
  keys: string[];
  valuesCount: number;
  issues: EnvValidationIssue[];
  missingFromTarget: string[];
  extraInTarget: string[];
  secretFindingsCount: number;
}

function parseEnvEntries(content: string): { map: Map<string, { value: string; line: number }>; issues: EnvValidationIssue[] } {
  const map = new Map<string, { value: string; line: number }>();
  const issues: EnvValidationIssue[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');

  lines.forEach((rawLine, i) => {
    const lineNum = i + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const cleanLine = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eq = cleanLine.indexOf('=');
    if (eq <= 0) {
      issues.push({ line: lineNum, severity: 'error', message: `Malformed .env line (missing "="): "${trimmed.slice(0, 40)}"` });
      return;
    }
    const key = cleanLine.slice(0, eq).trim();
    const rawVal = cleanLine.slice(eq + 1).trim();
    if (isDangerousKey(key)) {
      issues.push({ line: lineNum, key, severity: 'error', message: `Forbidden prototype key "${key}"` });
      return;
    }
    if (!/^[A-Z_][A-Z0-9_]*$/i.test(key)) {
      issues.push({ line: lineNum, key, severity: 'warning', message: `Non-standard env key name "${key}"` });
    }
    if (map.has(key)) {
      issues.push({ line: lineNum, key, severity: 'warning', message: `Duplicate key "${key}" (overrides line ${map.get(key)!.line})` });
    }
    if (rawVal === '') {
      issues.push({ line: lineNum, key, severity: 'info', message: `Empty value for "${key}"` });
    } else if (!rawVal.startsWith('"') && !rawVal.startsWith("'") && /\s/.test(rawVal) && !rawVal.includes('#')) {
      issues.push({ line: lineNum, key, severity: 'warning', message: `Unquoted whitespace in value for "${key}" — wrap in quotes` });
    }
    map.set(key, { value: rawVal, line: lineNum });
  });

  return { map, issues };
}

export function analyzeEnvFile(envContent: string, exampleContent?: string): EnvAnalysisResult {
  const target = parseEnvEntries(envContent);
  const issues = [...target.issues];
  const missingFromTarget: string[] = [];
  const extraInTarget: string[] = [];

  if (exampleContent && exampleContent.trim().length > 0) {
    const example = parseEnvEntries(exampleContent);
    for (const k of example.map.keys()) {
      if (!target.map.has(k)) missingFromTarget.push(k);
    }
    for (const k of target.map.keys()) {
      if (!example.map.has(k)) extraInTarget.push(k);
    }
    if (missingFromTarget.length > 0) {
      issues.push({
        line: 0,
        severity: 'error',
        message: `Missing ${missingFromTarget.length} key(s) defined in .env.example: ${missingFromTarget.join(', ')}`,
      });
    }
  }

  const secretScan = scanSecrets(envContent, { checkHighEntropy: false });
  return {
    keys: Array.from(target.map.keys()),
    valuesCount: target.map.size,
    issues,
    missingFromTarget,
    extraInTarget,
    secretFindingsCount: secretScan.totalFindings,
  };
}

export interface DirectorySecretFinding extends SecretFinding {
  file: string;
}

export type SkipReason = 'oversized' | 'binary' | 'ignored' | 'unreadable' | 'symlink' | 'empty';

export interface SkippedFileEntry {
  file: string;
  reason: SkipReason;
}

export type IncompleteScanReason = 'oversized' | 'unreadable' | 'unreadableDirectory' | 'maxFiles' | 'maxDepth';

export interface DirectoryScanResult {
  rootDir: string;
  scannedFiles: number;
  skippedFiles: number;
  skippedReasons: Record<SkipReason, number>;
  skippedDetails: SkippedFileEntry[];
  incomplete: boolean;
  incompleteReasons: IncompleteScanReason[];
  clean: boolean;
  totalFindings: number;
  summary: { critical: number; high: number; medium: number };
  findings: DirectorySecretFinding[];
}

const DEFAULT_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-test',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.venv',
  '__pycache__',
  'target',
  'vendor',
  '.cache',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.tar', '.tgz',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.wasm', '.exe', '.dll', '.so', '.dylib',
]);

function parseIgnoreFile(ignorePath: string): RegExp[] {
  if (!fs.existsSync(ignorePath)) return [];
  try {
    const raw = fs.readFileSync(ignorePath, 'utf8');
    const regexes: RegExp[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
      const clean = trimmed.replace(/^\/+/, '').replace(/\/+$/, '');
      if (!clean) continue;
      const escaped = clean
        .replace(/\*+/g, (stars) => (stars.length >= 2 ? '\0GLOBSTAR\0' : '\0STAR\0'))
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/(?:\0GLOBSTAR\0\/?)+/g, '.*')
        .replace(/\0STAR\0/g, '[^/]*');
      regexes.push(new RegExp(`(^|/)${escaped}($|/)`));
    }
    return regexes;
  } catch {
    return [];
  }
}

function loadIgnoreMatchers(rootDir: string, respectGitignore: boolean): RegExp[] {
  const out: RegExp[] = [];
  if (respectGitignore) {
    out.push(...parseIgnoreFile(path.join(rootDir, '.gitignore')));
  }
  // Always honor .devanvilignore if present
  out.push(...parseIgnoreFile(path.join(rootDir, '.devanvilignore')));
  return out;
}

export function scanDirectory(
  targetDir: string,
  options?: { maxFiles?: number; maxDepth?: number; maxFileBytes?: number; checkHighEntropy?: boolean; respectGitignore?: boolean },
): DirectoryScanResult {
  const rootDir = path.resolve(targetDir);
  if (!fs.existsSync(rootDir)) {
    throw new Error(`Directory not found: ${targetDir}`);
  }
  const stat = fs.statSync(rootDir);
  const rawMaxFiles = options?.maxFiles ?? 2000;
  if (!Number.isFinite(rawMaxFiles) || rawMaxFiles < 1) {
    throw new Error(`Invalid maxFiles option: ${String(options?.maxFiles)}`);
  }
  const maxFiles = Math.min(Math.max(Math.floor(rawMaxFiles), 1), 10_000);
  const rawMaxDepth = options?.maxDepth ?? 20;
  if (!Number.isFinite(rawMaxDepth) || rawMaxDepth < 0) {
    throw new Error(`Invalid maxDepth option: ${String(options?.maxDepth)}`);
  }
  const maxDepth = Math.min(Math.max(Math.floor(rawMaxDepth), 0), 100);
  const rawMaxFileBytes = options?.maxFileBytes ?? DEFAULT_SCAN_MAX_CHARS;
  if (!Number.isFinite(rawMaxFileBytes) || rawMaxFileBytes < 1) {
    throw new Error(`Invalid maxFileBytes option: ${String(options?.maxFileBytes)}`);
  }
  const maxFileBytes = Math.min(Math.max(Math.floor(rawMaxFileBytes), 1024), HARD_MAX_SCAN_CHARS);
  const respectGitignore = options?.respectGitignore !== false;

  const findings: DirectorySecretFinding[] = [];
  let scannedFiles = 0;
  let skippedFiles = 0;
  const skippedReasons: Record<SkipReason, number> = {
    oversized: 0,
    binary: 0,
    ignored: 0,
    unreadable: 0,
    symlink: 0,
    empty: 0,
  };
  const skippedDetails: SkippedFileEntry[] = [];
  const recordSkip = (file: string, reason: SkipReason) => {
    skippedFiles++;
    skippedReasons[reason]++;
    if (skippedDetails.length < 100) {
      skippedDetails.push({ file, reason });
    }
  };

  if (stat.isFile()) {
    if (stat.size > maxFileBytes) {
      throw new Error(`File exceeds max scan size (${maxFileBytes} bytes): ${targetDir}`);
    }
    const content = fs.readFileSync(rootDir, 'utf8');
    const res = scanSecrets(content, { checkHighEntropy: options?.checkHighEntropy !== false, maxChars: maxFileBytes });
    scannedFiles = 1;
    for (const f of res.findings) {
      findings.push({ ...f, file: path.basename(rootDir) });
    }
    return {
      rootDir: path.dirname(rootDir),
      scannedFiles,
      skippedFiles,
      skippedReasons,
      skippedDetails,
      incomplete: false,
      incompleteReasons: [],
      clean: findings.length === 0,
      totalFindings: findings.length,
      summary: res.summary,
      findings,
    };
  }

  const ignorePatterns = loadIgnoreMatchers(rootDir, respectGitignore);
  const incompleteReasonSet = new Set<IncompleteScanReason>();

  function walk(currentDir: string, depth: number): void {
    if (depth > maxDepth) {
      incompleteReasonSet.add('maxDepth');
      return;
    }
    if (scannedFiles >= maxFiles) {
      incompleteReasonSet.add('maxFiles');
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      const relDir = path.relative(rootDir, currentDir).split(path.sep).join('/') || '.';
      recordSkip(relDir, 'unreadable');
      incompleteReasonSet.add('unreadableDirectory');
      return;
    }

    for (const entry of entries) {
      if (scannedFiles >= maxFiles) {
        incompleteReasonSet.add('maxFiles');
        break;
      }
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = path.relative(rootDir, fullPath).split(path.sep).join('/');

      if (entry.isSymbolicLink()) {
        recordSkip(relPosix, 'symlink');
        continue;
      }

      if (entry.isDirectory()) {
        if (DEFAULT_SKIP_DIRS.has(entry.name)) {
          recordSkip(relPosix, 'ignored');
          continue;
        }
        if (ignorePatterns.some((re) => re.test(relPosix))) {
          recordSkip(relPosix, 'ignored');
          continue;
        }
        walk(fullPath, depth + 1);
        continue;
      }

      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTS.has(ext)) {
        recordSkip(relPosix, 'binary');
        continue;
      }
      if (entry.name === 'package-lock.json') {
        recordSkip(relPosix, 'ignored');
        continue;
      }
      if (ignorePatterns.some((re) => re.test(relPosix))) {
        recordSkip(relPosix, 'ignored');
        continue;
      }

      let fileStat: fs.Stats;
      try {
        fileStat = fs.statSync(fullPath);
      } catch {
        recordSkip(relPosix, 'unreadable');
        incompleteReasonSet.add('unreadable');
        continue;
      }
      if (fileStat.size === 0) {
        recordSkip(relPosix, 'empty');
        continue;
      }
      if (fileStat.size > maxFileBytes) {
        recordSkip(relPosix, 'oversized');
        incompleteReasonSet.add('oversized');
        continue;
      }

      let buf: Buffer;
      try {
        buf = fs.readFileSync(fullPath);
      } catch {
        recordSkip(relPosix, 'unreadable');
        incompleteReasonSet.add('unreadable');
        continue;
      }
      // Binary sniff (check first 4KB for NUL bytes)
      const sniffLen = Math.min(buf.length, 4096);
      let isBinary = false;
      for (let i = 0; i < sniffLen; i++) {
        if (buf[i] === 0) {
          isBinary = true;
          break;
        }
      }
      if (isBinary) {
        recordSkip(relPosix, 'binary');
        continue;
      }

      const text = buf.toString('utf8');
      if (text.length > maxFileBytes) {
        recordSkip(relPosix, 'oversized');
        incompleteReasonSet.add('oversized');
        continue;
      }
      scannedFiles++;
      const res = scanSecrets(text, { checkHighEntropy: options?.checkHighEntropy !== false, maxChars: maxFileBytes });
      for (const f of res.findings) {
        findings.push({ ...f, file: relPosix });
      }
    }
  }

  walk(rootDir, 0);

  const incompleteReasons = Array.from(incompleteReasonSet);
  const incomplete = incompleteReasons.length > 0;

  return {
    rootDir,
    scannedFiles,
    skippedFiles,
    skippedReasons,
    skippedDetails,
    incomplete,
    incompleteReasons,
    clean: findings.length === 0,
    totalFindings: findings.length,
    summary: {
      critical: findings.filter((f) => f.severity === 'critical').length,
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
    },
    findings,
  };
}

/**
 * Scans ONLY files currently staged in the Git index (`git diff --cached`),
 * reading each staged blob directly via `git show :<file>` so unstaged working-tree edits
 * never cause false alarms in pre-commit hooks. Honors `.devanvilignore` and inline `devanvil-ignore`.
 */
export function scanGitStaged(
  targetDir = '.',
  options?: { maxFileBytes?: number; checkHighEntropy?: boolean },
): DirectoryScanResult {
  const rootDir = path.resolve(targetDir);
  const maxFileBytes = Math.min(Math.max(options?.maxFileBytes ?? DEFAULT_SCAN_MAX_CHARS, 1024), HARD_MAX_SCAN_CHARS);
  const ignorePatterns = parseIgnoreFile(path.join(rootDir, '.devanvilignore'));

  let rawList: string;
  try {
    rawList = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (err) {
    throw new Error(`Failed to list Git staged files in ${rootDir}: ${err instanceof Error ? err.message : String(err)}`);
  }

  const stagedFiles = rawList.split('\0').filter(Boolean);
  const findings: DirectorySecretFinding[] = [];
  let scannedFiles = 0;
  let skippedFiles = 0;
  const skippedReasons: Record<SkipReason, number> = {
    oversized: 0,
    binary: 0,
    ignored: 0,
    unreadable: 0,
    symlink: 0,
    empty: 0,
  };
  const skippedDetails: SkippedFileEntry[] = [];
  const recordSkip = (file: string, reason: SkipReason) => {
    skippedFiles++;
    skippedReasons[reason]++;
    if (skippedDetails.length < 100) {
      skippedDetails.push({ file, reason });
    }
  };

  for (const relPosix of stagedFiles) {
    const ext = path.extname(relPosix).toLowerCase();
    if (BINARY_EXTS.has(ext)) {
      recordSkip(relPosix, 'binary');
      continue;
    }
    if (path.basename(relPosix) === 'package-lock.json') {
      recordSkip(relPosix, 'ignored');
      continue;
    }
    if (ignorePatterns.some((re) => re.test(relPosix))) {
      recordSkip(relPosix, 'ignored');
      continue;
    }

    let buf: Buffer;
    try {
      buf = execFileSync('git', ['show', `:${relPosix}`], {
        cwd: rootDir,
        maxBuffer: maxFileBytes + 64 * 1024,
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      recordSkip(relPosix, code === 'ENOBUFS' ? 'oversized' : 'unreadable');
      continue;
    }
    if (buf.length === 0) {
      recordSkip(relPosix, 'empty');
      continue;
    }
    if (buf.length > maxFileBytes) {
      recordSkip(relPosix, 'oversized');
      continue;
    }
    const sniffLen = Math.min(buf.length, 4096);
    let isBinary = false;
    for (let i = 0; i < sniffLen; i++) {
      if (buf[i] === 0) {
        isBinary = true;
        break;
      }
    }
    if (isBinary) {
      recordSkip(relPosix, 'binary');
      continue;
    }

    const text = buf.toString('utf8');
    if (text.length > maxFileBytes) {
      recordSkip(relPosix, 'oversized');
      continue;
    }
    scannedFiles++;
    const res = scanSecrets(text, { checkHighEntropy: options?.checkHighEntropy !== false, maxChars: maxFileBytes });
    for (const f of res.findings) {
      findings.push({ ...f, file: relPosix });
    }
  }

  const incompleteReasonSet = new Set<IncompleteScanReason>();
  if (skippedReasons.oversized > 0) incompleteReasonSet.add('oversized');
  if (skippedReasons.unreadable > 0) incompleteReasonSet.add('unreadable');
  const incompleteReasons = Array.from(incompleteReasonSet);

  return {
    rootDir,
    scannedFiles,
    skippedFiles,
    skippedReasons,
    skippedDetails,
    incomplete: incompleteReasons.length > 0,
    incompleteReasons,
    clean: findings.length === 0,
    totalFindings: findings.length,
    summary: {
      critical: findings.filter((f) => f.severity === 'critical').length,
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
    },
    findings,
  };
}

/**
 * Formats directory or single-file secret scan findings into valid SARIF 2.1.0 JSON
 * for direct upload to GitHub Code Scanning (`github/codeql-action/upload-sarif`).
 * Raw secrets are NEVER written into SARIF — only masked fingerprints.
 */
export function formatSecretsAsSarif(
  findings: DirectorySecretFinding[],
  toolVersion = DEVANVIL_VERSION,
): Record<string, unknown> {
  const rulesMap = new Map<string, { id: string; name: string; severity: string }>();
  for (const r of SECRET_RULES) {
    rulesMap.set(r.id, { id: r.id, name: r.name, severity: r.severity });
  }
  rulesMap.set('HIGH_ENTROPY_TOKEN', {
    id: 'HIGH_ENTROPY_TOKEN',
    name: 'High-Entropy Secret Candidate',
    severity: 'medium',
  });

  const levelFor = (sev: string): 'error' | 'warning' | 'note' =>
    sev === 'critical' ? 'error' : sev === 'high' ? 'warning' : 'note';

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'DevAnvil Secret Guard',
            version: toolVersion,
            informationUri: 'https://github.com/abd77o/devanvil',
            rules: Array.from(rulesMap.values()).map((r) => ({
              id: r.id,
              name: r.id,
              shortDescription: { text: r.name },
              defaultConfiguration: { level: levelFor(r.severity) },
              properties: { tags: ['security', 'secrets'] },
            })),
          },
        },
        results: findings.map((f) => ({
          ruleId: f.ruleId,
          level: levelFor(f.severity),
          message: {
            text: `Potential leaked secret (${f.name}): masked fingerprint "${f.masked}" (Shannon entropy ${f.entropy})`,
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file || 'stdin' },
                region: {
                  startLine: Math.max(1, f.line),
                  startColumn: Math.max(1, f.column),
                },
              },
            },
          ],
        })),
      },
    ],
  };
}


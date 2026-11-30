import { existsSync, readFileSync } from 'node:fs';

const USE_COLOR = !process.env.NO_COLOR && process.stdout.isTTY;

export const c = {
  bold: (s: string) => (USE_COLOR ? `\x1b[1m${s}\x1b[0m` : s),
  amber: (s: string) => (USE_COLOR ? `\x1b[33m${s}\x1b[0m` : s),
  cyan: (s: string) => (USE_COLOR ? `\x1b[36m${s}\x1b[0m` : s),
  green: (s: string) => (USE_COLOR ? `\x1b[32m${s}\x1b[0m` : s),
  red: (s: string) => (USE_COLOR ? `\x1b[31m${s}\x1b[0m` : s),
  dim: (s: string) => (USE_COLOR ? `\x1b[2m${s}\x1b[0m` : s),
};

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
  multiFlags: Record<string, string[]>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  const multiFlags: Record<string, string[]> = {};
  const recordFlag = (key: string, val: string | boolean) => {
    flags[key] = val;
    if (typeof val === 'string') {
      if (!multiFlags[key]) multiFlags[key] = [];
      multiFlags[key]!.push(val);
    }
  };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        recordFlag(token.slice(2, eq), token.slice(eq + 1));
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && (!next.startsWith('-') || /^-\d+(?:\.\d+)?$/.test(next))) {
          recordFlag(key, next);
          i++;
        } else {
          recordFlag(key, true);
        }
      }
    } else if (token.startsWith('-') && token.length === 2) {
      const key = token.slice(1);
      const next = argv[i + 1];
      if (next !== undefined && (!next.startsWith('-') || /^-\d+(?:\.\d+)?$/.test(next))) {
        recordFlag(key, next);
        i++;
      } else {
        recordFlag(key, true);
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags, multiFlags };
}

export function parseStrictIntFlag(
  value: string | boolean | undefined,
  flagName: string,
  opts: { defaultValue?: number; min: number; max: number },
): number {
  if (value === undefined) {
    if (opts.defaultValue !== undefined) return opts.defaultValue;
    throw new Error(`Missing required integer flag --${flagName}`);
  }
  if (typeof value !== 'string') {
    throw new Error(`Invalid --${flagName}: expected an integer between ${opts.min} and ${opts.max}`);
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`Invalid --${flagName} "${value}": expected an integer between ${opts.min} and ${opts.max}`);
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < opts.min || parsed > opts.max) {
    throw new Error(`Invalid --${flagName} "${value}": must be between ${opts.min} and ${opts.max}`);
  }
  return parsed;
}

export function parseStrictNumberFlag(
  value: string | boolean | undefined,
  flagName: string,
  opts: { min: number; max: number },
): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new Error(`Invalid --${flagName}: expected a number between ${opts.min} and ${opts.max}`);
  }
  const trimmed = value.trim();
  if (!trimmed || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    throw new Error(`Invalid --${flagName} "${value}": expected a finite number between ${opts.min} and ${opts.max}`);
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < opts.min || parsed > opts.max) {
    throw new Error(`Invalid --${flagName} "${value}": must be between ${opts.min} and ${opts.max}`);
  }
  return parsed;
}

export function parseHeaderFlags(entries: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of entries) {
    const colon = raw.indexOf(':');
    if (colon <= 0) {
      throw new Error(`Invalid --header "${raw}" (expected "Name: Value")`);
    }
    const name = raw.slice(0, colon).trim();
    const value = raw.slice(colon + 1).trim();
    if (!name) throw new Error(`Invalid --header "${raw}" (empty header name)`);
    out[name] = value;
  }
  return out;
}

const LIKELY_FILE_PATH_RE =
  /^(?:\.{1,2}[\\/]|\/|[A-Za-z]:[\\/])|\.(?:json|ya?ml|toml|xml|csv|env|log|pem|crt|cer|har|http|rest|proto|sql|txt|md)$/i;

export async function readStdinIfPiped(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function readTextOrFile(arg: string | undefined): Promise<string> {
  if (!arg || arg === '-') return readStdinIfPiped();
  if (existsSync(arg)) return readFileSync(arg, 'utf8');
  if (!arg.includes('\n') && arg.length < 260 && LIKELY_FILE_PATH_RE.test(arg.trim())) {
    console.error(`${c.amber('Warning:')} "${arg}" looks like a file path that does not exist; treating it as literal text.`);
  }
  return arg;
}

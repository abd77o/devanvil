const CRON_MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

const MONTH_NAMES: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

const DOW_NAMES: Record<string, number> = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};

const DOW_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_LABELS = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function parseCronField(
  raw: string,
  min: number,
  max: number,
  names?: Record<string, number>,
  isDow = false,
): Set<number> {
  const result = new Set<number>();
  const replaceNames = (tok: string): string => {
    if (!names) return tok;
    return tok.replace(/[A-Za-z]{3}/g, (m) => {
      const up = m.toUpperCase();
      const val = Object.prototype.hasOwnProperty.call(names, up) ? names[up] : undefined;
      if (val === undefined) throw new Error(`Unknown cron token "${m}"`);
      return String(val);
    });
  };

  for (const part of raw.split(',')) {
    const cleaned = replaceNames(part.trim());
    if (!cleaned) throw new Error(`Empty segment in cron field "${raw}"`);

    const [rangePart, stepPart] = cleaned.split('/');
    const step = stepPart !== undefined ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step < 1) {
      throw new Error(`Invalid cron step "${stepPart}" in "${raw}"`);
    }

    let start = min;
    let end = max;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart!.includes('-')) {
      const [sStr, eStr] = rangePart!.split('-');
      start = Number(sStr);
      end = Number(eStr);
      if (isDow && end === 7) end = 7; // allow 5-7 etc., normalize 7 -> 0 below
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > (isDow ? 7 : max) || start > end) {
        throw new Error(`Invalid cron range "${rangePart}" (allowed ${min}-${max})`);
      }
    } else {
      start = Number(rangePart);
      if (isDow && start === 7) start = 0;
      if (!Number.isInteger(start) || start < min || start > max) {
        throw new Error(`Invalid cron value "${rangePart}" (allowed ${min}-${max})`);
      }
      end = stepPart !== undefined ? max : start;
    }

    for (let v = start; v <= end; v += step) {
      result.add(isDow && v === 7 ? 0 : v);
    }
  }

  if (result.size === 0) throw new Error(`Cron field "${raw}" matched no values`);
  return result;
}

export interface ParsedCron {
  expression: string;
  normalized: string;
  hasSeconds: boolean;
  seconds: Set<number>;
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domWildcard: boolean;
  dowWildcard: boolean;
}

export function parseCron(expression: string): ParsedCron {
  const trimmed = expression.trim();
  const lower = trimmed.toLowerCase();
  const expanded = Object.prototype.hasOwnProperty.call(CRON_MACROS, lower) ? CRON_MACROS[lower]! : trimmed;
  const fields = expanded.split(/\s+/);
  if (fields.length !== 5 && fields.length !== 6) {
    throw new Error(`Cron expression must have 5 fields (min hour dom month dow) or 6 fields (sec ...), got ${fields.length}`);
  }

  const hasSeconds = fields.length === 6;
  const [secF, minF, hourF, domF, monF, dowF] = hasSeconds
    ? (fields as [string, string, string, string, string, string])
    : (['0', ...fields] as [string, string, string, string, string, string]);

  return {
    expression: trimmed,
    normalized: expanded,
    hasSeconds,
    seconds: parseCronField(secF, 0, 59),
    minutes: parseCronField(minF, 0, 59),
    hours: parseCronField(hourF, 0, 23),
    daysOfMonth: parseCronField(domF, 1, 31),
    months: parseCronField(monF, 1, 12, MONTH_NAMES),
    daysOfWeek: parseCronField(dowF, 0, 6, DOW_NAMES, true),
    domWildcard: domF === '*',
    dowWildcard: dowF === '*',
  };
}

export function describeCron(expression: string): string {
  const parsed = parseCron(expression);
  const fields = parsed.normalized.split(/\s+/);
  const secF = parsed.hasSeconds ? fields[0]! : undefined;
  const [minF, hourF, domF, monF, dowF] = parsed.hasSeconds ? fields.slice(1) : fields;

  const parts: string[] = [];
  if (parsed.hasSeconds && secF !== undefined) {
    if (secF === '*' && minF === '*' && hourF === '*') {
      parts.push('Every second');
    } else if (secF.startsWith('*/') && minF === '*' && hourF === '*') {
      parts.push(`Every ${secF.slice(2)} seconds`);
    } else if (minF === '*' && hourF === '*') {
      parts.push(`At second ${secF} of every minute`);
    } else if (secF.startsWith('*/')) {
      parts.push(`Every ${secF.slice(2)} seconds at minute ${minF}, hour ${hourF} UTC`);
    } else if (/^\d+$/.test(secF) && /^\d+$/.test(minF!) && /^\d+$/.test(hourF!)) {
      parts.push(`At ${hourF!.padStart(2, '0')}:${minF!.padStart(2, '0')}:${secF.padStart(2, '0')} UTC`);
    } else if (minF!.startsWith('*/') && hourF === '*') {
      parts.push(`At second ${secF} past every ${minF!.slice(2)} minutes`);
    } else if (hourF!.startsWith('*/')) {
      parts.push(`At minute ${minF}, second ${secF} past every ${hourF!.slice(2)} hours`);
    } else if (hourF === '*') {
      parts.push(`At minute ${minF}, second ${secF} of every hour`);
    } else {
      parts.push(`At second ${secF}, minute ${minF} during hour(s) ${hourF} UTC`);
    }
  } else if (minF === '*' && hourF === '*') {
    parts.push('Every minute');
  } else if (minF!.startsWith('*/') && hourF === '*') {
    parts.push(`Every ${minF!.slice(2)} minutes`);
  } else if (hourF!.startsWith('*/')) {
    parts.push(`At minute ${minF} past every ${hourF!.slice(2)} hours`);
  } else if (hourF === '*') {
    parts.push(`At minute ${minF} of every hour`);
  } else if (/^\d+$/.test(minF!) && /^\d+$/.test(hourF!)) {
    parts.push(`At ${hourF!.padStart(2, '0')}:${minF!.padStart(2, '0')} UTC`);
  } else {
    parts.push(`At minute ${minF} during hour(s) ${hourF} UTC`);
  }

  if (domF !== '*') parts.push(`on day ${domF} of the month`);
  if (monF !== '*') {
    const months = Array.from(parsed.months)
      .sort((a, b) => a - b)
      .map((m) => MONTH_LABELS[m] ?? String(m));
    parts.push(`in ${months.join(', ')}`);
  }
  if (dowF !== '*') {
    const dows = Array.from(parsed.daysOfWeek)
      .sort((a, b) => a - b)
      .map((d) => DOW_LABELS[d] ?? String(d));
    parts.push(`on ${dows.join(', ')}`);
  }
  return parts.join(' ');
}

export interface CronScheduleResult {
  expression: string;
  description: string;
  nextRuns: string[];
}

function nextAllowed(sortedValues: number[], current: number): number | null {
  for (let i = 0; i < sortedValues.length; i++) {
    if (sortedValues[i]! >= current) return sortedValues[i]!;
  }
  return null;
}

export function getNextCronRuns(
  expression: string,
  count = 10,
  fromDate: Date = new Date(),
): CronScheduleResult {
  const parsed = parseCron(expression);
  const safeCount = Number.isFinite(count) ? Math.floor(count) : 10;
  const maxCount = Math.min(Math.max(safeCount, 1), 50);
  const runs: string[] = [];

  const sortedHours = Array.from(parsed.hours).sort((a, b) => a - b);
  const sortedMinutes = Array.from(parsed.minutes).sort((a, b) => a - b);
  const sortedSeconds = Array.from(parsed.seconds).sort((a, b) => a - b);

  // Work strictly in UTC to remain deterministic across server timezones
  const cursor = new Date(fromDate.getTime());
  cursor.setUTCMilliseconds(0);
  if (parsed.hasSeconds) {
    cursor.setUTCSeconds(cursor.getUTCSeconds() + 1);
  } else {
    cursor.setUTCSeconds(0);
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }

  const maxYear = cursor.getUTCFullYear() + 8;
  let guard = 0;

  while (runs.length < maxCount && cursor.getUTCFullYear() <= maxYear && guard < 100_000) {
    guard++;
    const month = cursor.getUTCMonth() + 1;
    if (!parsed.months.has(month)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const dom = cursor.getUTCDate();
    const dow = cursor.getUTCDay();
    const dayMatches =
      parsed.domWildcard && parsed.dowWildcard
        ? true
        : parsed.domWildcard
          ? parsed.daysOfWeek.has(dow)
          : parsed.dowWildcard
            ? parsed.daysOfMonth.has(dom)
            : parsed.daysOfMonth.has(dom) || parsed.daysOfWeek.has(dow);

    if (!dayMatches) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const hour = cursor.getUTCHours();
    const nextHr = nextAllowed(sortedHours, hour);
    if (nextHr === null) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (nextHr !== hour) {
      cursor.setUTCHours(nextHr, sortedMinutes[0] ?? 0, sortedSeconds[0] ?? 0, 0);
      continue;
    }

    const minute = cursor.getUTCMinutes();
    const nextMin = nextAllowed(sortedMinutes, minute);
    if (nextMin === null) {
      cursor.setUTCHours(hour + 1, 0, 0, 0);
      continue;
    }
    if (nextMin !== minute) {
      cursor.setUTCMinutes(nextMin, sortedSeconds[0] ?? 0, 0);
      continue;
    }

    const second = cursor.getUTCSeconds();
    const nextSec = nextAllowed(sortedSeconds, second);
    if (nextSec === null) {
      cursor.setUTCMinutes(minute + 1, 0, 0);
      continue;
    }
    if (nextSec !== second) {
      cursor.setUTCSeconds(nextSec, 0);
      continue;
    }

    runs.push(cursor.toISOString());
    if (parsed.hasSeconds) {
      cursor.setUTCSeconds(cursor.getUTCSeconds() + 1);
    } else {
      cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
    }
  }

  return {
    expression: parsed.expression,
    description: describeCron(parsed.expression),
    nextRuns: runs,
  };
}

export interface TimestampInfo {
  isoUtc: string;
  rfc2822: string;
  unixSeconds: number;
  unixMillis: number;
  unixNanos: string;
  relative: string;
  dayOfYear: number;
  isoWeek: number;
  detectedFormat: string;
}

function getIsoWeek(date: Date): number {
  const tmp = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function formatRelative(targetMs: number, nowMs: number): string {
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 5) return 'just now';
  const suffix = diffSec >= 0 ? 'from now' : 'ago';
  if (abs < 60) return `${abs}s ${suffix}`;
  if (abs < 3600) return `${Math.round(abs / 60)}m ${suffix}`;
  if (abs < 86400) return `${Math.round(abs / 3600)}h ${suffix}`;
  if (abs < 86400 * 30) return `${Math.round(abs / 86400)}d ${suffix}`;
  if (abs < 86400 * 365) return `${Math.round(abs / (86400 * 30))}mo ${suffix}`;
  return `${(abs / (86400 * 365.25)).toFixed(1)}y ${suffix}`;
}

export function parseTimestamp(input: string, nowMs = Date.now()): TimestampInfo {
  const raw = input.trim();
  let date: Date;
  let detectedFormat = 'ISO-8601 / Date String';

  if (!raw || raw.toLowerCase() === 'now') {
    date = new Date(nowMs);
    detectedFormat = 'Current Time';
  } else if (/^-?\d+$/.test(raw)) {
    const absDigits = raw.replace('-', '').length;
    if (absDigits >= 17) {
      // nanoseconds
      const ms = Number(BigInt(raw) / 1_000_000n);
      date = new Date(ms);
      detectedFormat = 'Unix Nanoseconds';
    } else if (absDigits >= 14) {
      // microseconds
      const ms = Number(BigInt(raw) / 1_000n);
      date = new Date(ms);
      detectedFormat = 'Unix Microseconds';
    } else if (absDigits >= 12) {
      date = new Date(Number(raw));
      detectedFormat = 'Unix Milliseconds';
    } else {
      date = new Date(Number(raw) * 1000);
      detectedFormat = 'Unix Seconds';
    }
  } else {
    date = new Date(raw);
  }

  if (Number.isNaN(date.getTime())) {
    throw new Error(`Unable to parse timestamp: "${input}"`);
  }

  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - startOfYear) / 86_400_000);
  const unixMillis = date.getTime();

  return {
    isoUtc: date.toISOString(),
    rfc2822: date.toUTCString(),
    unixSeconds: Math.floor(unixMillis / 1000),
    unixMillis,
    unixNanos: (BigInt(unixMillis) * 1_000_000n).toString(),
    relative: formatRelative(unixMillis, nowMs),
    dayOfYear,
    isoWeek: getIsoWeek(date),
    detectedFormat,
  };
}

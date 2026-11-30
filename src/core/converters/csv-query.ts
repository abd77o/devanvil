import { isProtoKey, sanitizeDataObject } from '../security.js';

export function parseCsv(input: string, delimiter = ','): Record<string, unknown>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const text = input.replace(/\r\n/g, '\n');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  if (rows.length < 2) return [];

  const headers = rows[0]!.map((h) => h.trim());
  const records: Record<string, unknown>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const currentRow = rows[r]!;
    const obj: Record<string, unknown> = Object.create(null);
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c] || `col_${c}`;
      if (isProtoKey(header)) continue;
      const rawVal = currentRow[c] ?? '';
      if (rawVal === 'true') obj[header] = true;
      else if (rawVal === 'false') obj[header] = false;
      else if (rawVal !== '' && /^[+-]?\d+(\.\d+)?$/.test(rawVal)) obj[header] = Number(rawVal);
      else obj[header] = rawVal;
    }
    records.push(sanitizeDataObject(obj));
  }
  return records;
}

export function stringifyCsv(value: unknown, delimiter = ','): string {
  const rows = Array.isArray(value) ? value : [value];
  if (rows.length === 0) return '';
  const objects: Record<string, unknown>[] = rows.map((r) =>
    r && typeof r === 'object' && !Array.isArray(r) ? (r as Record<string, unknown>) : { value: r },
  );
  const headerSet = new Set<string>();
  for (const obj of objects) {
    for (const k of Object.keys(obj)) headerSet.add(k);
  }
  const headers = Array.from(headerSet);
  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (str.includes(delimiter) || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escapeCell).join(delimiter)];
  for (const obj of objects) {
    lines.push(headers.map((h) => escapeCell(obj[h])).join(delimiter));
  }
  return lines.join('\n');
}

export function parseQueryString(input: string): Record<string, unknown> {
  const cleaned = input.trim().replace(/^[?#]/, '');
  const params = new URLSearchParams(cleaned);
  const out: Record<string, unknown> = Object.create(null);
  for (const [k, v] of params.entries()) {
    if (isProtoKey(k)) continue;
    if (k in out) {
      const existing = out[k];
      out[k] = Array.isArray(existing) ? [...existing, v] : [existing, v];
    } else {
      out[k] = v;
    }
  }
  return sanitizeDataObject(out);
}

export function stringifyQueryString(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Query string serialization requires a flat JSON object');
  }
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(v)) {
      for (const item of v) params.append(k, String(item ?? ''));
    } else if (v !== undefined && v !== null) {
      params.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
  }
  return params.toString();
}

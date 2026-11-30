import { convertData, formatSql, queryJsonPath } from './converters.js';
import { hashText } from './crypto.js';
import { decodeText, encodeText } from './encoding.js';
import { decodeJwt } from './jwt.js';
import { testRegex } from './regex.js';
import { scanSecrets } from './secrets.js';
import { safeJsonParse } from './security.js';

export type PipelineOpId =
  | 'trim'
  | 'uppercase'
  | 'lowercase'
  | 'reverse'
  | 'sort_lines'
  | 'unique_lines'
  | 'base64_encode'
  | 'base64_decode'
  | 'base64url_encode'
  | 'base64url_decode'
  | 'url_encode'
  | 'url_decode'
  | 'hex_encode'
  | 'hex_decode'
  | 'html_encode'
  | 'html_decode'
  | 'gzip_base64'
  | 'gunzip_base64'
  | 'json_pretty'
  | 'json_minify'
  | 'json_sort'
  | 'json_to_yaml'
  | 'yaml_to_json'
  | 'json_to_ts'
  | 'jsonpath'
  | 'sql_format'
  | 'jwt_decode'
  | 'redact_secrets'
  | 'sha256'
  | 'sha512'
  | 'regex_replace';

export interface PipelineStep {
  op: PipelineOpId;
  arg1?: string;
  arg2?: string;
  enabled?: boolean;
}

export interface PipelineTraceStep {
  index: number;
  op: PipelineOpId;
  enabled: boolean;
  output: string;
  truncated?: boolean;
  durationMs: number;
  error?: string;
}

export interface PipelineResult {
  output: string;
  steps: PipelineTraceStep[];
  succeeded: boolean;
}

export const MAX_PIPELINE_STEP_BYTES = 4 * 1024 * 1024; // 4 MB cap prevents exponential expansion (e.g. repeated hex/html encode)
const MAX_TRACE_PREVIEW_CHARS = 16_384;

function toTracePreview(text: string): { output: string; truncated?: boolean } {
  if (text.length <= MAX_TRACE_PREVIEW_CHARS) {
    return { output: text };
  }
  return {
    output: `${text.slice(0, MAX_TRACE_PREVIEW_CHARS)}… [truncated ${text.length - MAX_TRACE_PREVIEW_CHARS} chars in trace preview]`,
    truncated: true,
  };
}

export const PIPELINE_OPERATIONS: Array<{
  id: PipelineOpId;
  label: string;
  category: string;
  arg1Label?: string;
  arg2Label?: string;
}> = [
  { id: 'trim', label: 'Trim Whitespace', category: 'Text' },
  { id: 'uppercase', label: 'UPPERCASE', category: 'Text' },
  { id: 'lowercase', label: 'lowercase', category: 'Text' },
  { id: 'reverse', label: 'Reverse String', category: 'Text' },
  { id: 'sort_lines', label: 'Sort Lines A-Z', category: 'Text' },
  { id: 'unique_lines', label: 'Deduplicate Lines', category: 'Text' },
  { id: 'regex_replace', label: 'Regex Replace', category: 'Text', arg1Label: 'Pattern', arg2Label: 'Replacement' },
  { id: 'base64_encode', label: 'Base64 Encode', category: 'Encode' },
  { id: 'base64_decode', label: 'Base64 Decode', category: 'Encode' },
  { id: 'base64url_encode', label: 'Base64URL Encode', category: 'Encode' },
  { id: 'base64url_decode', label: 'Base64URL Decode', category: 'Encode' },
  { id: 'url_encode', label: 'URL Encode', category: 'Encode' },
  { id: 'url_decode', label: 'URL Decode', category: 'Encode' },
  { id: 'hex_encode', label: 'Hex Encode', category: 'Encode' },
  { id: 'hex_decode', label: 'Hex Decode', category: 'Encode' },
  { id: 'html_encode', label: 'HTML Escape', category: 'Encode' },
  { id: 'html_decode', label: 'HTML Unescape', category: 'Encode' },
  { id: 'gzip_base64', label: 'Gzip -> Base64', category: 'Compress' },
  { id: 'gunzip_base64', label: 'Base64 -> Gunzip', category: 'Compress' },
  { id: 'json_pretty', label: 'JSON Prettify', category: 'Data' },
  { id: 'json_minify', label: 'JSON Minify', category: 'Data' },
  { id: 'json_sort', label: 'JSON Sort Keys', category: 'Data' },
  { id: 'json_to_yaml', label: 'JSON -> YAML', category: 'Data' },
  { id: 'yaml_to_json', label: 'YAML -> JSON', category: 'Data' },
  { id: 'json_to_ts', label: 'JSON -> TypeScript', category: 'Data' },
  { id: 'jsonpath', label: 'JSONPath Extract', category: 'Data', arg1Label: 'Path (e.g. $.items[*].name)' },
  { id: 'sql_format', label: 'SQL Format', category: 'Data' },
  { id: 'jwt_decode', label: 'JWT Decode -> JSON', category: 'Security' },
  { id: 'redact_secrets', label: 'Redact Secrets & API Keys', category: 'Security' },
  { id: 'sha256', label: 'SHA-256 Digest', category: 'Crypto' },
  { id: 'sha512', label: 'SHA-512 Digest', category: 'Crypto' },
];

function runSingleStep(current: string, step: PipelineStep): string {
  switch (step.op) {
    case 'trim':
      return current.trim();
    case 'uppercase':
      return current.toUpperCase();
    case 'lowercase':
      return current.toLowerCase();
    case 'reverse':
      return Array.from(current).reverse().join('');
    case 'sort_lines':
      return current.replace(/\r\n/g, '\n').split('\n').sort().join('\n');
    case 'unique_lines':
      return Array.from(new Set(current.replace(/\r\n/g, '\n').split('\n'))).join('\n');
    case 'regex_replace': {
      const pattern = step.arg1 ?? '';
      if (!pattern) return current;
      const res = testRegex(pattern, 'g', current, { replacement: step.arg2 ?? '' });
      return res.replaced ?? current;
    }
    case 'base64_encode':
      return encodeText(current, 'base64');
    case 'base64_decode':
      return decodeText(current, 'base64');
    case 'base64url_encode':
      return encodeText(current, 'base64url');
    case 'base64url_decode':
      return decodeText(current, 'base64url');
    case 'url_encode':
      return encodeText(current, 'url');
    case 'url_decode':
      return decodeText(current, 'url');
    case 'hex_encode':
      return encodeText(current, 'hex');
    case 'hex_decode':
      return decodeText(current, 'hex');
    case 'html_encode':
      return encodeText(current, 'html');
    case 'html_decode':
      return decodeText(current, 'html');
    case 'gzip_base64':
      return encodeText(current, 'gzip-base64');
    case 'gunzip_base64':
      return decodeText(current, 'gzip-base64');
    case 'json_pretty':
      return convertData(current, 'json', 'json', { indent: 2 });
    case 'json_minify':
      return convertData(current, 'json', 'json', { minify: true });
    case 'json_sort':
      return convertData(current, 'json', 'json', { indent: 2, sortKeys: true });
    case 'json_to_yaml':
      return convertData(current, 'json', 'yaml');
    case 'yaml_to_json':
      return convertData(current, 'yaml', 'json', { indent: 2 });
    case 'json_to_ts':
      return convertData(current, 'json', 'typescript');
    case 'jsonpath': {
      const data = safeJsonParse(current);
      const matches = queryJsonPath(data, step.arg1 || '$');
      return JSON.stringify(matches.length === 1 ? matches[0] : matches, null, 2);
    }
    case 'sql_format':
      return formatSql(current);
    case 'jwt_decode':
      return JSON.stringify(decodeJwt(current), null, 2);
    case 'redact_secrets':
      return scanSecrets(current).redactedText;
    case 'sha256':
      return hashText(current, 'sha256').hex;
    case 'sha512':
      return hashText(current, 'sha512').hex;
    default:
      throw new Error(`Unknown pipeline operation: ${String(step.op)}`);
  }
}

export function runPipeline(input: string, steps: PipelineStep[]): PipelineResult {
  if (steps.length > 25) {
    throw new Error('Pipeline step limit exceeded (max 25 steps)');
  }
  if (Buffer.byteLength(input, 'utf8') > MAX_PIPELINE_STEP_BYTES) {
    throw new Error(`Pipeline input exceeds ${MAX_PIPELINE_STEP_BYTES} byte safety limit`);
  }
  let current = input;
  const trace: PipelineTraceStep[] = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    const enabled = step.enabled !== false;
    if (!enabled) {
      trace.push({ index: i, op: step.op, enabled: false, ...toTracePreview(current), durationMs: 0 });
      continue;
    }
    const start = performance.now();
    try {
      // Pre-check worst-case expansion for multiplicative encoders before allocating huge strings
      const curBytes = Buffer.byteLength(current, 'utf8');
      if (step.op === 'hex_encode' && curBytes * 2 > MAX_PIPELINE_STEP_BYTES) {
        throw new Error(`Pipeline step #${i + 1} (${step.op}) would exceed ${MAX_PIPELINE_STEP_BYTES} byte safety limit`);
      }
      if ((step.op === 'base64_encode' || step.op === 'base64url_encode') && Math.ceil(curBytes / 3) * 4 > MAX_PIPELINE_STEP_BYTES) {
        throw new Error(`Pipeline step #${i + 1} (${step.op}) would exceed ${MAX_PIPELINE_STEP_BYTES} byte safety limit`);
      }

      const nextOutput = runSingleStep(current, step);
      if (Buffer.byteLength(nextOutput, 'utf8') > MAX_PIPELINE_STEP_BYTES) {
        throw new Error(`Pipeline step #${i + 1} (${step.op}) output exceeded ${MAX_PIPELINE_STEP_BYTES} byte safety limit`);
      }
      current = nextOutput;
      trace.push({
        index: i,
        op: step.op,
        enabled: true,
        ...toTracePreview(current),
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      });
    } catch (err) {
      trace.push({
        index: i,
        op: step.op,
        enabled: true,
        ...toTracePreview(current),
        durationMs: Math.round((performance.now() - start) * 100) / 100,
        error: (err as Error).message,
      });
      return { output: current, steps: trace, succeeded: false };
    }
  }

  return { output: current, steps: trace, succeeded: true };
}

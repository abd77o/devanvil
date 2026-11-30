import { parseCsv, parseQueryString, stringifyCsv, stringifyQueryString } from './converters/csv-query.js';
import { formatSql, queryJsonPath } from './converters/jsonpath-sql.js';
import { generateJsonSchema, generateTypeScriptInterfaces } from './converters/schema.js';
import { parseToml, stringifyToml } from './converters/toml.js';
import { parseXml, stringifyXml } from './converters/xml.js';
import { parseYaml, stringifyYaml } from './converters/yaml.js';
import { isProtoKey, safeDataJsonParse } from './security.js';

export {
  formatSql,
  generateJsonSchema,
  generateTypeScriptInterfaces,
  parseCsv,
  parseQueryString,
  parseToml,
  parseXml,
  parseYaml,
  queryJsonPath,
  stringifyCsv,
  stringifyQueryString,
  stringifyToml,
  stringifyXml,
  stringifyYaml,
};

export type DataFormat = 'json' | 'yaml' | 'toml' | 'csv' | 'xml' | 'query' | 'typescript' | 'jsonschema';

function sortKeysDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortKeysDeep);
  if (val && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      if (isProtoKey(k)) continue;
      Object.defineProperty(sorted, k, {
        value: sortKeysDeep((val as Record<string, unknown>)[k]),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return sorted;
  }
  return val;
}

export function convertData(
  input: string,
  from: Exclude<DataFormat, 'typescript' | 'jsonschema'>,
  to: DataFormat,
  options: { indent?: number; sortKeys?: boolean; minify?: boolean } = {},
): string {
  let data: unknown;
  switch (from) {
    case 'json':
      data = safeDataJsonParse(input);
      break;
    case 'yaml':
      data = parseYaml(input);
      break;
    case 'toml':
      data = parseToml(input);
      break;
    case 'csv':
      data = parseCsv(input);
      break;
    case 'xml':
      data = parseXml(input);
      break;
    case 'query':
      data = parseQueryString(input);
      break;
    default:
      throw new Error(`Unsupported source format: ${String(from)}`);
  }

  if (options.sortKeys) {
    data = sortKeysDeep(data);
  }

  const indent = options.minify ? 0 : (options.indent ?? 2);
  switch (to) {
    case 'json':
      return JSON.stringify(data, null, indent);
    case 'yaml':
      return stringifyYaml(data);
    case 'toml':
      return stringifyToml(data);
    case 'csv':
      return stringifyCsv(data);
    case 'xml':
      return stringifyXml(data, 'root', indent);
    case 'query':
      return stringifyQueryString(data);
    case 'typescript':
      return generateTypeScriptInterfaces(data);
    case 'jsonschema':
      return JSON.stringify(generateJsonSchema(data), null, 2);
    default:
      throw new Error(`Unsupported target format: ${String(to)}`);
  }
}

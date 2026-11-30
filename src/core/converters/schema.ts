function toPascalCase(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ''))
    .join('');
  return cleaned || 'RootObject';
}

export function generateTypeScriptInterfaces(value: unknown, rootName = 'Root'): string {
  const definitions = new Map<string, string>();

  function inferType(val: unknown, nameHint: string): string {
    if (val === null) return 'null';
    if (typeof val === 'string') return 'string';
    if (typeof val === 'number') return 'number';
    if (typeof val === 'boolean') return 'boolean';
    if (Array.isArray(val)) {
      if (val.length === 0) return 'unknown[]';
      const itemTypes = Array.from(new Set(val.map((item) => inferType(item, `${nameHint}Item`))));
      return itemTypes.length === 1 ? `${itemTypes[0]}[]` : `(${itemTypes.join(' | ')})[]`;
    }
    if (typeof val === 'object') {
      const ifaceName = toPascalCase(nameHint);
      const entries = Object.entries(val as Record<string, unknown>);
      const lines = entries.map(([k, v]) => {
        const propName = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
        return `  ${propName}: ${inferType(v, k)};`;
      });
      definitions.set(ifaceName, `export interface ${ifaceName} {\n${lines.join('\n')}\n}`);
      return ifaceName;
    }
    return 'unknown';
  }

  const rootType = inferType(value, rootName);
  if (definitions.size === 0) {
    return `export type ${toPascalCase(rootName)} = ${rootType};`;
  }
  return Array.from(definitions.values()).reverse().join('\n\n');
}

export function generateJsonSchema(value: unknown, title = 'GeneratedSchema'): Record<string, unknown> {
  function inferSchema(val: unknown): Record<string, unknown> {
    if (val === null) return { type: 'null' };
    if (typeof val === 'boolean') return { type: 'boolean' };
    if (typeof val === 'number') return { type: Number.isInteger(val) ? 'integer' : 'number' };
    if (typeof val === 'string') {
      const schema: Record<string, unknown> = { type: 'string' };
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) schema.format = 'email';
      else if (/^https?:\/\/\S+$/.test(val)) schema.format = 'uri';
      else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val)) schema.format = 'uuid';
      else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) schema.format = 'date-time';
      return schema;
    }
    if (Array.isArray(val)) {
      return {
        type: 'array',
        items: val.length > 0 ? inferSchema(val[0]) : {},
      };
    }
    if (typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [k, v] of entries) {
        properties[k] = inferSchema(v);
        if (v !== null && v !== undefined) required.push(k);
      }
      return {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
      };
    }
    return {};
  }

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title,
    ...inferSchema(value),
  };
}

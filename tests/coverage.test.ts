import * as assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parseArgs, parseHeaderFlags, readTextOrFile } from '../src/cli/args.js';
import {
  convertData,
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
} from '../src/core/converters.js';
import { describeCron, getNextCronRuns, parseTimestamp } from '../src/core/cron.js';
import { deriveKey, hashText, hmacText } from '../src/core/crypto.js';
import { generateCodeSnippets, parseCurlCommand } from '../src/core/curl.js';
import { diffJsonSemantic, diffText } from '../src/core/diff.js';
import { decodeText, encodeText, type EncodingCodec } from '../src/core/encoding.js';
import { importHttpFile, importPostmanCollection, interpolateEnvString } from '../src/core/importers.js';
import { calculateCidr, checkColorContrast, parseChmod } from '../src/core/network.js';
import { testRegex } from '../src/core/regex.js';
import { createDevAnvilServer } from '../src/server/app.js';

describe('Deep Core, CLI Args & Studio Routes Coverage Suite', () => {
  it('covers CLI argument parsing, repeatable --header flags, and readTextOrFile', async () => {
    const parsed = parseArgs([
      'load',
      'https://api.example.com',
      '-n',
      '10',
      '--method=POST',
      '--header',
      'X-One: 1',
      '--header=X-Two: 2',
      '--allow-private',
      '--',
      '--literal-arg',
    ]);
    assert.deepEqual(parsed.positionals, ['load', 'https://api.example.com', '--literal-arg']);
    assert.equal(parsed.flags.n, '10');
    assert.equal(parsed.flags.method, 'POST');
    assert.equal(parsed.flags['allow-private'], true);
    assert.deepEqual(parsed.multiFlags.header, ['X-One: 1', 'X-Two: 2']);

    assert.deepEqual(parseHeaderFlags(['Authorization: Bearer abc', 'Accept: application/json']), {
      Authorization: 'Bearer abc',
      Accept: 'application/json',
    });
    assert.throws(() => parseHeaderFlags(['MalformedHeaderNoColon']), /Invalid --header/);
    assert.throws(() => parseHeaderFlags([': empty-name']), /Invalid --header/);

    const dir = mkdtempSync(join(tmpdir(), 'devanvil-cli-args-'));
    try {
      const f = join(dir, 'sample.txt');
      writeFileSync(f, 'from-file-content', 'utf8');
      assert.equal(await readTextOrFile(f), 'from-file-content');
      assert.equal(await readTextOrFile('plain literal'), 'plain literal');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('covers YAML, TOML, CSV, QueryString, XML, Schema, JSONPath & SQL converter edge branches', () => {
    const yamlSrc = [
      '---',
      '# top comment',
      'title: "Hello: World" # trailing comment',
      "single: 'it''s ok'",
      'hexNum: 0x2a',
      'nilVal: ~',
      'inlineArr: [1, true, "three"]',
      'inlineObj: { a: 1, b: two }',
      'literal: |',
      '  line one',
      '  line two',
      'folded: >',
      '  part one',
      '  part two',
      'items:',
      '  - name: alpha',
      '    tags: [x, y]',
      '  - name: beta',
      'emptyArr: []',
      'emptyObj: {}',
    ].join('\n');
    const y = parseYaml(yamlSrc) as Record<string, unknown>;
    assert.equal(y.title, 'Hello: World');
    assert.equal(y.single, "it's ok");
    assert.equal(y.hexNum, 42);
    assert.equal(y.nilVal, null);
    assert.equal(y.literal, 'line one\nline two');
    assert.equal(y.folded, 'part one part two');
    assert.match(stringifyYaml(y), /literal: \|/);
    assert.equal(stringifyYaml(null), 'null');
    assert.equal(stringifyYaml([]), '[]');
    assert.equal(stringifyYaml({}), '{}');

    const tomlSrc = [
      'name = "devanvil"',
      'ports = [80, 443]',
      'meta.owner = "team"',
      'inline = { enabled = true, retries = 3 }',
      '[[servers]]',
      'host = "a.local"',
      '[[servers]]',
      'host = "b.local"',
    ].join('\n');
    const t = parseToml(tomlSrc);
    assert.equal(t.name, 'devanvil');
    assert.equal((t.meta as Record<string, unknown>).owner, 'team');
    assert.equal((t.servers as unknown[]).length, 2);
    assert.match(stringifyToml(t), /\[\[servers\]\]/);
    assert.throws(() => stringifyToml([1, 2, 3]), /TOML root must be an object/);
    assert.throws(() => parseToml('broken_line_without_equals'), /Invalid TOML line/);

    const csvRows = parseCsv('name,note,active,score\n"Alice, A","Says ""Hi""",true,9.5\nBob,Simple,false,10');
    assert.equal(csvRows.length, 2);
    assert.equal(csvRows[0]?.name, 'Alice, A');
    assert.equal(csvRows[0]?.note, 'Says "Hi"');
    assert.equal(csvRows[0]?.active, true);
    assert.equal(csvRows[0]?.score, 9.5);
    assert.match(stringifyCsv(csvRows), /"Alice, A"/);
    assert.equal(stringifyCsv([]), '');

    const qs = parseQueryString('?tag=a&tag=b&page=2');
    assert.deepEqual(qs.tag, ['a', 'b']);
    assert.equal(stringifyQueryString({ tag: ['a', 'b'], meta: { k: 1 } }), 'tag=a&tag=b&meta=%7B%22k%22%3A1%7D');
    assert.throws(() => stringifyQueryString(['not', 'obj']), /flat JSON object/);

    const xmlParsed = parseXml(
      '<?xml version="1.0"?><!-- comment --><doc id="1" empty=""><raw><![CDATA[<a>&b]]></raw><ent>&#65;&#x42;&amp;</ent><item>1</item><item>2</item><self /></doc>',
    );
    const doc = xmlParsed.doc as Record<string, unknown>;
    assert.equal(doc['@id'], '1');
    assert.equal(doc.raw, '<a>&b');
    assert.equal(doc.ent, 'AB&');
    assert.deepEqual(doc.item, [1, 2]);
    assert.match(stringifyXml(xmlParsed), /<doc id="1"/);
    assert.throws(() => parseXml('<a></b>'), /Mismatched XML closing tag/);
    assert.throws(() => parseXml(''), /XML input is empty/);

    const sample = {
      email: 'dev@example.com',
      site: 'https://example.com',
      id: '550e8400-e29b-41d4-a716-446655440000',
      createdAt: '2026-11-30T12:00:00Z',
      mixed: [1, 'two'],
      empty: [],
      'kebab-key': null,
    };
    const tsOut = generateTypeScriptInterfaces(sample, 'UserRecord');
    assert.match(tsOut, /"kebab-key": null/);
    assert.match(tsOut, /\(number \| string\)\[\]/);
    assert.equal(generateTypeScriptInterfaces(42, 'Age'), 'export type Age = number;');
    const schema = generateJsonSchema(sample);
    const props = schema.properties as Record<string, Record<string, unknown>>;
    assert.equal(props.email?.format, 'email');
    assert.equal(props.site?.format, 'uri');
    assert.equal(props.id?.format, 'uuid');
    assert.equal(props.createdAt?.format, 'date-time');

    const sortedMin = convertData('{"b":1,"a":{"d":2,"c":3}}', 'json', 'json', { sortKeys: true, minify: true });
    assert.equal(sortedMin, '{"a":{"c":3,"d":2},"b":1}');
    assert.deepEqual(queryJsonPath({ a: [{ x: 1 }, { x: 2 }] }, '$.a[-1].x'), [2]);
    assert.deepEqual(queryJsonPath({ a: { b: { k: 9 } }, k: 1 }, '$..k'), [1, 9]);
    assert.throws(() => queryJsonPath({}, '$.a[0'), /Unclosed "\["/);
    const sqlOut = formatSql(
      "select id, 'from where' from users left outer join orders on users.id = orders.uid where active = true and id > 5",
    );
    assert.match(sqlOut, /LEFT OUTER JOIN/);
    assert.match(sqlOut, /'from where'/);
  });

  it('covers Cron macros/ranges, Timestamp parsing, Diff, Encoding codecs, Crypto, CIDR/Chmod/Color & cURL', () => {
    for (const macro of ['@yearly', '@monthly', '@weekly', '@daily', '@hourly']) {
      const desc = describeCron(macro);
      assert.ok(desc.length > 0);
      assert.equal(getNextCronRuns(macro, 2).nextRuns.length, 2);
    }
    assert.equal(getNextCronRuns('*/15 9-17 * * 1-5', 3).nextRuns.length, 3);
    assert.throws(() => describeCron('* * *'), /Cron expression must have 5 fields/);

    const tsEpochSec = parseTimestamp('1700000000');
    assert.equal(tsEpochSec.unixSeconds, 1700000000);
    const tsIso = parseTimestamp('2026-11-30T10:00:00.000Z');
    assert.match(tsIso.isoUtc, /^2026-11-30T10:00:00/);
    assert.throws(() => parseTimestamp('not-a-real-timestamp-xyz'), /Unable to parse timestamp/);

    const lineDiff = diffText('a\nb\nc', 'a\nx\nc\nd');
    assert.ok(lineDiff.stats.added >= 1 && lineDiff.stats.removed >= 1);
    const sem = diffJsonSemantic(
      JSON.stringify({ a: 1, b: [1, 2], c: { nested: true }, removed: 'x' }),
      JSON.stringify({ a: '1', b: [1, 3, 4], c: { nested: false }, added: 'y' }),
    );
    assert.ok(sem.changes.length >= 4);

    const codecs: EncodingCodec[] = [
      'base64',
      'base64url',
      'hex',
      'url',
      'html',
      'unicode',
      'binary',
      'rot13',
      'gzip-base64',
      'deflate-base64',
    ];
    for (const codec of codecs) {
      const enc = encodeText('Hello <DevAnvil> & 123!', codec);
      const dec = decodeText(enc, codec);
      assert.equal(dec, 'Hello <DevAnvil> & 123!', `Codec ${codec} failed round-trip`);
    }

    for (const alg of ['md5', 'sha1', 'sha256', 'sha384', 'sha512'] as const) {
      assert.ok(hashText('abc', alg).hex.length >= 32);
      assert.ok(hmacText('abc', 'key', alg).hex.length >= 32);
    }
    const derived = deriveKey('secret-pass', { saltHex: '00112233445566778899aabbccddeeff', keyLength: 32 });
    assert.equal(derived.derivedHex.length, 64);

    const cidr32 = calculateCidr('10.0.0.5/32');
    assert.equal(cidr32.usableHosts, 1);
    const cidr31 = calculateCidr('10.0.0.4/31');
    assert.equal(cidr31.usableHosts, 2);
    assert.throws(() => calculateCidr('999.0.0.1/24'), /Invalid/i);
    assert.equal(parseChmod('rwxr-xr-x').octal, '755');
    assert.equal(parseChmod('640').symbolic, 'rw-r-----');
    assert.equal(checkColorContrast('#000', '#fff').aaaNormal, true);

    const parsedCurl = parseCurlCommand(
      `curl -X POST 'https://api.example.com/v1/items?a=1' -H 'Accept: application/json' --data-raw '{"x":1}' -u alice:pw --compressed`,
    );
    assert.equal(parsedCurl.method, 'POST');
    assert.ok(parsedCurl.headers.Authorization?.startsWith('Basic '));
    const snippets = generateCodeSnippets(parsedCurl);
    assert.ok(snippets.fetch.includes('fetch(') && snippets.python.includes('requests') && snippets.go.includes('http.NewRequest'));

    const rx = testRegex('(?<word>\\w+)', 'g', 'one two', { replacement: '[$<word>]' });
    assert.equal(rx.matches.length, 2);
    assert.equal(rx.replaced, '[one] [two]');
    assert.equal(
      interpolateEnvString('https://{{HOST}}/{{env.APP_ENV}}', { HOST: 'api.test' }, { processEnv: { APP_ENV: 'prod' } }),
      'https://api.test/prod',
    );

    const httpImport = importHttpFile(
      '### Get Users\nGET https://api.example.com/users\nAccept: application/json\n\n### Create\nPOST https://api.example.com/users\nContent-Type: application/json\n\n{"name":"Ada"}',
    );
    assert.equal(httpImport.requests.length, 2);
    const pmImport = importPostmanCollection(
      JSON.stringify({
        info: { name: 'PM', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
        item: [{ name: 'Folder', item: [{ name: 'Ping', request: { method: 'GET', url: 'https://api.example.com/ping' } }] }],
      }),
    );
    assert.equal(pmImport.requests.length, 1);
  });

  it('exercises offline Studio HTTP routes under tools-routes.ts end-to-end', async () => {
    const app = createDevAnvilServer({ host: '127.0.0.1', port: 0 });
    const info = await app.start();
    const post = async (path: string, body: Record<string, unknown>) => {
      const res = await fetch(`${info.url}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: (await res.json()) as Record<string, unknown> };
    };
    const get = async (path: string) => {
      const res = await fetch(`${info.url}${path}`);
      return { status: res.status, data: (await res.json()) as Record<string, unknown> };
    };

    try {
      assert.equal((await post('/api/encode', { mode: 'encode', codec: 'base64', input: 'hi' })).status, 200);
      assert.equal((await post('/api/crypto/hash', { algorithm: 'sha256', input: 'hi' })).status, 200);
      const enc = await post('/api/crypto/aes', { mode: 'encrypt', input: 'secret', passphrase: 'pass' });
      assert.equal(enc.status, 200);
      assert.equal((await post('/api/crypto/aes', { mode: 'decrypt', input: enc.data.output, passphrase: 'pass' })).data.output, 'secret');
      assert.equal((await post('/api/crypto/kdf', { password: 'pass', kdf: 'scrypt' })).status, 200);
      assert.equal((await post('/api/crypto/ids', { type: 'uuidv7', count: 2 })).status, 200);
      assert.equal((await post('/api/crypto/password', { length: 20, count: 1 })).status, 200);
      assert.equal((await post('/api/convert', { input: '{"a":1}', from: 'json', to: 'yaml' })).status, 200);
      assert.equal((await post('/api/jsonpath', { input: '{"a":[10,20]}', expression: '$.a[1]' })).status, 200);
      assert.equal((await post('/api/sql/format', { input: 'select * from t where a=1' })).status, 200);
      assert.equal((await post('/api/diff', { left: 'a\nb', right: 'a\nc', mode: 'line' })).status, 200);
      assert.equal((await get('/api/regex/presets')).status, 200);
      assert.equal((await post('/api/regex/test', { pattern: '\\d+', flags: 'g', input: 'a1b22' })).status, 200);
      assert.equal((await post('/api/cron', { expression: '*/5 * * * *', count: 3 })).status, 200);
      assert.equal((await post('/api/timestamp', { input: '1700000000' })).status, 200);
      assert.equal((await post('/api/utils/cidr', { input: '192.168.1.0/24' })).status, 200);
      assert.equal((await post('/api/utils/chmod', { input: '755' })).status, 200);
      assert.equal((await post('/api/utils/color', { foreground: '#111111', background: '#ffffff' })).status, 200);
      assert.equal((await get('/api/utils/http-statuses')).status, 200);
      assert.equal((await post('/api/curl/parse', { command: 'curl https://example.com' })).status, 200);
      assert.equal((await get('/api/pipeline/ops')).status, 200);
      assert.equal((await post('/api/pipeline/run', { input: 'hello', steps: [{ op: 'uppercase' }] })).status, 200);
      assert.equal((await post('/api/secrets/scan', { input: 'clean text' })).status, 200);
      assert.equal((await post('/api/secrets/env', { env: 'PORT=4321', example: 'PORT=4321\nAPI_KEY=' })).status, 200);
      assert.equal((await post('/api/llm/analyze', { input: 'Hello world from DevAnvil' })).status, 200);
      assert.equal((await post('/api/llm/compact', { input: 'Hello    world\n\n\nDevAnvil' })).status, 200);
    } finally {
      await app.stop();
    }
  });
});

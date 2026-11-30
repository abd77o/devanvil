import type { IncomingMessage, ServerResponse } from 'node:http';
import { convertData, formatSql, queryJsonPath, type DataFormat } from '../../core/converters.js';
import { describeCron, getNextCronRuns, parseTimestamp } from '../../core/cron.js';
import {
  decryptAesGcm,
  deriveKey,
  encryptAesGcm,
  generateApiKey,
  generateAsymmetricKeyPair,
  generateNanoId,
  generatePassword,
  generateUlid,
  generateUuidV4,
  generateUuidV7,
  hashText,
  hmacText,
  type HashAlgorithm,
} from '../../core/crypto.js';
import { diffJsonSemantic, diffText } from '../../core/diff.js';
import { decodeText, encodeText, type EncodingCodec } from '../../core/encoding.js';
import { decodeJwt, signJwt, verifyJwt, type JwtAlgorithm } from '../../core/jwt.js';
import { analyzeLlmText, compactContextText } from '../../core/llm-tokens.js';
import { analyzeLogs } from '../../core/log-analyzer.js';
import {
  calculateCidr,
  checkColorContrast,
  HTTP_STATUS_CODES,
  parseChmod,
  parseHexColor,
} from '../../core/network.js';
import { analyzeOAuthCallback, decodeProtobufWire, generatePkceBundle } from '../../core/oauth-protobuf.js';
import { PIPELINE_OPERATIONS, runPipeline, type PipelineStep } from '../../core/pipeline.js';
import { REGEX_PRESETS, testRegex } from '../../core/regex.js';
import { analyzeEnvFile, scanSecrets } from '../../core/secrets.js';
import { safeJsonParse } from '../../core/security.js';
import { analyzeSqlExplain } from '../../core/sql-explain.js';
import {
  asOptionalNumber,
  asOptionalString,
  asString,
  readJsonBody,
  sendJson,
  type RouteContext,
} from '../http-utils.js';

export async function handleToolRoutes(
  method: string,
  pathname: string,
  urlObj: URL,
  req: IncomingMessage,
  res: ServerResponse,
  ctx: RouteContext,
): Promise<boolean> {
  const { denyIframe } = ctx;

  // SQL EXPLAIN ANALYZE Visualizer & Log Analyzer
  if (method === 'POST' && pathname === '/api/sql/explain') {
    const body = await readJsonBody(req);
    sendJson(res, 200, analyzeSqlExplain(asString(body.input)), denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/logs/analyze') {
    const body = await readJsonBody(req);
    sendJson(res, 200, analyzeLogs(asString(body.input)), denyIframe);
    return true;
  }

  // OAuth 2.0 / OIDC PKCE Studio & Protobuf Binary Wire Inspector
  if (method === 'POST' && pathname === '/api/oauth/pkce') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      generatePkceBundle({
        verifierLength: asOptionalNumber(body.verifierLength),
        authorizationEndpoint: asOptionalString(body.authorizationEndpoint),
        clientId: asOptionalString(body.clientId),
        redirectUri: asOptionalString(body.redirectUri),
        scope: asOptionalString(body.scope),
        audience: asOptionalString(body.audience),
      }),
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/oauth/analyze-callback') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      analyzeOAuthCallback(asString(body.callbackUrl), {
        state: asOptionalString(body.expectedState),
        nonce: asOptionalString(body.expectedNonce),
        codeVerifier: asOptionalString(body.codeVerifier),
        codeChallenge: asOptionalString(body.codeChallenge),
      }),
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/protobuf/decode') {
    const body = await readJsonBody(req);
    const enc = asString(body.encoding, 'auto').toLowerCase();
    sendJson(
      res,
      200,
      decodeProtobufWire(asString(body.input), {
        encoding: enc === 'hex' || enc === 'base64' ? enc : 'auto',
        protoSchema: asOptionalString(body.protoSchema),
        messageName: asOptionalString(body.messageName),
      }),
      denyIframe,
    );
    return true;
  }

  // Secret Scanner & .env Validator
  if (method === 'POST' && pathname === '/api/secrets/scan') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      scanSecrets(asString(body.input), {
        checkHighEntropy: body.checkHighEntropy !== false,
        entropyThreshold: asOptionalNumber(body.entropyThreshold),
      }),
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/secrets/env') {
    const body = await readJsonBody(req);
    sendJson(res, 200, analyzeEnvFile(asString(body.env), asOptionalString(body.example)), denyIframe);
    return true;
  }

  // LLM Token & Context Budget Studio
  if (method === 'POST' && pathname === '/api/llm/analyze') {
    const body = await readJsonBody(req);
    sendJson(res, 200, analyzeLlmText(asString(body.input)), denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/llm/compact') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      compactContextText(asString(body.input), {
        stripLineComments: Boolean(body.stripLineComments),
        minifyJson: Boolean(body.minifyJson),
      }),
      denyIframe,
    );
    return true;
  }

  // JWT Studio
  if (method === 'POST' && pathname === '/api/jwt/decode') {
    const body = await readJsonBody(req);
    sendJson(res, 200, decodeJwt(asString(body.token)), denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/jwt/sign') {
    const body = await readJsonBody(req);
    const payload =
      body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {};
    const token = signJwt(payload, asString(body.secret), {
      alg: asOptionalString(body.alg) as JwtAlgorithm | undefined,
      expiresInSeconds: asOptionalNumber(body.expiresInSeconds),
    });
    sendJson(res, 200, { token, decoded: decodeJwt(token) }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/jwt/verify') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      verifyJwt(asString(body.token), asString(body.secret), {
        allowedAlgorithms: Array.isArray(body.allowedAlgorithms)
          ? (body.allowedAlgorithms.filter((x): x is JwtAlgorithm => typeof x === 'string').slice(0, 10) as JwtAlgorithm[])
          : undefined,
        clockToleranceSec: asOptionalNumber(body.clockToleranceSec),
      }),
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/jwt/keypair') {
    const body = await readJsonBody(req);
    const curve =
      body.curve === 'secp384r1' || body.curve === 'secp521r1' || body.curve === 'prime256v1'
        ? body.curve
        : 'prime256v1';
    sendJson(res, 200, generateAsymmetricKeyPair(body.type === 'rsa' ? 'rsa' : 'ec', curve), denyIframe);
    return true;
  }

  // Data Converters, JSONPath, SQL, Diff
  if (method === 'POST' && pathname === '/api/convert') {
    const body = await readJsonBody(req);
    const output = convertData(
      asString(body.input),
      asString(body.from, 'json') as Exclude<DataFormat, 'typescript' | 'jsonschema'>,
      asString(body.to, 'yaml') as DataFormat,
      {
        indent: asOptionalNumber(body.indent),
        sortKeys: Boolean(body.sortKeys),
        minify: Boolean(body.minify),
      },
    );
    sendJson(res, 200, { output }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/jsonpath') {
    const body = await readJsonBody(req);
    const parsed = safeJsonParse(asString(body.input, '{}'));
    const matches = queryJsonPath(parsed, asString(body.expression, '$'));
    sendJson(res, 200, { count: matches.length, matches }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/sql/format') {
    const body = await readJsonBody(req);
    sendJson(res, 200, { formatted: formatSql(asString(body.sql)) }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/diff') {
    const body = await readJsonBody(req);
    if (body.mode === 'json') {
      sendJson(res, 200, diffJsonSemantic(asString(body.left, '{}'), asString(body.right, '{}')), denyIframe);
    } else {
      sendJson(res, 200, diffText(asString(body.left), asString(body.right)), denyIframe);
    }
    return true;
  }

  // Regex Lab
  if (method === 'GET' && pathname === '/api/regex/presets') {
    sendJson(res, 200, { presets: REGEX_PRESETS }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/regex/test') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      testRegex(asString(body.pattern), asString(body.flags, 'g'), asString(body.text), {
        replacement: asOptionalString(body.replacement),
      }),
      denyIframe,
    );
    return true;
  }

  // Crypto, Hashing, Encoding & IDs
  if (method === 'POST' && pathname === '/api/crypto/hash') {
    const body = await readJsonBody(req);
    const algo = asString(body.algorithm, 'sha256') as HashAlgorithm;
    const secret = asOptionalString(body.hmacSecret);
    sendJson(res, 200, secret ? hmacText(asString(body.input), secret, algo) : hashText(asString(body.input), algo), denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/crypto/aes') {
    const body = await readJsonBody(req);
    const output =
      body.mode === 'decrypt'
        ? decryptAesGcm(asString(body.input), asString(body.passphrase))
        : encryptAesGcm(asString(body.input), asString(body.passphrase));
    sendJson(res, 200, { output }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/crypto/kdf') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      deriveKey(asString(body.password), {
        kdf: body.kdf === 'pbkdf2' ? 'pbkdf2' : 'scrypt',
        saltHex: asOptionalString(body.saltHex),
        iterations: asOptionalNumber(body.iterations),
      }),
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/crypto/password') {
    const body = await readJsonBody(req);
    const count = Math.min(Math.max(Math.floor(asOptionalNumber(body.count) ?? 1), 1), 20);
    const items = Array.from({ length: count }, () =>
      generatePassword({
        length: asOptionalNumber(body.length),
        uppercase: body.uppercase !== false,
        lowercase: body.lowercase !== false,
        numbers: body.numbers !== false,
        symbols: body.symbols !== false,
        excludeAmbiguous: Boolean(body.excludeAmbiguous),
      }),
    );
    sendJson(res, 200, { items }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/crypto/ids') {
    const body = await readJsonBody(req);
    const count = Math.min(Math.max(Math.floor(asOptionalNumber(body.count) ?? 5), 1), 50);
    const kind = asString(body.kind, 'uuidv7');
    const size = asOptionalNumber(body.size) ?? 21;
    const prefix = asString(body.prefix, 'da_live');
    const ids = Array.from({ length: count }, () => {
      if (kind === 'uuidv4') return generateUuidV4();
      if (kind === 'ulid') return generateUlid();
      if (kind === 'nanoid') return generateNanoId(size);
      if (kind === 'apikey') return generateApiKey(prefix);
      return generateUuidV7();
    });
    sendJson(res, 200, { kind, ids }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/encode') {
    const body = await readJsonBody(req);
    const codec = asString(body.codec, 'base64') as EncodingCodec;
    const output = body.mode === 'decode' ? decodeText(asString(body.input), codec) : encodeText(asString(body.input), codec);
    sendJson(res, 200, { output }, denyIframe);
    return true;
  }

  // Pipeline / Recipes
  if (method === 'GET' && pathname === '/api/pipeline/ops') {
    sendJson(res, 200, { operations: PIPELINE_OPERATIONS }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/pipeline/run') {
    const body = await readJsonBody(req);
    if (body.steps !== undefined && !Array.isArray(body.steps)) {
      sendJson(res, 400, { error: 'Pipeline "steps" must be an array' }, denyIframe);
      return true;
    }
    const rawSteps = (body.steps ?? []) as unknown[];
    if (rawSteps.some((s) => !s || typeof s !== 'object' || Array.isArray(s) || typeof (s as { op?: unknown }).op !== 'string')) {
      sendJson(res, 400, { error: 'Each pipeline step must be an object with a string "op" field' }, denyIframe);
      return true;
    }
    sendJson(res, 200, runPipeline(asString(body.input), rawSteps as PipelineStep[]), denyIframe);
    return true;
  }

  // Cron & Timestamp
  if (method === 'POST' && pathname === '/api/cron') {
    const body = await readJsonBody(req);
    const expr = asString(body.expression, '*/15 * * * *');
    sendJson(res, 200, { ...getNextCronRuns(expr, asOptionalNumber(body.count) ?? 10), description: describeCron(expr) }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/timestamp') {
    const body = await readJsonBody(req);
    sendJson(res, 200, parseTimestamp(asString(body.input, 'now')), denyIframe);
    return true;
  }

  // Network, Chmod, Color, HTTP Status
  if (method === 'POST' && pathname === '/api/utils/cidr') {
    const body = await readJsonBody(req);
    sendJson(res, 200, calculateCidr(asString(body.cidr, '192.168.1.0/24')), denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/utils/chmod') {
    const body = await readJsonBody(req);
    sendJson(res, 200, parseChmod(asString(body.mode, '755')), denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/utils/color') {
    const body = await readJsonBody(req);
    const bg = asOptionalString(body.background);
    if (bg) {
      sendJson(res, 200, checkColorContrast(asString(body.foreground, '#FFFFFF'), bg), denyIframe);
    } else {
      sendJson(res, 200, parseHexColor(asString(body.foreground, '#F59E0B')), denyIframe);
    }
    return true;
  }
  if (method === 'GET' && pathname === '/api/utils/http-statuses') {
    const q = (urlObj.searchParams.get('q') ?? '').trim().toLowerCase();
    const filtered = q
      ? HTTP_STATUS_CODES.filter(
          (s) =>
            String(s.code).includes(q) ||
            s.title.toLowerCase().includes(q) ||
            s.description.toLowerCase().includes(q),
        )
      : HTTP_STATUS_CODES;
    sendJson(res, 200, { statuses: filtered }, denyIframe);
    return true;
  }

  return false;
}

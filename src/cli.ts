#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { checkOpenApiContractDrift } from './core/contract-drift.js';
import { convertData, formatSql, type DataFormat } from './core/converters.js';
import { describeCron, getNextCronRuns, parseTimestamp } from './core/cron.js';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateApiKey,
  generateNanoId,
  generatePassword,
  generateUlid,
  generateUuidV4,
  generateUuidV7,
  HASH_ALGORITHMS,
  hashText,
  hmacText,
  type HashAlgorithm,
} from './core/crypto.js';
import { generateCodeSnippets, parseCurlCommand } from './core/curl.js';
import { diffJsonSemantic, diffText } from './core/diff.js';
import { decodeText, encodeText, type EncodingCodec } from './core/encoding.js';
import { importHarArchive, importHttpFile, importPostmanCollection } from './core/importers.js';
import { decodeJwt, signJwt, verifyJwt, type JwtAlgorithm } from './core/jwt.js';
import { analyzeLlmText, compactContextText } from './core/llm-tokens.js';
import { analyzeLogs } from './core/log-analyzer.js';
import { calculateCidr, checkColorContrast, parseChmod } from './core/network.js';
import { decodeProtobufWire, generatePkceBundle } from './core/oauth-protobuf.js';
import { openApiToMockRoutes, parseOpenApiSpec } from './core/openapi.js';
import { runPipeline, type PipelineOpId, type PipelineStep } from './core/pipeline.js';
import { testRegex } from './core/regex.js';
import { formatRunReportAsJunitXml, runCollection } from './core/runner.js';
import { analyzeEnvFile, formatSecretsAsSarif, scanDirectory, scanGitStaged, scanSecrets } from './core/secrets.js';
import { isLoopbackBindHost, safeJsonParse } from './core/security.js';
import { analyzeSqlExplain } from './core/sql-explain.js';
import { inspectPemCertificates, inspectRemoteTls } from './core/tls.js';
import {
  c,
  parseArgs,
  parseHeaderFlags,
  parseStrictIntFlag,
  parseStrictNumberFlag,
  readStdinIfPiped,
  readTextOrFile,
} from './cli/args.js';
import { printHelp } from './cli/help.js';
import { createDevAnvilServer, DEVANVIL_VERSION } from './server/app.js';
import { executeLoadTest } from './server/load-tester.js';
import { startMcpStdioServer } from './server/mcp.js';
import { PluginLoader } from './server/plugin-loader.js';
import { WorkspaceStore } from './server/workspace-store.js';

const VERSION = DEVANVIL_VERSION;

async function main(): Promise<void> {
  const { positionals, flags, multiFlags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];

  if (flags.version || flags.v || cmd === 'version') {
    console.log(`devanvil v${VERSION}`);
    return;
  }

  if (flags.help || flags.h || cmd === 'help') {
    printHelp();
    return;
  }

  if (!cmd || cmd === 'serve') {
    const port = parseStrictIntFlag(flags.port ?? flags.p ?? process.env.PORT, 'port', {
      defaultValue: 4321,
      min: 0,
      max: 65535,
    });
    const host = String(flags.host ?? flags.H ?? process.env.HOST ?? '127.0.0.1');
    const allowPrivateProxy = Boolean(flags['allow-private-proxy'] || process.env.DEVANVIL_ALLOW_PRIVATE_PROXY === '1');
    const rawEnvAllow =
      typeof flags['env-allow'] === 'string'
        ? flags['env-allow']
        : process.env.DEVANVIL_ENV_ALLOW || '';
    const allowedProcessEnvKeys = rawEnvAllow
      ? rawEnvAllow.split(',').map((k) => k.trim()).filter(Boolean)
      : undefined;
    const allowProcessEnv = Boolean(
      flags['allow-process-env'] ||
        process.env.DEVANVIL_ALLOW_PROCESS_ENV === '1' ||
        (allowedProcessEnvKeys && allowedProcessEnvKeys.length > 0),
    );
    const rawAllowHosts =
      typeof flags['allow-host'] === 'string'
        ? flags['allow-host']
        : process.env.DEVANVIL_ALLOW_HOSTS || '';
    const allowedHosts = rawAllowHosts
      ? rawAllowHosts.split(',').map((h) => h.trim()).filter(Boolean)
      : undefined;
    const rawAuthToken =
      typeof flags['auth-token'] === 'string'
        ? flags['auth-token']
        : flags['auth-token'] === true
          ? 'auto'
          : process.env.DEVANVIL_AUTH_TOKEN || '';
    const authToken =
      rawAuthToken.trim().toLowerCase() === 'auto'
        ? randomBytes(24).toString('hex')
        : rawAuthToken.trim() || undefined;
    const denyIframe = Boolean(flags['deny-iframe']);
    const verbose = Boolean(flags.verbose || process.env.DEVANVIL_VERBOSE === '1');
    const workspaceFile =
      typeof (flags.workspace ?? flags.w) === 'string'
        ? String(flags.workspace ?? flags.w)
        : process.env.DEVANVIL_WORKSPACE || undefined;
    const pluginsDir =
      typeof flags['plugins-dir'] === 'string'
        ? String(flags['plugins-dir'])
        : process.env.DEVANVIL_PLUGINS_DIR || undefined;

    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`Invalid port: ${port}`);
    }

    const app = createDevAnvilServer({
      host,
      port,
      allowPrivateProxy,
      allowProcessEnv,
      allowedProcessEnvKeys,
      allowedHosts,
      authToken,
      denyIframe,
      verbose,
      workspaceFile,
      pluginsDir,
    });
    const info = await app.start();

    console.log('');
    console.log(`  ${c.bold(c.amber('DevAnvil'))} ${c.dim(`v${VERSION}`)} ${c.green('ready')}`);
    console.log(`  ${c.bold('Studio UI:')}     ${c.cyan(info.url)}`);
    console.log(`  ${c.bold('Mock Server:')}   ${c.cyan(`${info.url}/mock/<path>`)}`);
    console.log(`  ${c.bold('Webhook Hook:')}  ${c.cyan(`${info.url}/hook/<channel>`)}`);
    console.log(`  ${c.bold('Bind Host:')}     ${info.host}`);
    if (workspaceFile) {
      console.log(`  ${c.bold('Workspace:')}     ${c.green(workspaceFile)} (Git-native persistence active)`);
    }
    console.log(
      `  ${c.bold('SSRF Guard:')}    ${allowPrivateProxy ? c.amber('PERMISSIVE (--allow-private-proxy)') : c.green('STRICT (private IPs blocked)')}`,
    );
    console.log(
      `  ${c.bold('HTTP Env Vars:')} ${allowProcessEnv ? c.amber(allowedProcessEnvKeys ? `ALLOWLIST (${allowedProcessEnvKeys.join(', ')})` : 'ENABLED (--allow-process-env)') : c.green('ISOLATED (disabled on HTTP routes)')}`,
    );
    if (authToken) {
      console.log(`  ${c.bold('Auth Token:')}    ${c.green('ENABLED')} (Bearer / X-DevAnvil-Token)`);
      if (rawAuthToken.trim().toLowerCase() === 'auto') {
        console.log(`  ${c.bold('Generated Key:')} ${c.amber(authToken)}`);
      }
    } else if (!isLoopbackBindHost(host)) {
      console.log(
        `  ${c.bold(c.amber('WARNING:'))}       Bound to non-loopback host (${host}) WITHOUT --auth-token.`,
      );
      console.log(
        `                 ${c.dim('Set --auth-token auto (or DEVANVIL_AUTH_TOKEN) before exposing on LAN/Docker.')}`,
      );
    }
    console.log(`  ${c.dim('100% offline · zero telemetry · zero runtime dependencies · 18 studios')}`);
    console.log('');

    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) {
        process.exit(0);
      }
      shuttingDown = true;
      const forceExit = setTimeout(() => process.exit(0), 2000);
      forceExit.unref();
      void app.stop().finally(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  if (cmd === 'mcp') {
    startMcpStdioServer();
    return;
  }

  if (cmd === 'run') {
    const wsPath = positionals[1] || 'devanvil.json';
    if (!existsSync(wsPath)) {
      throw new Error(`Workspace file not found: ${wsPath}`);
    }
    const store = new WorkspaceStore(wsPath);
    const snap = store.getSnapshot();
    const colSelector = typeof flags.collection === 'string' ? flags.collection : undefined;
    const col = colSelector
      ? snap.collections.find((x) => x.id === colSelector || x.name.toLowerCase() === colSelector.toLowerCase())
      : snap.collections[0];
    if (!col) {
      throw new Error(colSelector ? `Collection "${colSelector}" not found` : 'Workspace has no collections');
    }
    const envSelector = typeof flags.env === 'string' ? flags.env : undefined;
    const chosenEnv = envSelector
      ? snap.environments.find((e) => e.id === envSelector || e.name.toLowerCase() === envSelector.toLowerCase())
      : store.getActiveEnvironment();

    const report = await runCollection(col, {
      environmentName: chosenEnv?.name,
      variables: chosenEnv?.variables ?? {},
      processEnv: process.env,
      allowPrivate: Boolean(flags['allow-private'] || flags['allow-private-proxy']),
      timeoutMs:
        flags.timeout !== undefined
          ? parseStrictIntFlag(flags.timeout, 'timeout', { min: 100, max: 120_000 })
          : undefined,
      stopOnFailure: Boolean(flags['stop-on-failure']),
    });

    if (typeof flags.junit === 'string') {
      writeFileSync(flags.junit, `${formatRunReportAsJunitXml(report)}\n`, 'utf8');
    }
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) {
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'tls') {
    const target = positionals[1];
    if (!target) {
      throw new Error('Usage: devanvil tls <domain-or-cert.pem> [--port 443] [--allow-private]');
    }
    if (existsSync(target) && statSync(target).isFile()) {
      const pem = readFileSync(target, 'utf8');
      const certs = inspectPemCertificates(pem);
      console.log(JSON.stringify({ count: certs.length, certificates: certs }, null, 2));
      if (certs.some((x) => x.expired)) process.exitCode = 1;
      return;
    }
    const report = await inspectRemoteTls(target, {
      port:
        flags.port !== undefined
          ? parseStrictIntFlag(flags.port, 'port', { min: 1, max: 65535 })
          : undefined,
      allowPrivate: Boolean(flags['allow-private'] || flags['allow-private-proxy']),
    });
    console.log(JSON.stringify(report, null, 2));
    if (report.leaf.expired) process.exitCode = 1;
    return;
  }

  if (cmd === 'load') {
    const targetUrl = positionals[1];
    if (!targetUrl) {
      throw new Error('Usage: devanvil load <url> [-c 10] [-n 50] [--method GET] [--header "K: V"] [--max-p95 250] [--min-rps 20] [--allow-private]');
    }
    const maxP95Ms = parseStrictNumberFlag(flags['max-p95'], 'max-p95', { min: 0.1, max: 600_000 });
    const minRps = parseStrictNumberFlag(flags['min-rps'], 'min-rps', { min: 0, max: 1_000_000 });
    const maxErrorRatePct = parseStrictNumberFlag(flags['max-error-rate'], 'max-error-rate', { min: 0, max: 100 });
    const hasThresholds = maxP95Ms !== undefined || minRps !== undefined || maxErrorRatePct !== undefined;
    const headerEntries = [...(multiFlags.header ?? []), ...(multiFlags.H ?? [])];
    const headers = headerEntries.length > 0 ? parseHeaderFlags(headerEntries) : undefined;
    const totalRequests = parseStrictIntFlag(flags.n ?? flags.requests, 'requests', { defaultValue: 50, min: 1, max: 1000 });
    const concurrency = parseStrictIntFlag(flags.c ?? flags.concurrency, 'concurrency', { defaultValue: 10, min: 1, max: 50 });

    const report = await executeLoadTest(
      {
        method: String(flags.method ?? flags.m ?? 'GET'),
        url: targetUrl,
        ...(headers ? { headers } : {}),
        totalRequests,
        concurrency,
        body: typeof flags.body === 'string' ? flags.body : undefined,
        ...(hasThresholds ? { thresholds: { maxP95Ms, minRps, maxErrorRatePct } } : {}),
      },
      { allowPrivate: Boolean(flags['allow-private'] || flags['allow-private-proxy']) },
    );
    console.log(JSON.stringify(report, null, 2));
    // If --max-error-rate threshold is explicitly provided, honor thresholdsPassed; otherwise fail on any failed request
    if (!report.thresholdsPassed || (maxErrorRatePct === undefined && report.failedRequests > 0)) {
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'drift') {
    const specFile = positionals[1];
    const reqMethod = positionals[2];
    const reqPath = positionals[3];
    if (!specFile || !reqMethod || !reqPath) {
      throw new Error('Usage: devanvil drift <openapi.yaml> <method> <path> [response.json-or-stdin] [--status 200]');
    }
    const spec = readFileSync(specFile, 'utf8');
    const body = await readTextOrFile(positionals[4]);
    const status = parseStrictIntFlag(flags.status, 'status', { defaultValue: 200, min: 100, max: 599 });
    const report = checkOpenApiContractDrift({ spec, method: reqMethod, path: reqPath, status, body });
    console.log(JSON.stringify(report, null, 2));
    if (!report.compatible) process.exitCode = 1;
    return;
  }

  if (cmd === 'pkce') {
    const verifierLength =
      flags.length !== undefined ? parseStrictIntFlag(flags.length, 'length', { min: 43, max: 128 }) : undefined;
    const bundle = generatePkceBundle({
      verifierLength,
      authorizationEndpoint: typeof flags.endpoint === 'string' ? flags.endpoint : undefined,
      clientId: typeof flags['client-id'] === 'string' ? flags['client-id'] : undefined,
      redirectUri: typeof flags['redirect-uri'] === 'string' ? flags['redirect-uri'] : undefined,
      scope: typeof flags.scope === 'string' ? flags.scope : undefined,
    });
    console.log(JSON.stringify(bundle, null, 2));
    return;
  }

  if (cmd === 'proto') {
    const payload = await readTextOrFile(positionals[1]);
    const protoSchema = typeof flags.schema === 'string' ? readFileSync(flags.schema, 'utf8') : undefined;
    const res = decodeProtobufWire(payload, {
      protoSchema,
      messageName: typeof flags.message === 'string' ? flags.message : undefined,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'explain') {
    const raw = await readTextOrFile(positionals[1]);
    console.log(JSON.stringify(analyzeSqlExplain(raw), null, 2));
    return;
  }

  if (cmd === 'logs') {
    const raw = await readTextOrFile(positionals[1]);
    console.log(JSON.stringify(analyzeLogs(raw), null, 2));
    return;
  }

  if (cmd === 'plugins') {
    const sub = positionals[1] ?? 'list';
    const loader = new PluginLoader(typeof flags.dir === 'string' ? flags.dir : undefined);
    if (sub === 'list') {
      console.log(JSON.stringify({ pluginsDir: loader.getPluginsDir(), plugins: loader.listPlugins() }, null, 2));
      return;
    }
    if (sub === 'scaffold') {
      const id = positionals[2];
      if (!id) throw new Error('Usage: devanvil plugins scaffold <plugin-id> [--dir path]');
      console.log(JSON.stringify(loader.scaffoldPlugin(id), null, 2));
      return;
    }
    if (sub === 'run') {
      const id = positionals[2];
      if (!id) throw new Error('Usage: devanvil plugins run <plugin-id> [input-or-file]');
      const input = await readTextOrFile(positionals[3]);
      console.log(JSON.stringify(await loader.runPluginAsync(id, input), null, 2));
      return;
    }
    throw new Error('Usage: devanvil plugins <list|scaffold|run> ...');
  }

  if (cmd === 'import') {
    const fmt = (positionals[1] || 'auto').toLowerCase();
    const raw = await readTextOrFile(positionals[2]);
    let res;
    if (fmt === 'postman') res = importPostmanCollection(raw);
    else if (fmt === 'har') res = importHarArchive(raw);
    else if (fmt === 'http') res = importHttpFile(raw);
    else throw new Error('Usage: devanvil import <postman|har|http> <file> [--out file.json]');
    const jsonOut = `${JSON.stringify(res, null, 2)}\n`;
    if (typeof flags.out === 'string') {
      writeFileSync(flags.out, jsonOut, 'utf8');
      console.log(`Imported ${res.requests.length} requests & ${res.mockRoutes.length} mocks -> ${flags.out}`);
    } else {
      console.log(jsonOut.trimEnd());
    }
    return;
  }

  if (cmd === 'openapi') {
    const raw = await readTextOrFile(positionals[1]);
    const parsed = parseOpenApiSpec(raw);
    if (flags.serve) {
      const port = parseStrictIntFlag(flags.port ?? flags.p, 'port', { defaultValue: 4321, min: 0, max: 65535 });
      const host = String(flags.host ?? flags.H ?? process.env.HOST ?? '127.0.0.1');
      const rawAuthToken =
        typeof flags['auth-token'] === 'string'
          ? flags['auth-token']
          : process.env.DEVANVIL_AUTH_TOKEN || '';
      const authToken =
        rawAuthToken.trim().toLowerCase() === 'auto'
          ? randomBytes(24).toString('base64url')
          : rawAuthToken.trim() || undefined;
      const rawAllowHosts =
        typeof flags['allow-host'] === 'string'
          ? flags['allow-host']
          : process.env.DEVANVIL_ALLOW_HOSTS || '';
      const allowedHosts = rawAllowHosts
        ? rawAllowHosts.split(',').map((h) => h.trim()).filter(Boolean)
        : [];
      const denyIframe = Boolean(flags['deny-iframe']);
      const verbose = Boolean(flags.verbose || process.env.DEVANVIL_VERBOSE === '1');
      const app = createDevAnvilServer({ host, port, authToken, allowedHosts, denyIframe, verbose });
      const routes = openApiToMockRoutes(parsed);
      app.mockStore.importRoutes(routes, true);
      const info = await app.start();
      console.log(`${c.bold(c.amber('DevAnvil OpenAPI Mock Server'))} — ${parsed.title} v${parsed.version}`);
      console.log(`Mounted ${c.green(String(routes.length))} live endpoint(s) at ${c.cyan(`${info.url}/mock`)}:`);
      if (authToken) {
        console.log(`  ${c.bold('Auth Token:')}    ${c.green('ENABLED')} (Bearer / X-DevAnvil-Token)`);
        if (rawAuthToken.trim().toLowerCase() === 'auto') {
          console.log(`  ${c.bold('Generated Key:')} ${c.amber(authToken)}`);
        }
      } else if (!isLoopbackBindHost(host)) {
        console.log(
          `  ${c.bold(c.amber('WARNING:'))}       Bound to non-loopback host (${host}) WITHOUT --auth-token.`,
        );
      }
      for (const ep of parsed.endpoints) {
        console.log(`  ${c.cyan(ep.method.padEnd(7))} ${info.url}/mock${ep.mockPath}  (${ep.responseStatus})`);
      }
      let shuttingDown = false;
      const shutdown = () => {
        if (shuttingDown) {
          process.exit(0);
        }
        shuttingDown = true;
        const forceExit = setTimeout(() => process.exit(0), 2000);
        forceExit.unref();
        void app.stop().finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      return;
    }
    console.log(JSON.stringify(parsed, null, 2));
    return;
  }

  if (cmd === 'scan') {
    const failOnIncomplete = Boolean(flags['fail-on-incomplete'] || flags.strict);
    const maxFiles =
      flags['max-files'] !== undefined
        ? parseStrictIntFlag(flags['max-files'], 'max-files', { min: 1, max: 10_000 })
        : undefined;
    const maxDepth =
      flags['max-depth'] !== undefined
        ? parseStrictIntFlag(flags['max-depth'], 'max-depth', { min: 0, max: 100 })
        : undefined;
    const maxFileBytes =
      flags['max-file-bytes'] !== undefined
        ? parseStrictIntFlag(flags['max-file-bytes'], 'max-file-bytes', { min: 1024, max: 2_000_000 })
        : undefined;

    if (flags.staged) {
      const stagedRes = scanGitStaged(positionals[1] || '.', {
        checkHighEntropy: !flags['no-entropy'],
        maxFileBytes,
      });
      if (flags.sarif) {
        console.log(JSON.stringify(formatSecretsAsSarif(stagedRes.findings, VERSION), null, 2));
      } else {
        console.log(JSON.stringify(stagedRes, null, 2));
      }
      if (stagedRes.incomplete) {
        console.error(
          `${c.amber('Warning:')} Staged secret scan was incomplete (${stagedRes.incompleteReasons.join(', ')}).${failOnIncomplete ? ' Failing due to --fail-on-incomplete.' : ' Pass --fail-on-incomplete to fail closed.'}`,
        );
      }
      if ((!stagedRes.clean || (failOnIncomplete && stagedRes.incomplete)) && !flags['no-fail']) {
        process.exitCode = 1;
      }
      return;
    }
    const target = positionals[1];
    if (target && existsSync(target) && statSync(target).isDirectory()) {
      const dirRes = scanDirectory(target, {
        checkHighEntropy: !flags['no-entropy'],
        maxFiles,
        maxDepth,
        maxFileBytes,
      });
      if (flags.sarif) {
        console.log(JSON.stringify(formatSecretsAsSarif(dirRes.findings, VERSION), null, 2));
      } else {
        console.log(JSON.stringify(dirRes, null, 2));
      }
      if (dirRes.incomplete) {
        console.error(
          `${c.amber('Warning:')} Directory secret scan was incomplete (${dirRes.incompleteReasons.join(', ')}).${failOnIncomplete ? ' Failing due to --fail-on-incomplete.' : ' Pass --fail-on-incomplete to fail closed.'}`,
        );
      }
      if ((!dirRes.clean || (failOnIncomplete && dirRes.incomplete)) && !flags['no-fail']) {
        process.exitCode = 1;
      }
      return;
    }
    const input = await readTextOrFile(target);
    const res = scanSecrets(input, { checkHighEntropy: !flags['no-entropy'] });
    if (flags.redact) {
      console.log(res.redactedText);
      return;
    }
    if (flags.sarif) {
      const fileLabel = target && existsSync(target) ? target : 'stdin';
      const mapped = res.findings.map((f) => ({ ...f, file: fileLabel }));
      console.log(JSON.stringify(formatSecretsAsSarif(mapped, VERSION), null, 2));
    } else {
      console.log(JSON.stringify({ clean: res.clean, totalFindings: res.totalFindings, summary: res.summary, findings: res.findings }, null, 2));
    }
    if (!res.clean && !flags['no-fail']) {
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'env') {
    const envRaw = await readTextOrFile(positionals[1]);
    const exampleRaw = flags.example ? readFileSync(String(flags.example), 'utf8') : undefined;
    const res = analyzeEnvFile(envRaw, exampleRaw);
    console.log(JSON.stringify(res, null, 2));
    if (res.issues.some((i) => i.severity === 'error')) process.exitCode = 1;
    return;
  }

  if (cmd === 'tokens') {
    const input = await readTextOrFile(positionals[1]);
    if (flags.compact) {
      const compacted = compactContextText(input, {
        stripLineComments: Boolean(flags['strip-comments']),
        minifyJson: Boolean(flags['minify-json']),
      });
      console.log(flags.json ? JSON.stringify(compacted, null, 2) : compacted.compacted);
      return;
    }
    console.log(JSON.stringify(analyzeLlmText(input), null, 2));
    return;
  }

  if (cmd === 'jwt') {
    const sub = positionals[1];
    const stdin = await readStdinIfPiped();
    if (sub === 'decode') {
      const token = positionals[2] ?? stdin.trim();
      console.log(JSON.stringify(decodeJwt(token), null, 2));
      return;
    }
    if (sub === 'sign') {
      const payloadRaw = positionals[2] || stdin.trim() || '{}';
      const secret = String(flags.secret ?? flags.s ?? '');
      const alg = String(flags.alg ?? 'HS256') as JwtAlgorithm;
      const exp =
        flags.exp !== undefined ? parseStrictIntFlag(flags.exp, 'exp', { min: 1, max: 315_360_000 }) : undefined;
      const payload = safeJsonParse<Record<string, unknown>>(payloadRaw);
      console.log(signJwt(payload, secret, { alg, expiresInSeconds: exp }));
      return;
    }
    if (sub === 'verify') {
      const token = positionals[2] ?? stdin.trim();
      const secret = String(flags.secret ?? flags.s ?? '');
      const res = verifyJwt(token, secret);
      console.log(JSON.stringify(res, null, 2));
      if (!res.valid) process.exitCode = 1;
      return;
    }
    throw new Error('Usage: devanvil jwt <decode|sign|verify> ...');
  }

  if (cmd === 'convert') {
    const from = String(flags.from ?? flags.f ?? 'json') as Exclude<DataFormat, 'typescript' | 'jsonschema'>;
    const to = String(flags.to ?? flags.t ?? 'yaml') as DataFormat;
    const input = flags.file ? readFileSync(String(flags.file), 'utf8') : (positionals[1] ?? (await readStdinIfPiped()));
    console.log(
      convertData(input, from, to, {
        minify: Boolean(flags.minify),
        sortKeys: Boolean(flags['sort-keys']),
      }),
    );
    return;
  }

  if (cmd === 'hash') {
    const algo = (positionals[1] ?? 'sha256') as HashAlgorithm;
    const validAlgos = new Set<string>(HASH_ALGORITHMS);
    if (!validAlgos.has(algo)) {
      throw new Error(`Unsupported hash algorithm: ${algo}. Supported: ${HASH_ALGORITHMS.join(', ')}`);
    }
    const input = positionals[2] ?? (await readStdinIfPiped());
    const secret = flags.secret ? String(flags.secret) : undefined;
    const res = secret ? hmacText(input, secret, algo) : hashText(input, algo);
    console.log(flags.json ? JSON.stringify(res, null, 2) : res.hex);
    return;
  }

  if (cmd === 'aes') {
    const mode = positionals[1];
    const key = String(flags.key ?? flags.k ?? '');
    const input = positionals[2] ?? (await readStdinIfPiped()).trim();
    if (mode === 'encrypt') console.log(encryptAesGcm(input, key));
    else if (mode === 'decrypt') console.log(decryptAesGcm(input, key));
    else throw new Error('Usage: devanvil aes <encrypt|decrypt> <text> --key <passphrase>');
    return;
  }

  if (cmd === 'encode' || cmd === 'decode') {
    const codec = (positionals[1] ?? 'base64') as EncodingCodec;
    const input = positionals[2] ?? (await readStdinIfPiped());
    console.log(cmd === 'encode' ? encodeText(input, codec) : decodeText(input, codec));
    return;
  }

  if (cmd === 'id' || cmd === 'uuid') {
    const kind = positionals[1] ?? (flags.v4 ? 'uuidv4' : 'uuidv7');
    const count = parseStrictIntFlag(flags.count ?? flags.n, 'count', { defaultValue: 1, min: 1, max: 100 });
    const nanoSize =
      kind === 'nanoid'
        ? parseStrictIntFlag(flags.size, 'size', { defaultValue: 21, min: 4, max: 128 })
        : 21;
    for (let i = 0; i < count; i++) {
      if (kind === 'uuidv4' || kind === 'v4') console.log(generateUuidV4());
      else if (kind === 'ulid') console.log(generateUlid());
      else if (kind === 'nanoid') console.log(generateNanoId(nanoSize));
      else if (kind === 'apikey') console.log(generateApiKey(String(flags.prefix ?? 'da_live')));
      else console.log(generateUuidV7());
    }
    return;
  }

  if (cmd === 'password') {
    const count = parseStrictIntFlag(flags.count ?? flags.n, 'count', { defaultValue: 1, min: 1, max: 20 });
    const length = parseStrictIntFlag(flags.length ?? flags.l, 'length', { defaultValue: 20, min: 6, max: 128 });
    for (let i = 0; i < count; i++) {
      const res = generatePassword({
        length,
        symbols: !flags['no-symbols'],
        excludeAmbiguous: Boolean(flags['no-ambiguous']),
      });
      console.log(flags.json ? JSON.stringify(res) : res.password);
    }
    return;
  }

  if (cmd === 'cron') {
    const expr = positionals[1] ?? '*/15 * * * *';
    const next = parseStrictIntFlag(flags.next ?? flags.n, 'next', { defaultValue: 5, min: 1, max: 100 });
    const res = getNextCronRuns(expr, next);
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`${c.bold('Expression:')}  ${res.expression}`);
      console.log(`${c.bold('Schedule:')}    ${describeCron(expr)}`);
      console.log(`${c.bold('Next runs (UTC):')}`);
      for (const run of res.nextRuns) console.log(`  - ${run}`);
    }
    return;
  }

  if (cmd === 'time' || cmd === 'timestamp') {
    const input = positionals[1] ?? 'now';
    console.log(JSON.stringify(parseTimestamp(input), null, 2));
    return;
  }

  if (cmd === 'cidr') {
    const input = positionals[1] ?? '192.168.1.0/24';
    console.log(JSON.stringify(calculateCidr(input), null, 2));
    return;
  }

  if (cmd === 'chmod') {
    const input = positionals[1] ?? '755';
    console.log(JSON.stringify(parseChmod(input), null, 2));
    return;
  }

  if (cmd === 'contrast') {
    const fg = positionals[1] ?? '#FFFFFF';
    const bg = positionals[2] ?? '#0F172A';
    console.log(JSON.stringify(checkColorContrast(fg, bg), null, 2));
    return;
  }

  if (cmd === 'diff') {
    const fileA = positionals[1];
    const fileB = positionals[2];
    if (!fileA || !fileB) throw new Error('Usage: devanvil diff <fileA> <fileB> [--json]');
    const left = readFileSync(fileA, 'utf8');
    const right = readFileSync(fileB, 'utf8');
    if (flags.json) {
      console.log(JSON.stringify(diffJsonSemantic(left, right), null, 2));
    } else {
      console.log(diffText(left, right).unified);
    }
    return;
  }

  if (cmd === 'regex') {
    const pattern = positionals[1] ?? '';
    const text = positionals[2] ?? (await readStdinIfPiped());
    const regexFlags = String(flags.flags ?? 'g');
    console.log(JSON.stringify(testRegex(pattern, regexFlags, text), null, 2));
    return;
  }

  if (cmd === 'sql') {
    const input = positionals[1] ?? (await readStdinIfPiped());
    console.log(formatSql(input));
    return;
  }

  if (cmd === 'curl') {
    const raw = positionals[1] ?? (await readStdinIfPiped());
    const parsed = parseCurlCommand(raw);
    const snippets = generateCodeSnippets(parsed);
    console.log(JSON.stringify({ parsed, snippets }, null, 2));
    return;
  }

  if (cmd === 'pipe') {
    const opsRaw = positionals[1] ?? '';
    const input = positionals[2] ?? (await readStdinIfPiped());
    const steps: PipelineStep[] = opsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((op) => ({ op: op as PipelineOpId }));
    const res = runPipeline(input, steps);
    if (!res.succeeded) {
      const failed = res.steps.find((s) => s.error);
      throw new Error(`Pipeline failed at step #${(failed?.index ?? 0) + 1} (${failed?.op}): ${failed?.error}`);
    }
    console.log(flags.trace ? JSON.stringify(res, null, 2) : res.output);
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run "devanvil --help" to see available commands.`);
}

main().catch((err: Error) => {
  console.error(`${c.red('Error:')} ${err.message}`);
  process.exit(1);
});

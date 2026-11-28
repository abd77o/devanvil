#!/usr/bin/env node
/**
 * Zero-dependency Single Executable Application (SEA) builder for DevAnvil.
 *
 * 1. Compiles all `src/**\/*.ts` modules into CommonJS using the devDependency TypeScript API
 *    and packs them into one self-contained file: `sea-build/devanvil-bundle.cjs`.
 * 2. Embeds every static UI asset from `dist/ui/*` into `sea-config.json` (`assets["ui/<file>"]`)
 *    so the resulting SEA binary serves all 17 studios without any external files on disk.
 * 3. Generates `sea-build/devanvil-sea.blob` via `node --experimental-sea-config` and smoke-tests
 *    the standalone bundle.
 *
 * Usage: npm run build:sea
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const srcRoot = resolve(root, 'src');
const uiDistDir = resolve(root, 'dist', 'ui');
const outDir = resolve(root, 'sea-build');
mkdirSync(outDir, { recursive: true });

if (!existsSync(join(uiDistDir, 'index.html'))) {
  console.log('Building dist/ first…');
  execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
}

function walkTs(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, acc);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) acc.push(full);
  }
  return acc;
}

console.log('1) Transpiling & packing TypeScript modules into a single CommonJS bundle…');
const files = walkTs(srcRoot).sort();
const moduleEntries = [];

for (const absPath of files) {
  const relPosix = relative(srcRoot, absPath).split('\\').join('/').replace(/\.ts$/, '.js');
  const rawTs = readFileSync(absPath, 'utf8')
    .replace(/^#!.*\r?\n/, '')
    .replaceAll('import.meta.url', "require('node:url').pathToFileURL(__filename).href");

  const transpiled = ts.transpileModule(rawTs, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      strict: false,
    },
  });

  moduleEntries.push(
    `  ${JSON.stringify(relPosix)}: function(require, module, exports, __filename, __dirname) {\n${transpiled.outputText}\n  }`,
  );
}

const bundleCode = `#!/usr/bin/env node
'use strict';
// Auto-generated self-contained CommonJS bundle for DevAnvil Node.js SEA
const __hostRequire = require;
const __path = __hostRequire('node:path');
const __modules = {
${moduleEntries.join(',\n')}
};
const __cache = Object.create(null);

function __resolveModule(fromId, spec) {
  if (!spec.startsWith('.')) return null;
  const fromDir = __path.posix.dirname(fromId);
  let target = __path.posix.normalize(__path.posix.join(fromDir, spec));
  if (!target.endsWith('.js')) target += '.js';
  if (__modules[target]) return target;
  return null;
}

function __require(id) {
  if (__cache[id]) return __cache[id].exports;
  const factory = __modules[id];
  if (!factory) throw new Error('Bundled module not found: ' + id);
  const mod = { exports: {} };
  __cache[id] = mod;
  const localRequire = (spec) => {
    const resolved = __resolveModule(id, spec);
    if (resolved) return __require(resolved);
    return __hostRequire(spec);
  };
  factory(localRequire, mod, mod.exports, __filename, __dirname);
  return mod.exports;
}

__require('cli.js');
`;

const bundlePath = resolve(outDir, 'devanvil-bundle.cjs');
writeFileSync(bundlePath, bundleCode, 'utf8');
console.log(`   Packed ${files.length} modules -> ${bundlePath} (${Math.round(statSync(bundlePath).size / 1024)} KB)`);

// Smoke-test the single-file bundle immediately
const versionOut = execFileSync(process.execPath, [bundlePath, '--version'], { encoding: 'utf8' }).trim();
console.log(`   Bundle smoke-test: "${versionOut}"`);

// Collect every UI asset so the SEA binary works completely standalone
const assets = {};
for (const entry of readdirSync(uiDistDir, { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  assets[posix.join('ui', entry.name)] = resolve(uiDistDir, entry.name);
}

const seaConfig = {
  main: bundlePath,
  output: resolve(outDir, 'devanvil-sea.blob'),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: true,
  assets,
};

const cfgPath = resolve(outDir, 'sea-config.json');
writeFileSync(cfgPath, `${JSON.stringify(seaConfig, null, 2)}\n`, 'utf8');

console.log(`2) Generating Node SEA blob with ${Object.keys(assets).length} embedded UI assets…`);
execFileSync(process.execPath, ['--experimental-sea-config', cfgPath], { stdio: 'inherit' });

const targetBin = resolve(outDir, process.platform === 'win32' ? 'devanvil.exe' : 'devanvil');
if (!existsSync(targetBin)) {
  copyFileSync(process.execPath, targetBin);
}

console.log('');
console.log(`Prepared single-file bundle: ${bundlePath}`);
console.log(`Prepared SEA blob:           ${seaConfig.output}`);
console.log(`Prepared host binary copy:   ${targetBin}`);
console.log('To inject the SEA blob into the binary (optional postject step):');
console.log(
  `  npx postject ${targetBin} NODE_SEA_BLOB ${seaConfig.output} --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`, // devanvil-ignore
);

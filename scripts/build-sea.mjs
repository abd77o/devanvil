#!/usr/bin/env node
/**
 * Builds a Node.js Single Executable Application (SEA) configuration & blob for DevAnvil
 * so teams can distribute a standalone binary with zero Node.js prerequisite.
 * Usage: npm run build:sea
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const outDir = resolve(root, 'sea-build');
mkdirSync(outDir, { recursive: true });

const seaConfig = {
  main: resolve(root, 'dist', 'cli.js'),
  output: resolve(outDir, 'devanvil-sea.blob'),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: true,
};

const cfgPath = resolve(outDir, 'sea-config.json');
writeFileSync(cfgPath, `${JSON.stringify(seaConfig, null, 2)}\n`, 'utf8');

console.log('1) Generating Node SEA preparation blob…');
execFileSync(process.execPath, ['--experimental-sea-config', cfgPath], { stdio: 'inherit' });

const targetBin = resolve(outDir, process.platform === 'win32' ? 'devanvil.exe' : 'devanvil');
if (!existsSync(targetBin)) {
  copyFileSync(process.execPath, targetBin);
}

console.log('');
console.log(`Prepared SEA blob:   ${seaConfig.output}`);
console.log(`Prepared host copy:  ${targetBin}`);
console.log('To finalize injection with postject (optional dev tool):');
console.log(
  `  npx postject ${targetBin} NODE_SEA_BLOB ${seaConfig.output} --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`, // devanvil-ignore
);

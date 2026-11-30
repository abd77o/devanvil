#!/usr/bin/env node
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const testDir = join(process.cwd(), 'dist-test', 'tests');
const cliArgs = process.argv.slice(2);
const coverage = cliArgs.includes('--coverage');
const filters = cliArgs.filter((a) => !a.startsWith('-'));

let files = readdirSync(testDir)
  .filter((f) => f.endsWith('.test.js'))
  .sort()
  .map((f) => join(testDir, f));

if (filters.length > 0) {
  files = files.filter((f) => filters.some((flt) => f.toLowerCase().includes(flt.toLowerCase())));
}

if (files.length === 0) {
  console.error(`No compiled *.test.js files matched in ${testDir}`);
  process.exit(1);
}

const args = ['--test'];
if (coverage) {
  args.push('--experimental-test-coverage');
} else {
  args.push('--test-reporter=spec');
}
args.push(...files);

const res = spawnSync(process.execPath, args, { stdio: 'inherit' });
process.exit(res.status ?? 1);

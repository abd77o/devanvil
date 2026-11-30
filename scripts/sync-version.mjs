#!/usr/bin/env node
/**
 * Single source of truth for synchronizing the DevAnvil version string across:
 *   - package.json
 *   - src/core/version.ts
 *   - action.yml & docs/github-action/action.yml
 *   - .github/workflows/release.yml
 *   - README.md, README.ar.md & docs/index.html (pinned install.sh URLs)
 *
 * Usage:
 *   node scripts/sync-version.mjs            # verify all files match package.json (--check)
 *   node scripts/sync-version.mjs --check    # exit 1 if any file has drifted
 *   node scripts/sync-version.mjs 2.1.5      # update all files to 2.1.5
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const arg = process.argv[2];
const checkOnly = !arg || arg === '--check';

const pkgPath = resolve(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const targetVersion = checkOnly ? pkg.version : arg.replace(/^v/, '');

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(targetVersion)) {
  console.error(`Invalid semver version: "${targetVersion}"`);
  process.exit(1);
}

const targets = [
  {
    file: 'package.json',
    pattern: /("version"\s*:\s*")([^"]+)(")/,
    replace: `$1${targetVersion}$3`,
  },
  {
    file: 'src/core/version.ts',
    pattern: /(export const DEVANVIL_VERSION = ')([^']+)(';)/,
    replace: `$1${targetVersion}$3`,
  },
  {
    file: 'action.yml',
    pattern: /(default:\s*')(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(')/,
    replace: `$1${targetVersion}$3`,
  },
  {
    file: 'docs/github-action/action.yml',
    pattern: /(default:\s*')(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(')/,
    replace: `$1${targetVersion}$3`,
  },
  {
    file: '.github/workflows/release.yml',
    pattern: /(default:\s*'v)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(')/,
    replace: `$1${targetVersion}$3`,
  },
  {
    file: 'README.md',
    pattern: /(raw\.githubusercontent\.com\/abd77o\/devanvil\/v)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(\/install\.sh)/,
    replace: `$1${targetVersion}$3`,
  },
  {
    file: 'README.ar.md',
    pattern: /(raw\.githubusercontent\.com\/abd77o\/devanvil\/v)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(\/install\.sh)/,
    replace: `$1${targetVersion}$3`,
  },
  {
    file: 'docs/index.html',
    pattern: /(raw\.githubusercontent\.com\/abd77o\/devanvil\/v)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(\/install\.sh)/,
    replace: `$1${targetVersion}$3`,
  },
];

let drifted = false;
for (const t of targets) {
  const full = resolve(root, t.file);
  const content = readFileSync(full, 'utf8');
  const match = t.pattern.exec(content);
  if (!match) {
    console.error(`Pattern not found in ${t.file}`);
    process.exit(1);
  }
  const current = match[2];
  if (current !== targetVersion) {
    if (checkOnly) {
      console.error(`Version drift in ${t.file}: found ${current}, expected ${targetVersion}`);
      drifted = true;
    } else {
      writeFileSync(full, content.replace(t.pattern, t.replace), 'utf8');
      console.log(`Updated ${t.file}: ${current} -> ${targetVersion}`);
    }
  }
}

if (checkOnly) {
  if (drifted) process.exit(1);
  console.log(`All version references synchronized at v${targetVersion}`);
} else {
  console.log(`Synchronized DevAnvil version to v${targetVersion}`);
}

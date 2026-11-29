#!/usr/bin/env node
/**
 * Zero-dependency Homebrew Formula updater for DevAnvil.
 *
 * Updates `url` and `sha256` (and version assertions) in a Homebrew Formula file.
 * Usage:
 *   node scripts/update-homebrew-formula.mjs <version> <sha256> [formula-path]
 * Example:
 *   node scripts/update-homebrew-formula.mjs 2.2.0 <64-hex-sha256> docs/homebrew/devanvil.rb
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , rawVersion, sha256, targetPath = 'docs/homebrew/devanvil.rb'] = process.argv;

if (!rawVersion || !sha256) {
  console.error('Usage: node scripts/update-homebrew-formula.mjs <version> <sha256> [formula-path]');
  process.exit(1);
}

const version = rawVersion.replace(/^v/, '');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Invalid semver version: ${rawVersion}`);
  process.exit(1);
}
if (!/^[a-f0-9]{64}$/i.test(sha256)) {
  console.error(`Invalid SHA-256 hex digest: ${sha256}`);
  process.exit(1);
}

const absPath = resolve(process.cwd(), targetPath);
const original = readFileSync(absPath, 'utf8');

const nextUrl = `https://github.com/abd77o/devanvil/releases/download/v${version}/devanvil-${version}.tgz`;
let updated = original
  .replace(/url "https:\/\/github\.com\/abd77o\/devanvil\/releases\/download\/v[^"]+"/, `url "${nextUrl}"`)
  .replace(/sha256 "[a-f0-9]{64}"/i, `sha256 "${sha256.toLowerCase()}"`)
  .replace(/assert_match "devanvil v[^"]+"/, `assert_match "devanvil v${version}"`);

if (!updated.includes(nextUrl) || !updated.includes(sha256.toLowerCase())) {
  console.error(`Failed to update formula at ${absPath} — check template format.`);
  process.exit(1);
}

writeFileSync(absPath, updated, 'utf8');
console.log(`Updated ${absPath} -> v${version} (${sha256.toLowerCase()})`);

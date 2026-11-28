import { chmodSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const uiSrc = join(root, 'src', 'ui');
const uiDest = join(root, 'dist', 'ui');

if (existsSync(uiSrc)) {
  mkdirSync(uiDest, { recursive: true });
  cpSync(uiSrc, uiDest, { recursive: true });
}

const cliPath = join(root, 'dist', 'cli.js');
if (existsSync(cliPath)) {
  try {
    chmodSync(cliPath, 0o755);
  } catch {
    // chmod may not apply on Windows; safe to ignore
  }
}

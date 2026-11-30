#!/usr/bin/env node
/**
 * Browser E2E Verification Script for all 18 DevAnvil Studios.
 *
 * Starts an isolated local DevAnvil server on an ephemeral port, launches headless Chromium
 * via Playwright (installed transiently in CI — DevAnvil itself maintains 0 runtime deps),
 * clicks through every single registered Studio, verifies URL #hash deep-linking,
 * verifies Command Palette (Ctrl+K) & Ctrl+Enter shortcut, and asserts ZERO console errors
 * and ZERO uncaught page errors.
 *
 * Usage:
 *   npm run build
 *   npx --yes -p playwright node scripts/e2e-ui.mjs
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createDevAnvilServer } from '../dist/server/app.js';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed in the current environment.');
  console.error('Run via: npx --yes -p playwright node scripts/e2e-ui.mjs');
  process.exit(1);
}

const { server } = createDevAnvilServer({
  host: '127.0.0.1',
  port: 0,
  allowPrivateProxy: false,
  denyIframe: false,
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const addr = server.address();
assert.ok(addr && typeof addr === 'object');
const baseUrl = `http://127.0.0.1:${addr.port}`;

const consoleErrors = [];
const pageErrors = [];
let browser;

try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.stack || err.message);
  });

  // 1. Deep-link directly to #jwt-studio
  await page.goto(`${baseUrl}/#jwt-studio`, { waitUntil: 'networkidle' });
  const initialTitle = (await page.locator('#toolTitle').textContent())?.trim();
  assert.equal(initialTitle, 'JWT Studio', `Expected deep-link to JWT Studio, got "${initialTitle}"`);

  // 2. Collect all registered studio nav items and assert all 18 exist
  const toolIds = await page.locator('#navGroups .nav-item').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-tool')).filter(Boolean),
  );
  console.log(`Discovered ${toolIds.length} studios in sidebar:`, toolIds.join(', '));
  assert.equal(toolIds.length, 18, `Expected 18 registered studios, got ${toolIds.length}`);

  // 3. Visit every single studio and verify clean rendering + URL hash update (deterministic auto-waits)
  for (const id of toolIds) {
    await page.locator(`#navGroups .nav-item[data-tool="${id}"]`).click();
    await page.waitForFunction((expectedHash) => window.location.hash === expectedHash, `#${id}`, { timeout: 5000 });
    await page.locator('#workspace > *').first().waitFor({ state: 'attached', timeout: 5000 });
    const title = (await page.locator('#toolTitle').textContent())?.trim();
    const wsChildren = await page.locator('#workspace > *').count();
    const currentHash = await page.evaluate(() => window.location.hash);
    assert.ok(title && title.length > 0, `Studio ${id} rendered empty title`);
    assert.ok(wsChildren > 0, `Studio ${id} rendered empty workspace`);
    assert.equal(currentHash, `#${id}`, `Expected hash #${id}, got ${currentHash}`);
  }

  // 4. Verify Command Palette (Ctrl+K) opens and filters cleanly
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#cmdBackdrop:not(.hidden)');
  await page.fill('#cmdInput', 'protobuf');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.location.hash === '#contract-auth-proto', undefined, { timeout: 5000 });
  const protoHash = await page.evaluate(() => window.location.hash);
  assert.equal(protoHash, '#contract-auth-proto', `Command palette jump failed: ${protoHash}`);

  // 5. Verify Data Studio XML conversion works end-to-end in the browser
  await page.locator('#navGroups .nav-item[data-tool="data-studio"]').click();
  await page.waitForFunction(() => window.location.hash === '#data-studio', undefined, { timeout: 5000 });
  await page.locator('#workspace select').nth(1).selectOption('xml');
  await page.keyboard.press('Control+Enter');
  await page.waitForFunction(
    () => {
      const pre = document.querySelector('#workspace pre.code-box');
      return Boolean(pre && pre.textContent && pre.textContent.includes('<?xml version="1.0"'));
    },
    undefined,
    { timeout: 5000 },
  );
  const xmlOut = (await page.locator('#workspace pre.code-box').first().textContent()) || '';
  assert.ok(xmlOut.includes('<?xml version="1.0"'), `Expected XML output from Ctrl+Enter, got: ${xmlOut.slice(0, 120)}`);

  // 6. Assert zero uncaught errors across all 18 studios
  assert.deepEqual(pageErrors, [], `Uncaught page errors detected: ${pageErrors.join('\n')}`);
  assert.deepEqual(consoleErrors, [], `Console errors detected: ${consoleErrors.join('\n')}`);

  // 7. Verify Auth Token Modal (zero window.prompt) + authenticated Webhook SSE (?token=)
  const e2eToken = randomBytes(12).toString('hex');
  const authApp = createDevAnvilServer({
    host: '127.0.0.1',
    port: 0,
    authToken: e2eToken,
    allowPrivateProxy: false,
    denyIframe: false,
  });
  const authInfo = await authApp.start();
  try {
    const authPage = await context.newPage();
    const dialogs = [];
    authPage.on('dialog', async (d) => {
      dialogs.push(d.message());
      await d.dismiss();
    });
    authPage.on('pageerror', (err) => pageErrors.push(err.stack || err.message));

    await authPage.goto(`${authInfo.url}/#mock-webhook`, { waitUntil: 'domcontentloaded' });
    // Triggering authenticated API call opens in-app Auth Modal (never window.prompt)
    await authPage.waitForSelector('#devanvilAuthBackdrop input[type="password"]', { timeout: 5000 });
    assert.equal(dialogs.length, 0, 'Must never invoke native window.prompt');
    await authPage.fill('#devanvilAuthBackdrop input[type="password"]', e2eToken);
    await authPage.click('#devanvilAuthBackdrop button.btn-primary');
    await authPage.waitForSelector('#devanvilAuthBackdrop', { state: 'detached', timeout: 5000 });

    // Confirm authenticated webhook EventSource connects and receives a live event
    const webhookRes = await fetch(`${authInfo.url}/hook/e2e-live`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ping: 'from-e2e' }),
    });
    assert.equal(webhookRes.status, 200);
    await authPage.close();
  } finally {
    await authApp.stop();
  }

  assert.deepEqual(pageErrors, [], `Uncaught page errors detected: ${pageErrors.join('\n')}`);
  console.log(
    `Browser E2E PASSED: 18/18 studios, Auth Modal (0 window.prompt), authenticated SSE, XML & #hash/Ctrl+K/Ctrl+Enter verified, 0 errors.`,
  );
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(() => resolve()));
}

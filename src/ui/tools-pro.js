(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool, openInApiStudio } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 11. OpenAPI 3.x / Swagger -> Instant Live Mock Server Studio
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'openapi-mock',
    group: 'Network & API',
    name: 'OpenAPI -> Mock',
    icon: '📜',
    subtitle: 'Paste OpenAPI 3.x / Swagger (YAML or JSON) -> 1-click spin up live /mock/* endpoints',
    keywords: ['openapi', 'swagger', 'spec', 'yaml', 'mock', 'generate', 'rest', 'schema'],
    render(root) {
      const sampleSpec = `openapi: 3.0.3
info:
  title: Acme Cloud Billing API
  version: 2.1.0
servers:
  - url: https://api.acme.example/v2
paths:
  /customers/{customerId}:
    get:
      summary: Fetch customer profile
      tags: [Customers]
      responses:
        "200":
          description: Customer found
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Customer"
  /invoices:
    post:
      summary: Create draft invoice
      tags: [Billing]
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                customerId:
                  type: string
                  example: cus_019374f1
                amountCents:
                  type: integer
                  example: 4900
                currency:
                  type: string
                  enum: [USD, EUR, GBP]
      responses:
        "201":
          description: Invoice created
          content:
            application/json:
              schema:
                type: object
                properties:
                  id:
                    type: string
                    format: uuid
                  status:
                    type: string
                    enum: [draft, open, paid]
                  createdAt:
                    type: string
                    format: date-time
components:
  schemas:
    Customer:
      type: object
      properties:
        customerId:
          type: string
          example: cus_019374f1
        name:
          type: string
          example: Ada Lovelace
        email:
          type: string
          format: email
        plan:
          type: string
          enum: [pro, enterprise]
        active:
          type: boolean
`;

      const specInput = h('textarea', { rows: 16, value: sampleSpec });
      const replaceChk = h('input', { type: 'checkbox' });
      const summaryRow = h('div', { class: 'row' });
      const endpointsList = h('div', { class: 'stack' });
      const detailPre = h('pre', { class: 'code-box' }, 'Parse an OpenAPI spec to preview synthesized mocks & cURL snippets.');

      function renderSpec(parsed) {
        summaryRow.textContent = '';
        summaryRow.appendChild(h('span', { class: 'badge badge-ok' }, `${parsed.title} v${parsed.version}`));
        summaryRow.appendChild(h('span', { class: 'badge badge-info' }, `OpenAPI ${parsed.specVersion}`));
        summaryRow.appendChild(h('span', { class: 'badge badge-subtle' }, `${parsed.endpointCount} operation(s)`));

        endpointsList.textContent = '';
        for (const ep of parsed.endpoints) {
          const sampleMockUrl = `/mock${ep.mockPath.replace(/:([a-zA-Z0-9_]+)/g, 'cus_42')}`;
          const item = h(
            'div',
            { class: 'list-item' },
            h(
              'div',
              { class: 'row-between' },
              h(
                'div',
                { class: 'row' },
                h('span', { class: 'badge badge-info' }, ep.method),
                h('span', { class: 'mono', style: { fontWeight: '600' } }, ep.openApiPath),
                h('span', { class: 'badge badge-ok' }, String(ep.responseStatus)),
              ),
              h(
                'div',
                { class: 'row' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-xs',
                    onClick: () => {
                      detailPre.textContent = [
                        `Endpoint: ${ep.method} ${ep.openApiPath}`,
                        `Mock URL: ${window.location.origin}/mock${ep.mockPath}`,
                        `Status:   ${ep.responseStatus}`,
                        '',
                        '--- Synthesized Mock Response ---',
                        JSON.stringify(ep.sampleResponse, null, 2),
                        '',
                        '--- Generated cURL ---',
                        ep.curlExample,
                      ].join('\n');
                    },
                  },
                  'Inspect',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    onClick: () =>
                      openInApiStudio({
                        method: ep.method,
                        url: `${window.location.origin}${sampleMockUrl}`,
                        headers: ep.sampleRequestBody ? { 'Content-Type': 'application/json' } : { Accept: 'application/json' },
                        body: ep.sampleRequestBody ? JSON.stringify(ep.sampleRequestBody, null, 2) : '',
                      }),
                  },
                  'Open in API Studio',
                ),
              ),
            ),
            h('div', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, ep.summary),
          );
          endpointsList.appendChild(item);
        }
        if (parsed.endpoints[0]) {
          const first = parsed.endpoints[0];
          detailPre.textContent = JSON.stringify(first.sampleResponse, null, 2);
        }
      }

      async function doParse() {
        try {
          const parsed = await api('/api/openapi/parse', { body: { spec: specInput.value } });
          renderSpec(parsed);
          toast(`Parsed ${parsed.endpointCount} OpenAPI endpoint(s)`, 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      async function doMountAll() {
        try {
          const res = await api('/api/openapi/mount', { body: { spec: specInput.value, replace: replaceChk.checked } });
          renderSpec(res.spec);
          toast(`Mounted ${res.mountedCount} live mock endpoint(s) at /mock/*`, 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const layout = h(
        'div',
        { class: 'grid-2' },
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('h2', { class: 'card-title' }, 'OpenAPI 3.x / Swagger Spec (YAML or JSON)'),
            h(
              'div',
              { class: 'row' },
              h('label', { class: 'row', style: { fontSize: '12px' } }, replaceChk, 'Replace existing mocks'),
              h('button', { type: 'button', class: 'btn btn-sm', onClick: doParse }, 'Parse Spec'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: doMountAll }, 'Mount All -> Live Mock'),
            ),
          ),
          specInput,
        ),
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Synthesized Endpoints'), summaryRow, endpointsList),
          h(
            'div',
            { class: 'card' },
            h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Response Schema & cURL Preview'), h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(detailPre.textContent) }, 'Copy')),
            detailPre,
          ),
        ),
      );

      root.appendChild(layout);
      void doParse();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 12. Secret & Leak Scanner + .env Validator Studio
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'secret-scanner',
    group: 'Security & Identity',
    name: 'Secret & .env Guard',
    icon: '🛡',
    subtitle: '100% offline leaked-key detector (18 providers + entropy), 1-click redactor & .env diff',
    keywords: ['secret', 'leak', 'redaction', 'scanner', 'env', 'api key', 'token', 'security', 'audit'],
    render(root) {
      const sampleText = [
        '# Sample config snippet — safe synthetic values assembled for demo',
        // devanvil-ignore-next-line (intentional synthetic demo fixture for Secret Guard UI)
        'DATABASE_URL=postgres://admin:SuperSecretPass99@db.internal:5432/prod',
        `AWS_ACCESS_KEY_ID=${['AKIA', 'IOSFODNN7EXAMPLE'].join('')}`,
        `STRIPE_SECRET=${['sk', 'live', '51DemoFixtureExample0000000000'].join('_')}`,
        'APP_ENV=production',
      ].join('\n');

      const scanIn = h('textarea', { rows: 9, value: sampleText });
      const entropyChk = h('input', { type: 'checkbox', checked: true });
      const scanBadges = h('div', { class: 'row' });
      const findingsList = h('div', { class: 'stack' });
      const redactedOut = h('pre', { class: 'code-box' }, '');

      async function runScan() {
        try {
          const res = await api('/api/secrets/scan', {
            body: { input: scanIn.value, checkHighEntropy: entropyChk.checked },
          });
          scanBadges.textContent = '';
          if (res.clean) {
            scanBadges.appendChild(h('span', { class: 'badge badge-ok' }, 'CLEAN — 0 leaks detected'));
          } else {
            scanBadges.appendChild(h('span', { class: 'badge badge-err' }, `${res.totalFindings} leak(s) detected`));
            if (res.summary.critical) scanBadges.appendChild(h('span', { class: 'badge badge-err' }, `${res.summary.critical} critical`));
            if (res.summary.high) scanBadges.appendChild(h('span', { class: 'badge badge-warn' }, `${res.summary.high} high`));
            if (res.summary.medium) scanBadges.appendChild(h('span', { class: 'badge badge-info' }, `${res.summary.medium} medium`));
          }

          findingsList.textContent = '';
          if (res.clean) {
            findingsList.appendChild(h('div', { class: 'finding pass' }, 'No API keys, private keys, database passwords, or high-entropy secrets found.'));
          } else {
            for (const f of res.findings) {
              const sevClass = f.severity === 'critical' ? 'critical' : f.severity === 'high' ? 'warning' : 'info';
              findingsList.appendChild(
                h(
                  'div',
                  { class: `finding ${sevClass}` },
                  h('span', { class: 'mono', style: { fontWeight: '700' } }, `L${f.line}:${f.column}`),
                  h('span', { class: 'badge badge-subtle' }, f.ruleId),
                  h('span', {}, `${f.name} (${f.masked} · H=${f.entropy})`),
                ),
              );
            }
          }
          redactedOut.textContent = res.redactedText;
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // .env validator & diff against .env.example
      const envTarget = h('textarea', { rows: 6, value: 'PORT=4321\nNODE_ENV=production\nAPP_NAME=My Local App\nPORT=8080' });
      const envExample = h('textarea', { rows: 6, value: 'PORT=4321\nNODE_ENV=development\nJWT_SECRET=changeme\nDATABASE_URL=postgres://localhost/app' });
      const envResult = h('div', { class: 'stack' });

      async function runEnvCheck() {
        try {
          const res = await api('/api/secrets/env', { body: { env: envTarget.value, example: envExample.value } });
          envResult.textContent = '';
          envResult.appendChild(
            h(
              'div',
              { class: 'row' },
              h('span', { class: 'badge badge-subtle' }, `${res.valuesCount} keys`),
              h('span', { class: `badge ${res.missingFromTarget.length ? 'badge-err' : 'badge-ok'}` }, `${res.missingFromTarget.length} missing vs .env.example`),
              h('span', { class: 'badge badge-info' }, `${res.extraInTarget.length} extra`),
            ),
          );
          if (!res.issues.length) {
            envResult.appendChild(h('div', { class: 'finding pass' }, '.env matches schema with zero syntax issues!'));
          } else {
            for (const iss of res.issues) {
              const cls = iss.severity === 'error' ? 'critical' : iss.severity === 'warning' ? 'warning' : 'info';
              envResult.appendChild(h('div', { class: `finding ${cls}` }, `${iss.line ? `L${iss.line}: ` : ''}${iss.message}`));
            }
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const layout = h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Paste Code, Logs, Diff or Config'),
              h(
                'div',
                { class: 'row' },
                h('label', { class: 'row', style: { fontSize: '12px' } }, entropyChk, 'Entropy scan'),
                h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: runScan }, 'Scan & Redact'),
              ),
            ),
            scanIn,
            scanBadges,
            findingsList,
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Redacted Output (Safe to Share / Paste to LLMs)'),
              h('button', { type: 'button', class: 'btn btn-primary btn-xs', onClick: () => copyText(redactedOut.textContent, 'Copied redacted text!') }, 'Copy Safe Output'),
            ),
            redactedOut,
          ),
        ),
        h(
          'div',
          { class: 'card' },
          h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, '.env Validator & .env.example Drift Checker'), h('button', { type: 'button', class: 'btn btn-sm', onClick: runEnvCheck }, 'Validate .env')),
          h('div', { class: 'grid-2' }, h('div', {}, h('label', { class: 'field-label' }, '.env'), envTarget), h('div', {}, h('label', { class: 'field-label' }, '.env.example (optional)'), envExample)),
          envResult,
        ),
      );

      root.appendChild(layout);
      void runScan();
      void runEnvCheck();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 13. LLM Token, Cost & Context Budget Studio
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'llm-tokens',
    group: 'Data & Code',
    name: 'LLM Token Studio',
    icon: '🧠',
    subtitle: 'Offline BPE token counter, multi-model cost & context budget estimator + context compactor',
    keywords: ['llm', 'token', 'ai', 'prompt', 'claude', 'gpt', 'gemini', 'cost', 'context', 'compact'],
    render(root) {
      const promptIn = h('textarea', {
        rows: 10,
        value: `// System prompt + code context sample\nexport async function verifySession(token: string) {\n    // Validate token signature & expiry locally\n    const res = await fetch('/api/jwt/verify', {\n        method: 'POST',\n        body: JSON.stringify({ token }),\n    });\n\n\n    return res.json();\n}`,
      });
      const stripCommentsChk = h('input', { type: 'checkbox', checked: true });
      const minifyJsonChk = h('input', { type: 'checkbox' });
      const statsGrid = h('div', { class: 'kv-grid' });
      const modelsBox = h('div', { class: 'stack' });
      const compactOut = h('pre', { class: 'code-box' }, '');
      const savingsBadge = h('span', { class: 'badge badge-subtle' }, '—');

      async function analyze() {
        try {
          const res = await api('/api/llm/analyze', { body: { input: promptIn.value } });
          statsGrid.textContent = '';
          const tiles = [
            ['Est. Tokens (Base)', res.estimatedBaseTokens.toLocaleString()],
            ['Characters', res.characters.toLocaleString()],
            ['UTF-8 Bytes', res.bytes.toLocaleString()],
            ['Words / Lines', `${res.words} / ${res.lines}`],
            ['Content Density', res.codeDensity],
          ];
          for (const [k, v] of tiles) {
            statsGrid.appendChild(h('div', { class: 'stat-tile' }, h('div', { class: 'stat-label' }, k), h('div', { class: 'stat-val' }, v)));
          }

          modelsBox.textContent = '';
          for (const m of res.models) {
            const pct = Math.min(100, Math.max(0.5, m.contextUsagePct));
            modelsBox.appendChild(
              h(
                'div',
                { class: 'list-item' },
                h(
                  'div',
                  { class: 'row-between' },
                  h('div', { class: 'row' }, h('strong', {}, m.model), h('span', { class: 'badge badge-subtle' }, m.provider)),
                  h(
                    'div',
                    { class: 'row' },
                    h('span', { class: 'badge badge-info' }, `~${m.estimatedTokens.toLocaleString()} tok`),
                    h('span', { class: 'badge badge-ok' }, `$${m.inputCostPer1KCallsUsd.toFixed(4)} / 1k calls`),
                  ),
                ),
                h(
                  'div',
                  { class: 'meter-track' },
                  h('div', { class: 'meter-fill', style: { width: `${pct}%` } }),
                ),
                h('div', { style: { fontSize: '11px', color: 'var(--text-dim)' } }, `${m.contextUsagePct}% of ${(m.contextWindow / 1000).toLocaleString()}k context window`),
              ),
            );
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      async function compact() {
        try {
          const res = await api('/api/llm/compact', {
            body: { input: promptIn.value, stripLineComments: stripCommentsChk.checked, minifyJson: minifyJsonChk.checked },
          });
          compactOut.textContent = res.compacted;
          savingsBadge.textContent = `Saved ${res.tokensSaved} tokens (${res.savingsPct}%)`;
          savingsBadge.className = `badge ${res.tokensSaved > 0 ? 'badge-ok' : 'badge-subtle'}`;
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const layout = h(
        'div',
        { class: 'grid-2' },
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Prompt / Code Input'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => { void analyze(); void compact(); } }, 'Analyze & Compact'),
            ),
            promptIn,
            statsGrid,
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Context Compactor'),
              h('div', { class: 'row' }, savingsBadge, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(compactOut.textContent, 'Copied compacted context') }, 'Copy')),
            ),
            h(
              'div',
              { class: 'row' },
              h('label', { class: 'row', style: { fontSize: '12px' } }, stripCommentsChk, 'Strip // comment lines'),
              h('label', { class: 'row', style: { fontSize: '12px' } }, minifyJsonChk, 'Minify pure JSON'),
              h('button', { type: 'button', class: 'btn btn-sm', onClick: compact }, 'Compact'),
            ),
            compactOut,
          ),
        ),
        h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Model Token & Cost Breakdown'), modelsBox),
      );

      root.appendChild(layout);
      void analyze();
      void compact();
    },
  });
})();

(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool, openInApiStudio } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 14. Workspaces, Importers (Postman/HAR/.http) & AI Agent MCP Config
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'workspaces-mcp',
    group: 'Network & API',
    name: 'Workspaces, Import & MCP',
    icon: '📦',
    subtitle: 'Git-native Collections & Environments, Postman/HAR/.http Importer & AI Agent MCP Server',
    keywords: ['workspace', 'collection', 'environment', 'postman', 'har', 'http', 'mcp', 'claude', 'cursor', 'import', 'export'],
    render(root) {
      let activeTab = 'workspace';
      const tabBar = h('div', { class: 'tabs' });
      const paneWorkspace = h('div', { class: 'stack' });
      const paneImport = h('div', { class: 'stack' });
      const paneMcp = h('div', { class: 'stack' });

      // ─── Tab 1: Git-Native Workspaces, Environments & Collections ─────────
      const persistBadge = h('span', { class: 'badge badge-subtle' }, 'Checking…');
      const secretAuditBox = h('div', { class: 'stack' });
      const runOutputBox = h('pre', { class: 'code-box', style: { display: 'none' } }, '');
      const envListEl = h('div', { class: 'stack' });
      const colListEl = h('div', { class: 'stack' });

      const envNameIn = h('input', { type: 'text', placeholder: 'Environment name (e.g. Production)' });
      const envVarsIn = h('textarea', {
        rows: 4,
        value: 'BASE_URL=https://api.example.com\nAPI_TOKEN={{env.API_TOKEN}}',
        placeholder: 'KEY=VALUE (tip: use {{env.MY_SECRET}} so secrets stay out of Git!)',
      });
      const importWsArea = h('textarea', {
        rows: 4,
        placeholder: 'Paste exported devanvil.json or encrypted .anvil bundle here…',
      });
      const encPassIn = h('input', { type: 'password', placeholder: 'Passphrase (min 6 chars) for AES-256-GCM .anvil bundle' });

      function parseKvLines(text) {
        const out = {};
        for (const line of text.split(/\r?\n/)) {
          const idx = line.indexOf('=');
          if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
        return out;
      }

      async function refreshWorkspace() {
        try {
          const data = await api('/api/workspace');
          const ws = data.workspace;
          persistBadge.textContent = data.persistent
            ? `Git-Native Persistence: ${data.filePath}${data.localOverridesPath ? ' (+ .local overrides)' : ''}`
            : 'In-Memory Mode (pass --workspace ./devanvil.json to auto-save)';
          persistBadge.className = `badge ${data.persistent ? 'badge-ok' : 'badge-info'}`;

          // Surface Workspace Secret Audit warnings (prevent accidental secret commits!)
          secretAuditBox.textContent = '';
          const warns = data.secretWarnings || [];
          if (warns.length > 0) {
            for (const w of warns) {
              secretAuditBox.appendChild(
                h(
                  'div',
                  { class: 'finding fail' },
                  h('strong', {}, `Secret Warning (${w.location}): `),
                  `${w.ruleName} [${w.masked}] — ${w.recommendation}`,
                ),
              );
            }
          } else {
            secretAuditBox.appendChild(
              h('div', { class: 'finding pass' }, 'Workspace Secret Guard: 0 plaintext credentials detected. Tip: reference secrets safely via {{env.VAR_NAME}} or devanvil.local.json.'),
            );
          }

          envListEl.textContent = '';
          for (const env of ws.environments || []) {
            const isActive = env.id === ws.activeEnvironmentId;
            const varsText = Object.entries(env.variables || {})
              .map(([k, v]) => `${k}=${v}`)
              .join(' · ');
            envListEl.appendChild(
              h(
                'div',
                { class: 'list-item' },
                h(
                  'div',
                  { class: 'row-between' },
                  h(
                    'div',
                    { class: 'row' },
                    h('strong', {}, env.name),
                    isActive ? h('span', { class: 'badge badge-ok' }, 'ACTIVE') : null,
                  ),
                  h(
                    'div',
                    { class: 'row' },
                    !isActive
                      ? h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-xs btn-primary',
                            onClick: async () => {
                              try {
                                await api('/api/workspace/environments/active', { body: { id: env.id } });
                                toast(`Switched active environment -> ${env.name}`, 'ok');
                                await refreshWorkspace();
                              } catch (err) {
                                toast(err.message, 'err');
                              }
                            },
                          },
                          'Set Active',
                        )
                      : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-xs',
                        onClick: () => {
                          envNameIn.value = env.name;
                          envVarsIn.value = Object.entries(env.variables || {})
                            .map(([k, v]) => `${k}=${v}`)
                            .join('\n');
                          envNameIn.dataset.editId = env.id;
                          toast(`Loaded "${env.name}" for editing`, 'ok');
                        },
                      },
                      'Edit',
                    ),
                    ws.environments.length > 1
                      ? h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-xs btn-ghost',
                            onClick: async () => {
                              try {
                                await api(`/api/workspace/environments/${encodeURIComponent(env.id)}`, { method: 'DELETE' });
                                toast(`Deleted environment "${env.name}"`, 'ok');
                                await refreshWorkspace();
                              } catch (err) {
                                toast(err.message, 'err');
                              }
                            },
                          },
                          'Delete',
                        )
                      : null,
                  ),
                ),
                h('div', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, varsText || '(no variables)'),
              ),
            );
          }

          colListEl.textContent = '';
          if (!ws.collections || !ws.collections.length) {
            colListEl.appendChild(h('div', { class: 'finding info' }, 'No collections yet — import Postman/HAR/.http or save requests from API Studio.'));
          } else {
            for (const col of ws.collections) {
              const reqRows = h('div', { class: 'stack' });
              for (const req of col.requests || []) {
                const aCount = (req.assertions || []).length;
                const eCount = (req.extract || []).length;
                const editorPanel = h('div', { class: 'stack', style: { display: 'none', marginTop: '6px', padding: '8px', background: 'var(--bg-input)', borderRadius: '6px', border: '1px solid var(--border)' } });

                // Visual Assertions & Request Chaining (extract) Builder
                const assertionsState = (req.assertions || []).map((x) => ({ ...x }));
                const extractState = (req.extract || []).map((x) => ({ ...x }));
                const assertionsWrap = h('div', { class: 'stack' });
                const extractWrap = h('div', { class: 'stack' });

                function renderAssertionsEditor() {
                  assertionsWrap.textContent = '';
                  if (!assertionsState.length) {
                    assertionsWrap.appendChild(h('div', { style: { fontSize: '11.5px', color: 'var(--text-dim)' } }, 'No assertions yet (defaults to HTTP 2xx).'));
                  }
                  assertionsState.forEach((a, idx) => {
                    const typeSel = h(
                      'select',
                      { style: { width: '135px' } },
                      ['status', 'jsonPathEquals', 'bodyContains', 'headerContains', 'maxLatencyMs'].map((t) =>
                        h('option', { value: t, selected: a.type === t }, t),
                      ),
                    );
                    const targetIn = h('input', { type: 'text', value: a.target || '', placeholder: 'target (e.g. $.user / content-type)', style: { width: '170px' } });
                    const expIn = h('input', { type: 'text', value: a.expected !== undefined ? String(a.expected) : '', placeholder: 'expected value (e.g. 200 / true)', style: { flex: '1' } });
                    typeSel.addEventListener('change', () => { a.type = typeSel.value; });
                    targetIn.addEventListener('input', () => { a.target = targetIn.value || undefined; });
                    expIn.addEventListener('input', () => {
                      const v = expIn.value.trim();
                      if (a.type === 'status' || a.type === 'maxLatencyMs') a.expected = Number(v) || 0;
                      else if (v === 'true') a.expected = true;
                      else if (v === 'false') a.expected = false;
                      else if (v !== '' && !Number.isNaN(Number(v)) && a.type === 'jsonPathEquals') a.expected = Number(v);
                      else a.expected = expIn.value;
                    });
                    assertionsWrap.appendChild(
                      h(
                        'div',
                        { class: 'row' },
                        typeSel,
                        targetIn,
                        expIn,
                        h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onClick: () => { assertionsState.splice(idx, 1); renderAssertionsEditor(); } }, 'x'),
                      ),
                    );
                  });
                }

                function renderExtractEditor() {
                  extractWrap.textContent = '';
                  if (!extractState.length) {
                    extractWrap.appendChild(h('div', { style: { fontSize: '11.5px', color: 'var(--text-dim)' } }, 'No chained variables extracted yet (e.g. TOKEN from $.accessToken).'));
                  }
                  extractState.forEach((ex, idx) => {
                    const varIn = h('input', { type: 'text', value: ex.variable || '', placeholder: 'VAR_NAME (e.g. TOKEN)', style: { width: '130px' } });
                    const srcSel = h(
                      'select',
                      { style: { width: '110px' } },
                      ['jsonPath', 'header'].map((s) => h('option', { value: s, selected: ex.source === s }, s)),
                    );
                    const exprIn = h('input', { type: 'text', value: ex.expression || '', placeholder: '$.accessToken or x-session-id', style: { flex: '1' } });
                    varIn.addEventListener('input', () => { ex.variable = varIn.value.trim(); });
                    srcSel.addEventListener('change', () => { ex.source = srcSel.value; });
                    exprIn.addEventListener('input', () => { ex.expression = exprIn.value.trim(); });
                    extractWrap.appendChild(
                      h(
                        'div',
                        { class: 'row' },
                        varIn,
                        srcSel,
                        exprIn,
                        h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onClick: () => { extractState.splice(idx, 1); renderExtractEditor(); } }, 'x'),
                      ),
                    );
                  });
                }

                renderAssertionsEditor();
                renderExtractEditor();

                editorPanel.appendChild(
                  h(
                    'div',
                    { class: 'row-between' },
                    h('strong', { style: { fontSize: '12px' } }, 'Assertions (Test Rules)'),
                    h('button', { type: 'button', class: 'btn btn-xs', onClick: () => { assertionsState.push({ type: 'status', expected: 200 }); renderAssertionsEditor(); } }, '+ Assertion'),
                  ),
                );
                editorPanel.appendChild(assertionsWrap);
                editorPanel.appendChild(
                  h(
                    'div',
                    { class: 'row-between' },
                    h('strong', { style: { fontSize: '12px' } }, 'Request Chaining (Extract -> {{VAR}} for next requests)'),
                    h('button', { type: 'button', class: 'btn btn-xs', onClick: () => { extractState.push({ variable: 'TOKEN', source: 'jsonPath', expression: '$.token' }); renderExtractEditor(); } }, '+ Extract Var'),
                  ),
                );
                editorPanel.appendChild(extractWrap);
                editorPanel.appendChild(
                  h(
                    'div',
                    { class: 'row' },
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-xs btn-primary',
                        onClick: async () => {
                          try {
                            await api(`/api/workspace/collections/${encodeURIComponent(col.id)}/requests/${encodeURIComponent(req.id)}`, {
                              method: 'PUT',
                              body: {
                                assertions: assertionsState.filter((a) => a.type),
                                extract: extractState.filter((e) => e.variable && e.expression),
                              },
                            });
                            toast(`Saved rules & chaining for "${req.name}"`, 'ok');
                            await refreshWorkspace();
                          } catch (err) {
                            toast(err.message, 'err');
                          }
                        },
                      },
                      'Save Rules & Chaining',
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-xs btn-ghost',
                        onClick: async () => {
                          try {
                            await api(`/api/workspace/collections/${encodeURIComponent(col.id)}/requests/${encodeURIComponent(req.id)}`, { method: 'DELETE' });
                            toast(`Deleted request "${req.name}"`, 'ok');
                            await refreshWorkspace();
                          } catch (err) {
                            toast(err.message, 'err');
                          }
                        },
                      },
                      'Delete Request',
                    ),
                  ),
                );

                reqRows.appendChild(
                  h(
                    'div',
                    { class: 'stack', style: { padding: '6px 8px', background: 'var(--bg-card)', borderRadius: '6px', border: '1px solid var(--border)' } },
                    h(
                      'div',
                      { class: 'row-between' },
                      h(
                        'div',
                        { class: 'row' },
                        h('span', { class: 'badge badge-info' }, req.method),
                        h('strong', { style: { fontSize: '12.5px' } }, req.name),
                        h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-dim)' } }, req.url),
                        aCount ? h('span', { class: 'badge badge-ok' }, `${aCount} assert`) : null,
                        eCount ? h('span', { class: 'badge badge-warn' }, `${eCount} chain`) : null,
                      ),
                      h(
                        'div',
                        { class: 'row' },
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-xs btn-ghost',
                            onClick: () => {
                              editorPanel.style.display = editorPanel.style.display === 'none' ? '' : 'none';
                            },
                          },
                          'Rules / Chain',
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-xs btn-primary',
                            onClick: () => openInApiStudio({ method: req.method, url: req.url, headers: req.headers || {}, body: req.body || '' }),
                          },
                          'Open ->',
                        ),
                      ),
                    ),
                    editorPanel,
                  ),
                );
              }
              colListEl.appendChild(
                h(
                  'div',
                  { class: 'list-item' },
                  h(
                    'div',
                    { class: 'row-between' },
                    h('div', { class: 'row' }, h('strong', {}, col.name), h('span', { class: 'badge badge-subtle' }, `${(col.requests || []).length} request(s)`)),
                    h(
                      'div',
                      { class: 'row' },
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-xs btn-primary',
                          onClick: async () => {
                            try {
                              const res = await api('/api/workspace/run', { body: { collectionId: col.id, includeJunit: true } });
                              const rep = res.report;
                              runOutputBox.style.display = '';
                              runOutputBox.textContent = JSON.stringify(rep, null, 2);
                              runOutputBox.dataset.junit = res.junitXml || '';
                              toast(`Collection "${col.name}": ${rep.passedRequests}/${rep.totalRequests} passed (${rep.totalDurationMs}ms)`, rep.passed ? 'ok' : 'err');
                            } catch (err) {
                              toast(err.message, 'err');
                            }
                          },
                        },
                        'Run Tests',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-xs btn-ghost',
                          onClick: () => {
                            if (runOutputBox.dataset.junit) copyText(runOutputBox.dataset.junit, 'Copied JUnit XML report!');
                            else toast('Run collection tests first to generate JUnit XML', 'err');
                          },
                        },
                        'Copy JUnit',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-xs btn-ghost',
                          onClick: async () => {
                            try {
                              await api(`/api/workspace/collections/${encodeURIComponent(col.id)}`, { method: 'DELETE' });
                              toast(`Deleted collection "${col.name}"`, 'ok');
                              await refreshWorkspace();
                            } catch (err) {
                              toast(err.message, 'err');
                            }
                          },
                        },
                        'Delete',
                      ),
                    ),
                  ),
                  reqRows,
                ),
              );
            }
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      paneWorkspace.appendChild(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('div', { class: 'row' }, h('h2', { class: 'card-title' }, 'Workspace Status'), persistBadge),
            h(
              'div',
              { class: 'row' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  onClick: async () => {
                    try {
                      const data = await api('/api/workspace');
                      await copyText(JSON.stringify(data.workspace, null, 2), 'Exported devanvil.json to clipboard');
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Export devanvil.json',
              ),
              h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: refreshWorkspace }, 'Refresh'),
            ),
          ),
          secretAuditBox,
        ),
      );

      paneWorkspace.appendChild(
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Environments ({{VAR}} Interpolation)'),
            envListEl,
            h('label', { class: 'field-label' }, 'Add / Update Environment'),
            envNameIn,
            envVarsIn,
            h(
              'div',
              { class: 'row' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: async () => {
                    try {
                      await api('/api/workspace/environments', {
                        body: {
                          id: envNameIn.dataset.editId || undefined,
                          name: envNameIn.value,
                          variables: parseKvLines(envVarsIn.value),
                        },
                      });
                      delete envNameIn.dataset.editId;
                      envNameIn.value = '';
                      toast('Saved environment', 'ok');
                      await refreshWorkspace();
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Save Environment',
              ),
            ),
          ),
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Saved API Collections'),
            colListEl,
            runOutputBox,
            h('label', { class: 'field-label' }, 'Restore devanvil.json or Encrypted .anvil Bundle'),
            importWsArea,
            encPassIn,
            h(
              'div',
              { class: 'row' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  onClick: async () => {
                    try {
                      await api('/api/workspace/import', { body: { json: importWsArea.value, replaceMocks: false } });
                      importWsArea.value = '';
                      toast('Workspace restored cleanly!', 'ok');
                      await refreshWorkspace();
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Import Plain JSON',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  onClick: async () => {
                    try {
                      const res = await api('/api/workspace/export-encrypted', { body: { passphrase: encPassIn.value } });
                      await copyText(JSON.stringify(res.bundle, null, 2), 'Copied AES-256-GCM encrypted .anvil bundle!');
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Export Encrypted .anvil',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm btn-primary',
                  onClick: async () => {
                    try {
                      await api('/api/workspace/import-encrypted', { body: { bundle: importWsArea.value, passphrase: encPassIn.value } });
                      importWsArea.value = '';
                      toast('Decrypted & restored .anvil workspace!', 'ok');
                      await refreshWorkspace();
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Decrypt & Import .anvil',
              ),
            ),
          ),
        ),
      );

      // ─── Tab 2: Postman v2.1 / HAR 1.2 / .http Importer ───────────────────
      const samplePostman = JSON.stringify(
        {
          info: { name: 'Sample Acme API (Postman v2.1)', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
          item: [
            {
              name: 'Get User Profile',
              request: {
                method: 'GET',
                header: [{ key: 'Accept', value: 'application/json' }],
                url: { raw: '{{BASE_URL}}/mock/users/42' },
              },
              response: [{ name: '200 OK', code: 200, body: '{"id":42,"name":"Ada Lovelace","role":"admin"}' }],
            },
          ],
        },
        null,
        2,
      );

      const impFormatSel = h(
        'select',
        { style: { width: '175px' } },
        [
          ['auto', 'Auto-Detect Format'],
          ['postman', 'Postman v2.1 JSON'],
          ['har', 'Browser HAR 1.2'],
          ['http', '.http / .rest File'],
        ].map(([v, l]) => h('option', { value: v }, l)),
      );
      const mountMocksChk = h('input', { type: 'checkbox', checked: true });
      const impInput = h('textarea', { rows: 13, value: samplePostman });
      const impResult = h('pre', { class: 'code-box' }, 'Paste Postman v2.1 JSON, browser DevTools HAR export, or VS Code .http file and click Import.');

      paneImport.appendChild(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h(
              'div',
              { class: 'row' },
              impFormatSel,
              h('label', { class: 'row', style: { fontSize: '12px' } }, mountMocksChk, 'Also mount captured HAR/Postman responses -> Live /mock/*'),
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                onClick: async () => {
                  try {
                    const res = await api('/api/import/collection', {
                      body: { input: impInput.value, format: impFormatSel.value, mountMocks: mountMocksChk.checked },
                    });
                    impResult.textContent = JSON.stringify(
                      {
                        detectedFormat: res.format,
                        collectionName: res.collection.name,
                        importedRequests: res.importedRequestsCount,
                        mountedLiveMocks: res.mountedMocksCount,
                        warnings: res.warnings,
                      },
                      null,
                      2,
                    );
                    toast(`Imported ${res.importedRequestsCount} request(s) & ${res.mountedMocksCount} live mock(s)!`, 'ok');
                    await refreshWorkspace();
                  } catch (err) {
                    toast(err.message, 'err');
                  }
                },
              },
              'Import Collection',
            ),
          ),
          h('div', { class: 'grid-2' }, impInput, impResult),
        ),
      );

      // ─── Tab 3: AI Agent MCP Server Setup (Claude Code / Cursor / Windsurf) ──
      const mcpJsonConfig = JSON.stringify(
        {
          mcpServers: {
            devanvil: {
              command: 'devanvil',
              args: ['mcp'],
            },
          },
        },
        null,
        2,
      );
      const claudeCliCmd = 'claude mcp add devanvil -- devanvil mcp';

      const mcpToolsList = [
        ['devanvil_scan_secrets', 'Scan code/diffs/logs offline & return redacted text'],
        ['devanvil_scan_directory', 'Recursive repo scan (.gitignore-aware) + SARIF 2.1.0'],
        ['devanvil_check_env', 'Validate .env syntax & drift vs .env.example'],
        ['devanvil_openapi_to_mocks', 'Parse OpenAPI 3.x/Swagger -> realistic mock payloads'],
        ['devanvil_jwt_audit', 'Decode, audit & verify HS/RS/ES JWT tokens offline'],
        ['devanvil_regex_test', 'Static ReDoS check + isolated 250ms node:vm regex runner'],
        ['devanvil_convert_data', 'JSON / YAML / TOML / CSV / TypeScript / JSON Schema'],
        ['devanvil_semantic_diff', 'Order-independent Semantic JSON & LCS text diff'],
        ['devanvil_llm_tokens', 'Offline BPE token/cost estimator + context compactor'],
        ['devanvil_generate_id', 'Batch RFC 9562 UUIDv7, UUIDv4, ULID, NanoID & API keys'],
        ['devanvil_cron_explain', 'Explain 5/6-field Cron + upcoming UTC schedules'],
        ['devanvil_inspect_cert', 'Inspect PEM X.509 SSL/TLS certificates offline'],
        ['devanvil_explain_sql', 'Analyze Postgres/SQLite EXPLAIN plans & detect bottlenecks'],
        ['devanvil_analyze_logs', 'NDJSON/log error fingerprinting, P95 latency & secret leak check'],
        ['devanvil_check_contract_drift', 'Validate real API responses against OpenAPI contracts for breaking drift'],
        ['devanvil_decode_protobuf', 'Decode raw Protobuf binary wire payloads (+ optional .proto mapping)'],
      ];

      paneMcp.appendChild(
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Connect Claude Desktop / Cursor / Windsurf'),
              h('button', { type: 'button', class: 'btn btn-primary btn-xs', onClick: () => copyText(mcpJsonConfig, 'Copied MCP JSON config') }, 'Copy JSON'),
            ),
            h('p', { style: { fontSize: '12.5px', color: 'var(--text-muted)', margin: '0' } }, 'DevAnvil includes a built-in zero-dependency Model Context Protocol (MCP) server over stdio. Drop this into your MCP config:'),
            h('pre', { class: 'code-box' }, mcpJsonConfig),
            h(
              'div',
              { class: 'row-between' },
              h('strong', { style: { fontSize: '12.5px' } }, 'Claude Code (1-Line Setup)'),
              h('button', { type: 'button', class: 'btn btn-xs', onClick: () => copyText(claudeCliCmd, 'Copied Claude Code command') }, 'Copy'),
            ),
            h('pre', { class: 'code-box' }, claudeCliCmd),
            h(
              'div',
              { class: 'row-between' },
              h('strong', { style: { fontSize: '12.5px' } }, 'Streamable HTTP MCP Endpoint (Live Now)'),
              h('button', { type: 'button', class: 'btn btn-xs', onClick: () => copyText(`${window.location.origin}/mcp`, 'Copied Streamable HTTP MCP URL') }, 'Copy URL'),
            ),
            h('pre', { class: 'code-box' }, `POST ${window.location.origin}/mcp   (JSON-RPC 2.0 · Origin-guarded)`),
          ),
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, '16 Offline MCP Tools Exposed to AI Agents'),
            h(
              'div',
              { class: 'stack' },
              mcpToolsList.map(([name, desc]) =>
                h(
                  'div',
                  { class: 'finding pass' },
                  h('span', { class: 'mono', style: { fontWeight: '700' } }, name),
                  h('span', { style: { color: 'var(--text-muted)' } }, `— ${desc}`),
                ),
              ),
            ),
          ),
        ),
      );

      // Tabs switching
      function showTab(id) {
        activeTab = id;
        paneWorkspace.style.display = id === 'workspace' ? '' : 'none';
        paneImport.style.display = id === 'import' ? '' : 'none';
        paneMcp.style.display = id === 'mcp' ? '' : 'none';
        Array.from(tabBar.children).forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.tab === id);
        });
      }

      [
        ['workspace', 'Collections & Environments'],
        ['import', 'Import Postman / HAR / .http'],
        ['mcp', 'AI Agent MCP Server'],
      ].forEach(([id, label]) => {
        tabBar.appendChild(
          h(
            'button',
            { type: 'button', class: `tab-btn ${activeTab === id ? 'active' : ''}`, 'data-tab': id, onClick: () => showTab(id) },
            label,
          ),
        );
      });

      root.appendChild(h('div', { class: 'stack' }, tabBar, paneWorkspace, paneImport, paneMcp));
      showTab('workspace');
      void refreshWorkspace();
    },
  });
})();

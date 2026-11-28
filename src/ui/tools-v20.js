(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 16. HTTP Load Benchmarker (k6-lite) & SQL EXPLAIN ANALYZE Visualizer
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'load-sql-explain',
    group: 'Performance & DB',
    name: 'Load Bench & SQL Explain',
    icon: '🔥',
    subtitle: 'Concurrent HTTP Load & P95/P99 Latency Benchmarker + Postgres/SQLite EXPLAIN ANALYZE Bottleneck Visualizer',
    keywords: ['load', 'bench', 'k6', 'autocannon', 'latency', 'p95', 'p99', 'sql', 'explain', 'postgres', 'sqlite', 'query'],
    render(root) {
      let activeTab = 'load';
      const tabBar = h('div', { class: 'tabs' });
      const paneLoad = h('div', { class: 'stack' });
      const paneExplain = h('div', { class: 'stack' });

      // ─── Tab 1: Concurrent HTTP Load Benchmarker ──────────────────────────
      const loadMethod = h(
        'select',
        { style: { width: '100px', flexShrink: '0', fontFamily: 'var(--font-mono)', fontWeight: '700' } },
        ['GET', 'POST', 'PUT', 'DELETE', 'HEAD'].map((m) => h('option', { value: m }, m)),
      );
      const loadUrl = h('input', { type: 'text', value: 'https://httpbin.org/get', placeholder: 'https://api.example.com/health or {{BASE_URL}}/mock/health' });
      const loadReqCount = h('input', { type: 'number', value: '40', min: '1', max: '1000', style: { width: '90px' } });
      const loadConcurrency = h('input', { type: 'number', value: '8', min: '1', max: '50', style: { width: '80px' } });
      const loadHeaders = h('textarea', { rows: 2, placeholder: 'Authorization: Bearer {{env.API_TOKEN}}' });
      const loadBody = h('textarea', { rows: 2, placeholder: 'Optional JSON body for POST/PUT…' });

      const loadStatsRow = h('div', { class: 'row' });
      const loadDiffRow = h('div', { class: 'row' });
      const loadHistBox = h('div', { class: 'stack' });
      const loadJsonOut = h('pre', { class: 'code-box' }, 'Configure URL, total requests & concurrency and click "Run Load Test" to measure RPS, P50/P90/P95/P99 & histogram.');
      let lastLoadReport = null;
      let baselineReport = null;

      function renderBaselineDiff(curr) {
        loadDiffRow.textContent = '';
        if (!baselineReport || !curr) return;
        const rpsDelta = baselineReport.requestsPerSec > 0
          ? Math.round(((curr.requestsPerSec - baselineReport.requestsPerSec) / baselineReport.requestsPerSec) * 1000) / 10
          : 0;
        const p95Delta = Math.round((curr.latencyMs.p95 - baselineReport.latencyMs.p95) * 10) / 10;
        loadDiffRow.appendChild(h('span', { class: 'badge badge-subtle' }, `Baseline: ${baselineReport.requestsPerSec} req/s · P95 ${baselineReport.latencyMs.p95}ms`));
        loadDiffRow.appendChild(
          h('span', { class: rpsDelta >= 0 ? 'badge badge-ok' : 'badge badge-err' }, `RPS ${rpsDelta >= 0 ? '+' : ''}${rpsDelta}%`),
        );
        loadDiffRow.appendChild(
          h('span', { class: p95Delta <= 0 ? 'badge badge-ok' : 'badge badge-warn' }, `P95 ${p95Delta >= 0 ? '+' : ''}${p95Delta}ms`),
        );
      }

      const pinBaselineBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          onClick: () => {
            if (!lastLoadReport) {
              toast('Run a load test first before pinning a baseline', 'err');
              return;
            }
            baselineReport = lastLoadReport;
            renderBaselineDiff(lastLoadReport);
            toast(`Pinned baseline (${baselineReport.requestsPerSec} req/s, P95 ${baselineReport.latencyMs.p95}ms)`, 'ok');
          },
        },
        'Pin Baseline',
      );

      function parseHeaders(text) {
        const out = {};
        for (const line of text.split(/\r?\n/)) {
          const idx = line.indexOf(':');
          if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
        return out;
      }

      const runLoadBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: async () => {
            runLoadBtn.disabled = true;
            runLoadBtn.textContent = 'Running…';
            try {
              const rep = await api('/api/load-test', {
                body: {
                  method: loadMethod.value,
                  url: loadUrl.value.trim(),
                  headers: parseHeaders(loadHeaders.value),
                  body: loadBody.value,
                  totalRequests: Number(loadReqCount.value) || 40,
                  concurrency: Number(loadConcurrency.value) || 8,
                  useEnvironment: true,
                },
              });
              lastLoadReport = rep;
              loadStatsRow.textContent = '';
              loadStatsRow.appendChild(h('span', { class: 'badge badge-ok' }, `${rep.requestsPerSec} req/s`));
              loadStatsRow.appendChild(h('span', { class: 'badge badge-info' }, `P50 ${rep.latencyMs.p50}ms`));
              loadStatsRow.appendChild(h('span', { class: 'badge badge-warn' }, `P95 ${rep.latencyMs.p95}ms`));
              loadStatsRow.appendChild(h('span', { class: 'badge badge-warn' }, `P99 ${rep.latencyMs.p99}ms`));
              loadStatsRow.appendChild(h('span', { class: rep.failedRequests ? 'badge badge-err' : 'badge badge-ok' }, `${rep.succeededRequests}/${rep.completedRequests} OK`));
              loadStatsRow.appendChild(h('span', { class: 'badge badge-subtle' }, `${rep.throughputKbPerSec} KB/s`));
              renderBaselineDiff(rep);

              loadHistBox.textContent = '';
              for (const b of rep.histogram || []) {
                const fill = h('div', { class: 'heat-fill' });
                fill.style.width = `${Math.max(b.percent, 1)}%`;
                loadHistBox.appendChild(
                  h(
                    'div',
                    { class: 'hist-row' },
                    h('span', { class: 'hist-label mono' }, b.label),
                    h('div', { class: 'heat-track' }, fill),
                    h('span', { class: 'hist-val mono' }, `${b.count} (${b.percent}%)`),
                  ),
                );
              }
              loadJsonOut.textContent = JSON.stringify(rep, null, 2);
              toast(`Load test done: ${rep.requestsPerSec} req/s (P95: ${rep.latencyMs.p95}ms)`, 'ok');
            } catch (err) {
              loadStatsRow.textContent = '';
              loadStatsRow.appendChild(h('span', { class: 'badge badge-err' }, 'Load Test Blocked / Failed'));
              loadJsonOut.textContent = err.message;
              toast(err.message, 'err');
            } finally {
              runLoadBtn.disabled = false;
              runLoadBtn.textContent = 'Run Load Test';
            }
          },
        },
        'Run Load Test',
      );

      paneLoad.appendChild(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row' },
            loadMethod,
            loadUrl,
            h('span', { style: { fontSize: '12px', color: 'var(--text-dim)' } }, 'Reqs:'),
            loadReqCount,
            h('span', { style: { fontSize: '12px', color: 'var(--text-dim)' } }, 'Conc:'),
            loadConcurrency,
            runLoadBtn,
            pinBaselineBtn,
          ),
          h('div', { class: 'grid-2' }, loadHeaders, loadBody),
          loadStatsRow,
          loadDiffRow,
          loadHistBox,
          loadJsonOut,
        ),
      );

      // ─── Tab 2: SQL EXPLAIN ANALYZE Visualizer ────────────────────────────
      const sampleExplain = JSON.stringify(
        [
          {
            'Planning Time': 0.42,
            'Execution Time': 142.8,
            Plan: {
              'Node Type': 'Sort',
              'Sort Method': 'external merge Disk',
              'Actual Total Time': 141.9,
              'Actual Rows': 2500,
              'Plan Rows': 2500,
              'Actual Loops': 1,
              Plans: [
                {
                  'Node Type': 'Seq Scan',
                  'Relation Name': 'orders',
                  Filter: "(status = 'pending'::text)",
                  'Rows Removed by Filter': 97500,
                  'Actual Total Time': 88.4,
                  'Actual Rows': 2500,
                  'Plan Rows': 120,
                  'Actual Loops': 1,
                },
              ],
            },
          },
        ],
        null,
        2,
      );

      const explainIn = h('textarea', { rows: 12, value: sampleExplain });
      const explainInsights = h('div', { class: 'stack' });
      const explainTree = h('div', { class: 'json-tree' });

      function renderPlanNode(node) {
        const fill = h('div', { class: `heat-fill ${node.percentOfTotal >= 40 ? 'heat-hot' : ''}` });
        fill.style.width = `${Math.min(Math.max(node.percentOfTotal, 2), 100)}%`;
        const summary = h(
          'summary',
          { class: 'tree-summary' },
          h('strong', { class: 'tree-key' }, node.nodeType),
          node.relation ? h('span', { class: 'badge badge-subtle' }, node.relation) : null,
          h('span', { class: 'badge badge-info' }, `${node.exclusiveTimeMs}ms (${node.percentOfTotal}%)`),
          node.actualRows !== undefined ? h('span', { class: 'badge badge-subtle' }, `rows=${node.actualRows}`) : null,
          node.warnings.length ? h('span', { class: 'badge badge-err' }, `${node.warnings.length} issue(s)`) : null,
        );
        const bodyKids = [
          h('div', { class: 'heat-track', style: { margin: '4px 0 6px' } }, fill),
          node.filter ? h('div', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, `Filter: ${node.filter}`) : null,
          ...node.children.map(renderPlanNode),
        ];
        return h('details', { class: 'tree-node', open: true }, summary, h('div', { class: 'tree-children' }, bodyKids));
      }

      async function runExplain() {
        try {
          const rep = await api('/api/sql/explain', { body: { input: explainIn.value } });
          explainInsights.textContent = '';
          for (const ins of rep.insights || []) {
            const cls = ins.severity === 'critical' ? 'fail' : ins.severity === 'warning' ? 'warn' : 'pass';
            explainInsights.appendChild(
              h(
                'div',
                { class: `finding ${cls}` },
                h('strong', {}, `${ins.title}: `),
                `${ins.detail} -> ${ins.recommendation}`,
              ),
            );
          }
          explainTree.textContent = '';
          explainTree.appendChild(renderPlanNode(rep.root));
          toast(`Analyzed ${rep.totalNodes} plan node(s) (${rep.engine})`, 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      paneExplain.appendChild(
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Postgres EXPLAIN (FORMAT JSON) / SQLite Plan'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: runExplain }, 'Analyze Plan'),
            ),
            explainIn,
          ),
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Bottlenecks & Execution Heat Tree'),
            explainInsights,
            explainTree,
          ),
        ),
      );

      function showTab(id) {
        activeTab = id;
        paneLoad.style.display = id === 'load' ? '' : 'none';
        paneExplain.style.display = id === 'explain' ? '' : 'none';
        Array.from(tabBar.children).forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
      }

      [
        ['load', 'HTTP Load Benchmarker (k6-lite)'],
        ['explain', 'SQL EXPLAIN Visualizer (Postgres / SQLite)'],
      ].forEach(([id, label]) => {
        tabBar.appendChild(h('button', { type: 'button', class: `tab-btn ${activeTab === id ? 'active' : ''}`, 'data-tab': id, onClick: () => showTab(id) }, label));
      });

      root.appendChild(h('div', { class: 'stack' }, tabBar, paneLoad, paneExplain));
      showTab('load');
      void runExplain();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 17. Structured Log Analyzer & Zero-Trust Local Plugins
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'logs-plugins',
    group: 'Performance & DB',
    name: 'Log Analyzer & Plugins',
    icon: '🧩',
    subtitle: 'NDJSON/Server Log Analyzer (Error Fingerprinting + P95) & Zero-Trust Sandboxed Local Plugins',
    keywords: ['log', 'logs', 'ndjson', 'jsonl', 'error', 'fingerprint', 'plugin', 'plugins', 'sandbox', 'vm'],
    render(root) {
      let activeTab = 'logs';
      const tabBar = h('div', { class: 'tabs' });
      const paneLogs = h('div', { class: 'stack' });
      const panePlugins = h('div', { class: 'stack' });

      // ─── Tab 1: Structured Log & Error Fingerprint Analyzer ───────────────
      const sampleLogs = [
        '{"level":"info","msg":"GET /api/orders","status":200,"latencyMs":18}',
        '{"level":"info","msg":"GET /api/orders","status":200,"latencyMs":24}',
        '{"level":"error","msg":"DB connection timeout for order 550e8400-e29b-41d4-a716-446655440000 after 5002ms","status":503,"latencyMs":5002}',
        '{"level":"error","msg":"DB connection timeout for order 123e4567-e89b-12d3-a456-426614174000 after 5011ms","status":503,"latencyMs":5011}',
        '{"level":"warn","msg":"Rate limit approaching for IP 10.0.4.22","status":429,"latencyMs":9}',
      ].join('\n');

      const logIn = h('textarea', { rows: 11, value: sampleLogs });
      const logBadges = h('div', { class: 'row' });
      const logErrorsBox = h('div', { class: 'stack' });
      const logJsonOut = h('pre', { class: 'code-box' }, '');

      async function runLogs() {
        try {
          const rep = await api('/api/logs/analyze', { body: { input: logIn.value } });
          logBadges.textContent = '';
          logBadges.appendChild(h('span', { class: 'badge badge-subtle' }, `${rep.totalLines} lines (${rep.parsedJsonLines} JSON)`));
          logBadges.appendChild(h('span', { class: rep.levels.error + rep.levels.fatal > 0 ? 'badge badge-err' : 'badge badge-ok' }, `${rep.levels.error + rep.levels.fatal} errors`));
          logBadges.appendChild(h('span', { class: 'badge badge-warn' }, `${rep.levels.warn} warns`));
          if (rep.latencyStats) {
            logBadges.appendChild(h('span', { class: 'badge badge-info' }, `P50 ${rep.latencyStats.p50Ms}ms · P95 ${rep.latencyStats.p95Ms}ms`));
          }
          if (rep.secretFindingsCount > 0) {
            logBadges.appendChild(h('span', { class: 'badge badge-err' }, `${rep.secretFindingsCount} SECRET LEAK(S)!`));
          }

          logErrorsBox.textContent = '';
          for (const g of rep.topErrors || []) {
            logErrorsBox.appendChild(
              h(
                'div',
                { class: 'finding fail' },
                h('span', { class: 'badge badge-err' }, `${g.count}x`),
                h('span', { class: 'mono' }, ` ${g.fingerprint}`),
              ),
            );
          }
          if (!rep.topErrors || !rep.topErrors.length) {
            logErrorsBox.appendChild(h('div', { class: 'finding pass' }, 'No error fingerprints detected in logs.'));
          }
          logJsonOut.textContent = JSON.stringify(rep, null, 2);
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      paneLogs.appendChild(
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Paste NDJSON / Nginx / App Logs'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: runLogs }, 'Analyze Logs'),
            ),
            logIn,
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Deduplicated Error Fingerprints & Latency'),
              h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(logJsonOut.textContent) }, 'Copy JSON'),
            ),
            logBadges,
            logErrorsBox,
            logJsonOut,
          ),
        ),
      );

      // ─── Tab 2: Zero-Trust Sandboxed Local Plugins (Worker + VM + In-Browser Code Editor) ──
      const pluginsDirBadge = h('span', { class: 'badge badge-subtle' }, 'Loading…');
      const scaffoldIdIn = h('input', { type: 'text', placeholder: 'New plugin id (e.g. my-formatter)' });
      const pluginSel = h('select', { style: { width: '240px' } });
      const pluginCodeEditor = h('textarea', { rows: 8, placeholder: 'Select a plugin to view & edit its handler.js source right here…' });
      const pluginInput = h('textarea', { rows: 6, value: 'alpha\nbeta\ngamma', placeholder: 'Input passed into plugin transform(input, options)…' });
      const pluginOut = h('pre', { class: 'code-box' }, 'Scaffold or install a plugin in ~/.devanvil/plugins/<id>/ and run it safely inside the isolated Worker Thread + VM Sandbox.');

      async function loadSelectedPluginSource() {
        if (!pluginSel.value) {
          pluginCodeEditor.value = '';
          return;
        }
        try {
          const data = await api(`/api/plugins/${encodeURIComponent(pluginSel.value)}/source`);
          pluginCodeEditor.value = data.code || '';
        } catch (err) {
          pluginCodeEditor.value = '';
          toast(err.message, 'err');
        }
      }

      pluginSel.addEventListener('change', () => { void loadSelectedPluginSource(); });

      async function refreshPlugins(selectId) {
        try {
          const data = await api('/api/plugins');
          pluginsDirBadge.textContent = `Plugins Dir: ${data.pluginsDir} (${data.plugins.length} installed · ${data.isolation || 'worker_threads+vm'})`;
          const prev = selectId || pluginSel.value;
          pluginSel.textContent = '';
          if (!data.plugins.length) {
            pluginSel.appendChild(h('option', { value: '' }, '(No plugins installed yet — scaffold one!)'));
            pluginCodeEditor.value = '';
          } else {
            for (const p of data.plugins) {
              pluginSel.appendChild(h('option', { value: p.id, selected: p.id === prev }, `${p.name} (v${p.version})`));
            }
            await loadSelectedPluginSource();
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      panePlugins.appendChild(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('div', { class: 'row' }, h('h2', { class: 'card-title' }, 'Zero-Trust Worker + VM Plugin Sandbox'), pluginsDirBadge),
            h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => refreshPlugins() }, 'Refresh'),
          ),
          h(
            'div',
            { class: 'finding pass' },
            'Hardened Isolation: isolated node:worker_threads + no-codegen VM (no eval/Function/constructor escape, empty env, 48MB heap cap, hard terminate on 500ms timeout).',
          ),
          h(
            'div',
            { class: 'row' },
            scaffoldIdIn,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm',
                onClick: async () => {
                  try {
                    const id = scaffoldIdIn.value.trim();
                    const res = await api('/api/plugins/scaffold', { body: { id } });
                    scaffoldIdIn.value = '';
                    toast(`Scaffolded plugin at ${res.created.dirPath}`, 'ok');
                    await refreshPlugins(id.toLowerCase().replace(/[^a-z0-9-_]+/g, '-'));
                  } catch (err) {
                    toast(err.message, 'err');
                  }
                },
              },
              'Scaffold New Plugin',
            ),
          ),
          h(
            'div',
            { class: 'row' },
            pluginSel,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                onClick: async () => {
                  if (!pluginSel.value) {
                    toast('Scaffold or select a plugin first', 'err');
                    return;
                  }
                  try {
                    const res = await api(`/api/plugins/${encodeURIComponent(pluginSel.value)}/run`, {
                      body: { input: pluginInput.value },
                    });
                    pluginOut.textContent = res.output;
                    toast(`Plugin "${res.pluginId}" ran in ${res.durationMs}ms (${res.isolation})`, 'ok');
                  } catch (err) {
                    pluginOut.textContent = err.message;
                    toast(err.message, 'err');
                  }
                },
              },
              'Run in Worker Sandbox',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm',
                onClick: async () => {
                  if (!pluginSel.value) return;
                  try {
                    await api(`/api/plugins/${encodeURIComponent(pluginSel.value)}/source`, {
                      method: 'PUT',
                      body: { code: pluginCodeEditor.value },
                    });
                    toast(`Saved source for "${pluginSel.value}"`, 'ok');
                  } catch (err) {
                    toast(err.message, 'err');
                  }
                },
              },
              'Save Code',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm',
                onClick: async () => {
                  if (!pluginSel.value) return;
                  try {
                    const target = pluginSel.value;
                    await api(`/api/plugins/${encodeURIComponent(target)}`, { method: 'DELETE' });
                    toast(`Deleted plugin "${target}"`, 'ok');
                    await refreshPlugins();
                  } catch (err) {
                    toast(err.message, 'err');
                  }
                },
              },
              'Delete Plugin',
            ),
          ),
          h('label', { class: 'field-label' }, 'Plugin Source (handler.js)'),
          pluginCodeEditor,
          h('div', { class: 'grid-2' }, pluginInput, pluginOut),
        ),
      );

      function showTab(id) {
        activeTab = id;
        paneLogs.style.display = id === 'logs' ? '' : 'none';
        panePlugins.style.display = id === 'plugins' ? '' : 'none';
        Array.from(tabBar.children).forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
      }

      [
        ['logs', 'Structured Log Analyzer'],
        ['plugins', 'Zero-Trust Local Plugins'],
      ].forEach(([id, label]) => {
        tabBar.appendChild(h('button', { type: 'button', class: `tab-btn ${activeTab === id ? 'active' : ''}`, 'data-tab': id, onClick: () => showTab(id) }, label));
      });

      root.appendChild(h('div', { class: 'stack' }, tabBar, paneLogs, panePlugins));
      showTab('logs');
      void runLogs();
      void refreshPlugins();
    },
  });
})();

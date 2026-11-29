(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Data Studio (JSON/YAML/TOML/CSV/TS/Schema + JSONPath + SQL)
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'data-studio',
    group: 'Data & Code',
    name: 'Data Studio',
    icon: '{}',
    subtitle: 'Bidirectional JSON ↔ YAML ↔ TOML ↔ CSV ↔ XML ↔ TypeScript ↔ JSON Schema, JSONPath & SQL',
    keywords: ['json', 'yaml', 'toml', 'csv', 'xml', 'typescript', 'schema', 'jsonpath', 'sql', 'format', 'convert'],
    render(root) {
      const fromSel = h(
        'select',
        { style: { width: '125px' } },
        ['json', 'yaml', 'toml', 'csv', 'xml', 'query'].map((f) => h('option', { value: f }, f.toUpperCase())),
      );
      const toSel = h(
        'select',
        { style: { width: '150px' } },
        [
          ['yaml', 'YAML'],
          ['json', 'JSON'],
          ['toml', 'TOML'],
          ['csv', 'CSV'],
          ['xml', 'XML'],
          ['query', 'URL Query'],
          ['typescript', 'TypeScript Types'],
          ['jsonschema', 'JSON Schema'],
        ].map(([v, l]) => h('option', { value: v }, l)),
      );
      const sortKeysChk = h('input', { type: 'checkbox' });
      const minifyChk = h('input', { type: 'checkbox' });

      const sampleJson = JSON.stringify(
        {
          service: 'devanvil-gateway',
          version: '1.0.0',
          server: { host: '127.0.0.1', port: 4321, tls: false },
          endpoints: [
            { path: '/api/health', auth: false, rateLimit: 120 },
            { path: '/api/proxy', auth: true, rateLimit: 30 },
          ],
          maintainer: 'dev@devanvil.local',
        },
        null,
        2,
      );

      const inputArea = h('textarea', { rows: 13, value: sampleJson });
      const outputPre = h('pre', { class: 'code-box', style: { minHeight: '240px' } }, '');

      async function doConvert() {
        try {
          const res = await api('/api/convert', {
            body: {
              input: inputArea.value,
              from: fromSel.value,
              to: toSel.value,
              sortKeys: sortKeysChk.checked,
              minify: minifyChk.checked,
            },
          });
          outputPre.textContent = res.output;
        } catch (err) {
          outputPre.textContent = `Conversion error: ${err.message}`;
          toast(err.message, 'err');
        }
      }

      // JSONPath
      const jpInput = h('input', { type: 'text', class: 'mono', value: '$.endpoints[*].path', placeholder: '$.a.b[0] or $..key' });
      const jpOut = h('pre', { class: 'code-box' }, '');
      async function runJsonPath() {
        try {
          const res = await api('/api/jsonpath', { body: { input: inputArea.value, expression: jpInput.value } });
          jpOut.textContent = JSON.stringify(res, null, 2);
        } catch (err) {
          jpOut.textContent = err.message;
        }
      }

      // Interactive JSON Tree Explorer (safe DOM, 1-click Copy JSONPath)
      const treeSearch = h('input', { type: 'text', placeholder: 'Filter keys or values in JSON tree…' });
      const treeBox = h('div', { class: 'json-tree' });

      function buildTreeNode(keyLabel, val, jsonPath, depth, filter) {
        if (depth > 16) {
          return h('div', { class: 'tree-leaf' }, h('span', { class: 'tree-key' }, keyLabel), h('span', { class: 'tree-val' }, ': [Max tree depth reached]'));
        }
        const isObj = val !== null && typeof val === 'object';
        if (!isObj) {
          const valStr = JSON.stringify(val);
          if (filter && !`${keyLabel} ${valStr} ${jsonPath}`.toLowerCase().includes(filter)) return null;
          return h(
            'div',
            { class: 'tree-leaf' },
            h('span', { class: 'tree-key' }, keyLabel),
            h('span', { class: 'tree-val' }, `: ${valStr}`),
            h('button', { type: 'button', class: 'tree-path-btn', onClick: () => copyText(jsonPath, `Copied ${jsonPath}`) }, jsonPath),
          );
        }
        const entries = Array.isArray(val) ? val.map((v, i) => [`[${i}]`, v, `${jsonPath}[${i}]`]) : Object.entries(val).map(([k, v]) => [k, v, `${jsonPath}.${k}`]);
        const childNodes = entries
          .map(([k, v, p]) => buildTreeNode(k, v, p, depth + 1, filter))
          .filter(Boolean);
        if (filter && !childNodes.length && !`${keyLabel} ${jsonPath}`.toLowerCase().includes(filter)) return null;
        return h(
          'details',
          { class: 'tree-node', open: depth < 2 || Boolean(filter) },
          h(
            'summary',
            { class: 'tree-summary' },
            h('span', { class: 'tree-key' }, keyLabel),
            h('span', { class: 'badge badge-subtle' }, Array.isArray(val) ? `Array(${val.length})` : `Object(${entries.length})`),
            h('button', { type: 'button', class: 'tree-path-btn', onClick: (e) => { e.preventDefault(); copyText(jsonPath, `Copied ${jsonPath}`); } }, jsonPath),
          ),
          h('div', { class: 'tree-children' }, childNodes),
        );
      }

      function renderJsonTree() {
        treeBox.textContent = '';
        try {
          const parsed = JSON.parse(inputArea.value);
          const filter = treeSearch.value.trim().toLowerCase();
          const node = buildTreeNode('$', parsed, '$', 0, filter);
          treeBox.appendChild(node || h('div', { class: 'finding info' }, 'No nodes match current filter.'));
        } catch {
          treeBox.appendChild(h('div', { class: 'finding info' }, 'Enter valid JSON in the converter input above to explore interactively.'));
        }
      }
      treeSearch.addEventListener('input', renderJsonTree);
      inputArea.addEventListener('input', renderJsonTree);

      // SQL Formatter
      const sqlIn = h('textarea', {
        rows: 4,
        value: "select u.id, u.email, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.active = true and u.tier = 'pro' group by u.id, u.email order by orders desc limit 25",
      });
      const sqlOut = h('pre', { class: 'code-box' }, '');
      async function runSql() {
        try {
          const res = await api('/api/sql/format', { body: { sql: sqlIn.value } });
          sqlOut.textContent = res.formatted;
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const layout = h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h(
              'div',
              { class: 'row' },
              h('span', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, 'From'),
              fromSel,
              h('span', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, '-> To'),
              toSel,
              h('label', { class: 'row', style: { fontSize: '12px' } }, sortKeysChk, 'Sort Keys'),
              h('label', { class: 'row', style: { fontSize: '12px' } }, minifyChk, 'Minify'),
            ),
            h(
              'div',
              { class: 'row' },
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: doConvert }, 'Convert'),
              h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(outputPre.textContent) }, 'Copy Output'),
            ),
          ),
          h('div', { class: 'grid-2' }, inputArea, outputPre),
        ),
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'JSONPath Evaluator (queries input JSON above)'),
            h('div', { class: 'row' }, h('div', { style: { flex: '1' } }, jpInput), h('button', { type: 'button', class: 'btn btn-sm', onClick: runJsonPath }, 'Evaluate')),
            jpOut,
          ),
          h(
            'div',
            { class: 'card' },
            h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Interactive JSON Tree Explorer'), h('span', { class: 'badge badge-subtle' }, 'Click any path to copy')),
            treeSearch,
            treeBox,
          ),
        ),
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('h2', { class: 'card-title' }, 'SQL Formatter'),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-sm', onClick: runSql }, 'Format SQL'), h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(sqlOut.textContent) }, 'Copy')),
          ),
          sqlIn,
          sqlOut,
        ),
      );

      root.appendChild(layout);
      void doConvert();
      void runJsonPath();
      renderJsonTree();
      void runSql();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 6. Diff Studio (Text Line Diff & Semantic JSON Diff)
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'diff-studio',
    group: 'Data & Code',
    name: 'Diff Studio',
    icon: '±',
    subtitle: 'Exact LCS line-by-line diff & order-independent Semantic JSON structural diff',
    keywords: ['diff', 'compare', 'json diff', 'patch', 'semantic'],
    render(root) {
      let mode = 'json';
      const leftArea = h('textarea', {
        rows: 10,
        value: JSON.stringify({ name: 'devanvil', version: '0.9.0', security: { ssrf: true, csp: 'strict' }, tags: ['cli', 'web'] }, null, 2),
      });
      const rightArea = h('textarea', {
        rows: 10,
        value: JSON.stringify({ version: '1.0.0', name: 'devanvil', tags: ['cli', 'web', 'offline'], security: { csp: 'strict', ssrf: true, zeroDeps: true } }, null, 2),
      });
      const statsRow = h('div', { class: 'row' });
      const resultBox = h('div', {});

      async function runDiff() {
        try {
          const res = await api('/api/diff', { body: { left: leftArea.value, right: rightArea.value, mode } });
          statsRow.textContent = '';
          resultBox.textContent = '';

          if (mode === 'json') {
            statsRow.appendChild(h('span', { class: `badge ${res.equal ? 'badge-ok' : 'badge-warn'}` }, res.equal ? 'Semantically Identical' : `${res.changes.length} structural change(s)`));
            statsRow.appendChild(h('span', { class: 'badge badge-ok' }, `+${res.summary.added} added`));
            statsRow.appendChild(h('span', { class: 'badge badge-err' }, `-${res.summary.removed} removed`));
            statsRow.appendChild(h('span', { class: 'badge badge-info' }, `~${res.summary.changed} changed`));
            const list = h('div', { class: 'stack' });
            if (res.equal) {
              list.appendChild(h('div', { class: 'finding pass' }, 'No semantic differences (key order differences are ignored).'));
            }
            for (const ch of res.changes) {
              const cls = ch.kind === 'added' ? 'pass' : ch.kind === 'removed' ? 'critical' : 'warning';
              list.appendChild(
                h(
                  'div',
                  { class: `finding ${cls}` },
                  h('span', { class: 'mono', style: { fontWeight: '700' } }, ch.path),
                  h('span', { class: 'badge badge-subtle' }, ch.kind),
                  h('span', { class: 'mono' }, `${ch.before !== undefined ? JSON.stringify(ch.before) : ''}${ch.before !== undefined && ch.after !== undefined ? ' -> ' : ''}${ch.after !== undefined ? JSON.stringify(ch.after) : ''}`),
                ),
              );
            }
            resultBox.appendChild(list);
          } else {
            statsRow.appendChild(h('span', { class: 'badge badge-ok' }, `+${res.stats.added} added`));
            statsRow.appendChild(h('span', { class: 'badge badge-err' }, `-${res.stats.removed} removed`));
            statsRow.appendChild(h('span', { class: 'badge badge-subtle' }, `${res.stats.unchanged} unchanged`));
            const diffList = h('div', { class: 'diff-list' });
            for (const ln of res.lines) {
              const prefix = ln.type === 'add' ? '+' : ln.type === 'remove' ? '-' : ' ';
              diffList.appendChild(
                h(
                  'div',
                  { class: `diff-row ${ln.type}` },
                  h('span', { class: 'diff-ln' }, ln.leftLine ?? ''),
                  h('span', { class: 'diff-ln' }, ln.rightLine ?? ''),
                  h('span', {}, prefix),
                  h('span', {}, ln.text),
                ),
              );
            }
            resultBox.appendChild(diffList);
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const modeTabs = h('div', { class: 'tabs' });
      [
        ['json', 'Semantic JSON Diff'],
        ['text', 'Line-by-Line Text Diff'],
      ].forEach(([m, label]) => {
        const btn = h(
          'button',
          {
            type: 'button',
            class: `tab-btn ${mode === m ? 'active' : ''}`,
            onClick: () => {
              mode = m;
              Array.from(modeTabs.children).forEach((el) => el.classList.remove('active'));
              btn.classList.add('active');
              void runDiff();
            },
          },
          label,
        );
        modeTabs.appendChild(btn);
      });

      const layout = h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'card' },
          h('div', { class: 'row-between' }, modeTabs, h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: runDiff }, 'Compare')),
          h('div', { class: 'grid-2' }, h('div', {}, h('label', { class: 'field-label' }, 'Original (Left)'), leftArea), h('div', {}, h('label', { class: 'field-label' }, 'Modified (Right)'), rightArea)),
        ),
        h('div', { class: 'card' }, h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Diff Output'), statsRow), resultBox),
      );

      root.appendChild(layout);
      void runDiff();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 7. Visual Regex & ReDoS Lab
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'regex-lab',
    group: 'Data & Code',
    name: 'Regex & ReDoS Lab',
    icon: '/.*/',
    subtitle: 'Timeout-guarded live regex tester, highlight matches, AST token explainer & ReDoS detector',
    keywords: ['regex', 'regexp', 'redos', 'match', 'replace', 'pattern'],
    render(root) {
      const patternIn = h('input', {
        type: 'text',
        class: 'mono',
        value: '(?<user>[a-zA-Z0-9._%+-]+)@(?<domain>[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})',
        style: { flex: '1' },
      });
      const flagsIn = h('input', { type: 'text', class: 'mono', value: 'g', style: { width: '75px' }, title: 'Flags (g, i, m, s, u)' });
      const textIn = h('textarea', {
        rows: 5,
        value: 'Send alerts to security@devanvil.local or maintainers+ci@github.com before v1.0.0.',
      });
      const replaceIn = h('input', { type: 'text', class: 'mono', value: '[$<user> at $<domain>]', placeholder: 'Optional replacement string…' });

      const presetRow = h('div', { class: 'row' });
      const metaRow = h('div', { class: 'row' });
      const highlightBox = h('div', { class: 'code-box' });
      const redosBox = h('div', { class: 'stack' });
      const explainBox = h('div', { class: 'stack' });
      const replacePre = h('pre', { class: 'code-box' }, '');

      function renderHighlighted(text, matches) {
        highlightBox.textContent = '';
        let pos = 0;
        for (const m of matches) {
          if (m.index > pos) {
            highlightBox.appendChild(document.createTextNode(text.slice(pos, m.index)));
          }
          highlightBox.appendChild(h('mark', { class: 'regex-mark' }, text.slice(m.index, m.end)));
          pos = Math.max(pos, m.end);
        }
        if (pos < text.length) {
          highlightBox.appendChild(document.createTextNode(text.slice(pos)));
        }
      }

      async function runRegex() {
        try {
          const res = await api('/api/regex/test', {
            body: { pattern: patternIn.value, flags: flagsIn.value, text: textIn.value, replacement: replaceIn.value },
          });
          metaRow.textContent = '';
          metaRow.appendChild(h('span', { class: 'badge badge-info' }, `${res.matchCount} match(es)`));
          metaRow.appendChild(h('span', { class: 'badge badge-subtle' }, `${res.executionMs}ms`));
          const riskCls = res.redos.risk === 'safe' ? 'badge-ok' : res.redos.risk === 'caution' ? 'badge-warn' : 'badge-err';
          metaRow.appendChild(h('span', { class: `badge ${riskCls}` }, `ReDoS Risk: ${res.redos.risk.toUpperCase()}`));

          renderHighlighted(textIn.value, res.matches);
          replacePre.textContent = res.replaced ?? '';

          redosBox.textContent = '';
          for (const f of res.redos.findings) {
            const cls = res.redos.risk === 'high' ? 'critical' : res.redos.risk === 'caution' ? 'warning' : 'pass';
            redosBox.appendChild(h('div', { class: `finding ${cls}` }, f));
          }

          explainBox.textContent = '';
          for (const tok of res.explanation) {
            explainBox.appendChild(
              h(
                'div',
                { class: 'row-between', style: { padding: '5px 8px', background: 'var(--bg-input)', borderRadius: '6px', border: '1px solid var(--border)' } },
                h('code', { class: 'mono', style: { color: 'var(--accent)', fontWeight: '700' } }, tok.token),
                h('span', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, tok.description),
              ),
            );
          }
        } catch (err) {
          metaRow.textContent = '';
          metaRow.appendChild(h('span', { class: 'badge badge-err' }, err.message));
          toast(err.message, 'err');
        }
      }

      async function loadPresets() {
        try {
          const { presets } = await api('/api/regex/presets');
          presetRow.textContent = '';
          for (const p of presets) {
            presetRow.appendChild(
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  onClick: () => {
                    patternIn.value = p.pattern;
                    flagsIn.value = p.flags;
                    textIn.value = p.sample;
                    void runRegex();
                  },
                },
                p.name,
              ),
            );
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
          { class: 'card' },
          h('div', { class: 'row' }, patternIn, flagsIn, h('button', { type: 'button', class: 'btn btn-primary', onClick: runRegex }, 'Test Regex')),
          h('div', { class: 'row' }, h('span', { style: { fontSize: '11.5px', color: 'var(--text-dim)' } }, 'Presets:'), presetRow),
          metaRow,
          h('div', { class: 'grid-2' }, h('div', {}, h('label', { class: 'field-label' }, 'Test String'), textIn), h('div', {}, h('label', { class: 'field-label' }, 'Highlighted Matches'), highlightBox)),
          h('div', {}, h('label', { class: 'field-label' }, 'Replace Pattern'), replaceIn),
          replacePre,
        ),
        h(
          'div',
          { class: 'grid-2' },
          h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'ReDoS Static Security Analysis'), redosBox),
          h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Token-by-Token Explanation'), explainBox),
        ),
      );

      root.appendChild(layout);
      void loadPresets();
      void runRegex();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 8. Visual Composable Data Pipeline Lab ("Recipes")
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'pipeline-lab',
    group: 'Data & Code',
    name: 'Pipeline Lab',
    icon: '⛓',
    subtitle: 'Chain encoding, compression, JSONPath, YAML, Regex & crypto steps with live trace',
    keywords: ['pipeline', 'recipe', 'cyberchef', 'chain', 'transform', 'workflow'],
    render(root) {
      let opsCatalog = [];
      let steps = [
        { op: 'base64_decode', enabled: true },
        { op: 'json_sort', enabled: true },
        { op: 'json_to_yaml', enabled: true },
      ];

      const inputArea = h('textarea', {
        rows: 5,
        value: btoa('{"z_mode":"offline","a_tool":"DevAnvil","deps":0,"features":["mock","jwt","pipeline"]}'),
      });
      const opSelect = h('select', { style: { flex: '1' } });
      const stepsBox = h('div', { class: 'stack' });
      const finalOut = h('pre', { class: 'code-box', style: { minHeight: '160px' } }, '');
      const traceBox = h('div', { class: 'stack' });

      function renderSteps() {
        stepsBox.textContent = '';
        steps.forEach((step, idx) => {
          const meta = opsCatalog.find((o) => o.id === step.op) || { label: step.op };
          const row = h(
            'div',
            { class: 'list-item' },
            h(
              'div',
              { class: 'row-between' },
              h('div', { class: 'row' }, h('span', { class: 'badge badge-subtle' }, `#${idx + 1}`), h('strong', {}, meta.label)),
              h(
                'div',
                { class: 'row' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    disabled: idx === 0,
                    onClick: () => {
                      const tmp = steps[idx - 1];
                      steps[idx - 1] = steps[idx];
                      steps[idx] = tmp;
                      renderSteps();
                      void executePipeline();
                    },
                  },
                  '↑',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    disabled: idx === steps.length - 1,
                    onClick: () => {
                      const tmp = steps[idx + 1];
                      steps[idx + 1] = steps[idx];
                      steps[idx] = tmp;
                      renderSteps();
                      void executePipeline();
                    },
                  },
                  '↓',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-danger btn-xs',
                    onClick: () => {
                      steps.splice(idx, 1);
                      renderSteps();
                      void executePipeline();
                    },
                  },
                  'Remove',
                ),
              ),
            ),
            meta.arg1Label
              ? h('input', {
                  type: 'text',
                  class: 'mono',
                  value: step.arg1 || '',
                  placeholder: meta.arg1Label,
                  onInput: (e) => {
                    step.arg1 = e.target.value;
                  },
                })
              : null,
            meta.arg2Label
              ? h('input', {
                  type: 'text',
                  class: 'mono',
                  value: step.arg2 || '',
                  placeholder: meta.arg2Label,
                  onInput: (e) => {
                    step.arg2 = e.target.value;
                  },
                })
              : null,
          );
          stepsBox.appendChild(row);
        });
      }

      async function executePipeline() {
        try {
          const res = await api('/api/pipeline/run', { body: { input: inputArea.value, steps } });
          finalOut.textContent = res.output;
          traceBox.textContent = '';
          for (const st of res.steps) {
            traceBox.appendChild(
              h(
                'div',
                { class: `finding ${st.error ? 'critical' : 'pass'}` },
                h('span', { class: 'mono', style: { fontWeight: '700' } }, `#${st.index + 1} ${st.op}`),
                h('span', { class: 'badge badge-subtle' }, `${st.durationMs}ms`),
                h('span', { class: 'mono', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, st.error ? st.error : st.output.slice(0, 80)),
              ),
            );
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      async function initOps() {
        try {
          const { operations } = await api('/api/pipeline/ops');
          opsCatalog = operations;
          opSelect.textContent = '';
          for (const op of operations) {
            opSelect.appendChild(h('option', { value: op.id }, `[${op.category}] ${op.label}`));
          }
          renderSteps();
          void executePipeline();
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const starterRecipes = [
        {
          label: 'Base64 -> Sort JSON -> YAML',
          input: btoa('{"z_mode":"offline","a_tool":"DevAnvil","deps":0,"studios":13}'),
          steps: [{ op: 'base64_decode', enabled: true }, { op: 'json_sort', enabled: true }, { op: 'json_to_yaml', enabled: true }],
        },
        {
          label: 'Redact Secrets -> Pretty JSON',
          // devanvil-ignore-next-line (intentional demo fixture for Secret Redaction pipeline)
          input: '{"service":"billing","aws":"AKIAIOSFODNN7EXAMPLE","db":"postgres://admin:SecretPass99@db:5432/app"}',
          steps: [{ op: 'redact_secrets', enabled: true }, { op: 'json_pretty', enabled: true }],
        },
        {
          label: 'URL Decode -> JSON -> TS Types',
          input: encodeURIComponent('{"user":{"id":42,"email":"ada@devanvil.local","active":true}}'),
          steps: [{ op: 'url_decode', enabled: true }, { op: 'json_to_ts', enabled: true }],
        },
        {
          label: 'Deduplicate & Sort Lines',
          input: 'zebra\nalpha\nbeta\nalpha\ndelta\nzeta\nbeta',
          steps: [{ op: 'unique_lines', enabled: true }, { op: 'sort_lines', enabled: true }],
        },
      ];

      const recipeBar = h(
        'div',
        { class: 'row' },
        starterRecipes.map((rec) =>
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                inputArea.value = rec.input;
                steps = rec.steps.map((s) => ({ ...s }));
                renderSteps();
                void executePipeline();
              },
            },
            rec.label,
          ),
        ),
      );

      const layout = h(
        'div',
        { class: 'grid-2' },
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Pipeline Input & Starter Recipes'), recipeBar, inputArea),
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Recipe Steps'),
            h(
              'div',
              { class: 'row' },
              opSelect,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  onClick: () => {
                    steps.push({ op: opSelect.value, enabled: true });
                    renderSteps();
                    void executePipeline();
                  },
                },
                '+ Add Step',
              ),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: executePipeline }, 'Run Pipeline'),
            ),
            stepsBox,
          ),
        ),
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'card' },
            h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Final Output'), h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(finalOut.textContent) }, 'Copy')),
            finalOut,
          ),
          h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Step-by-Step Execution Trace'), traceBox),
        ),
      );

      root.appendChild(layout);
      void initOps();
    },
  });
})();

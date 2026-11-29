(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 9. Cron Expression & Timestamp Studio
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'cron-time',
    group: 'Scheduling & Ops',
    name: 'Cron & Time',
    icon: '⏱',
    subtitle: 'Cron expression explainer, next-10 UTC scheduler & Unix Epoch/ISO-8601 inspector',
    keywords: ['cron', 'schedule', 'timestamp', 'epoch', 'unix', 'iso8601', 'time'],
    render(root) {
      const cronIn = h('input', { type: 'text', class: 'mono', value: '*/15 9-17 * * 1-5', style: { flex: '1', fontSize: '15px', fontWeight: '700' } });
      const cronDesc = h('div', { class: 'finding info' }, '');
      const cronRuns = h('pre', { class: 'code-box' }, '');

      async function evalCron() {
        try {
          const res = await api('/api/cron', { body: { expression: cronIn.value, count: 10 } });
          cronDesc.textContent = res.description;
          cronDesc.className = 'finding info';
          cronRuns.textContent = res.nextRuns.map((r, i) => `${String(i + 1).padStart(2, '0')}.  ${r}`).join('\n');
        } catch (err) {
          cronDesc.textContent = err.message;
          cronDesc.className = 'finding critical';
          cronRuns.textContent = '';
        }
      }

      const cronPresets = [
        ['Every 5m', '*/5 * * * *'],
        ['Workdays 9-17', '*/15 9-17 * * 1-5'],
        ['Daily 02:30', '30 2 * * *'],
        ['Weekly Sun', '0 0 * * SUN'],
        ['Monthly 1st', '@monthly'],
      ];

      // Timestamp Studio
      const tsIn = h('input', { type: 'text', class: 'mono', value: 'now', placeholder: 'now, 1795800000, 1795800000000, or 2026-11-28T19:00:00Z', style: { flex: '1' } });
      const tsGrid = h('div', { class: 'kv-grid' });

      async function evalTs() {
        try {
          const res = await api('/api/timestamp', { body: { input: tsIn.value } });
          tsGrid.textContent = '';
          const pairs = [
            ['Detected Format', res.detectedFormat],
            ['ISO-8601 (UTC)', res.isoUtc],
            ['RFC-2822', res.rfc2822],
            ['Unix Seconds', String(res.unixSeconds)],
            ['Unix Milliseconds', String(res.unixMillis)],
            ['Unix Nanoseconds', res.unixNanos],
            ['Relative', res.relative],
            ['Day / ISO Week', `Day ${res.dayOfYear} · W${res.isoWeek}`],
          ];
          for (const [k, v] of pairs) {
            tsGrid.appendChild(
              h(
                'div',
                { class: 'stat-tile', style: { cursor: 'pointer' }, title: 'Click to copy', onClick: () => copyText(v, `Copied ${k}`) },
                h('div', { class: 'stat-label' }, k),
                h('div', { class: 'stat-val' }, v),
              ),
            );
          }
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
          h('h2', { class: 'card-title' }, 'Cron Schedule Studio (UTC)'),
          h('div', { class: 'row' }, cronIn, h('button', { type: 'button', class: 'btn btn-primary', onClick: evalCron }, 'Explain')),
          h(
            'div',
            { class: 'row' },
            cronPresets.map(([label, expr]) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  onClick: () => {
                    cronIn.value = expr;
                    void evalCron();
                  },
                },
                label,
              ),
            ),
          ),
          cronDesc,
          h('label', { class: 'field-label' }, 'Next 10 Scheduled Executions (UTC)'),
          cronRuns,
        ),
        h(
          'div',
          { class: 'card' },
          h('h2', { class: 'card-title' }, 'Timestamp & Epoch Converter'),
          h(
            'div',
            { class: 'row' },
            tsIn,
            h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: evalTs }, 'Inspect'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { tsIn.value = 'now'; void evalTs(); } }, 'Now'),
          ),
          tsGrid,
        ),
      );

      root.appendChild(layout);
      void evalCron();
      void evalTs();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 10. Dev Utilities (CIDR, Chmod Matrix, Color/WCAG Contrast, HTTP Codes)
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'dev-utils',
    group: 'Scheduling & Ops',
    name: 'Network, Chmod & Color',
    icon: '⌘',
    subtitle: 'IPv4 CIDR subnet calculator, Linux chmod matrix, WCAG color contrast & HTTP reference',
    keywords: ['cidr', 'subnet', 'ip', 'chmod', 'permissions', 'color', 'wcag', 'contrast', 'http status'],
    render(root) {
      // --- CIDR ---
      const cidrIn = h('input', { type: 'text', class: 'mono', value: '10.24.0.15/20', style: { flex: '1' } });
      const cidrGrid = h('div', { class: 'kv-grid' });
      async function evalCidr() {
        try {
          const c = await api('/api/utils/cidr', { body: { cidr: cidrIn.value } });
          cidrGrid.textContent = '';
          const items = [
            ['Normalized CIDR', c.cidr],
            ['Subnet Mask', c.subnetMask],
            ['Wildcard Mask', c.wildcardMask],
            ['Network Address', c.networkAddress],
            ['Broadcast', c.broadcastAddress],
            ['Host Range', `${c.firstHost} - ${c.lastHost}`],
            ['Usable Hosts', c.usableHosts.toLocaleString()],
            ['Class / Scope', `Class ${c.ipClass} · ${c.isPrivate ? 'Private' : 'Public'}`],
          ];
          for (const [k, v] of items) {
            cidrGrid.appendChild(h('div', { class: 'stat-tile' }, h('div', { class: 'stat-label' }, k), h('div', { class: 'stat-val' }, v)));
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // --- Chmod interactive matrix ---
      const chmodState = {
        owner: { r: true, w: true, x: true },
        group: { r: true, w: false, x: true },
        others: { r: true, w: false, x: true },
      };
      const chmodResult = h('div', { class: 'row' });

      function refreshChmod() {
        const calc = (g) => (g.r ? 4 : 0) + (g.w ? 2 : 0) + (g.x ? 1 : 0);
        const sym = (g) => `${g.r ? 'r' : '-'}${g.w ? 'w' : '-'}${g.x ? 'x' : '-'}`;
        const octal = `${calc(chmodState.owner)}${calc(chmodState.group)}${calc(chmodState.others)}`;
        const symbolic = `${sym(chmodState.owner)}${sym(chmodState.group)}${sym(chmodState.others)}`;
        chmodResult.textContent = '';
        chmodResult.appendChild(h('span', { class: 'badge badge-ok' }, `Octal: ${octal}`));
        chmodResult.appendChild(h('span', { class: 'badge badge-info' }, `Symbolic: ${symbolic}`));
        chmodResult.appendChild(
          h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(`chmod ${octal} <file>`, 'Copied chmod command') }, `Copy: chmod ${octal}`),
        );
      }

      const chmodTable = h(
        'table',
        { class: 'chmod-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Scope'), h('th', {}, 'Read (4)'), h('th', {}, 'Write (2)'), h('th', {}, 'Execute (1)'))),
        h(
          'tbody',
          {},
          ['owner', 'group', 'others'].map((scope) =>
            h(
              'tr',
              {},
              h('td', { style: { fontWeight: '600', textTransform: 'capitalize' } }, scope),
              ['r', 'w', 'x'].map((perm) =>
                h(
                  'td',
                  {},
                  h('input', {
                    type: 'checkbox',
                    checked: chmodState[scope][perm],
                    onChange: (e) => {
                      chmodState[scope][perm] = e.target.checked;
                      refreshChmod();
                    },
                  }),
                ),
              ),
            ),
          ),
        ),
      );

      // --- Color & WCAG Contrast ---
      const fgIn = h('input', { type: 'text', class: 'mono', value: '#F59E0B', style: { width: '115px' } });
      const bgIn = h('input', { type: 'text', class: 'mono', value: '#0B0D11', style: { width: '115px' } });
      const contrastPreview = h('div', { class: 'contrast-preview' }, h('div', { style: { fontSize: '18px', fontWeight: '700' } }, 'DevAnvil Typography Sample'), h('div', { style: { fontSize: '13px', marginTop: '4px' } }, 'Checking WCAG 2.1 AA / AAA accessibility contrast ratio locally.'));
      const contrastBadges = h('div', { class: 'row' });

      async function evalContrast() {
        try {
          const res = await api('/api/utils/color', { body: { foreground: fgIn.value, background: bgIn.value } });
          contrastPreview.style.color = res.foreground.hex;
          contrastPreview.style.background = res.background.hex;
          contrastBadges.textContent = '';
          contrastBadges.appendChild(h('span', { class: 'badge badge-info' }, `Ratio ${res.ratio}:1`));
          contrastBadges.appendChild(h('span', { class: `badge ${res.aaNormal ? 'badge-ok' : 'badge-err'}` }, `AA Normal ${res.aaNormal ? 'PASS' : 'FAIL'}`));
          contrastBadges.appendChild(h('span', { class: `badge ${res.aaaNormal ? 'badge-ok' : 'badge-warn'}` }, `AAA Normal ${res.aaaNormal ? 'PASS' : 'FAIL'}`));
          contrastBadges.appendChild(h('span', { class: 'badge badge-subtle' }, `${res.foreground.rgbCss} · ${res.foreground.hslCss}`));
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // --- HTTP Status Search ---
      const httpQuery = h('input', { type: 'text', placeholder: 'Filter HTTP status codes (e.g. 429, redirect, timeout)…', onInput: () => void loadHttpStatuses() });
      const httpList = h('div', { class: 'stack', style: { maxHeight: '260px', overflowY: 'auto' } });

      async function loadHttpStatuses() {
        try {
          const res = await api(`/api/utils/http-statuses?q=${encodeURIComponent(httpQuery.value)}`);
          httpList.textContent = '';
          for (const s of res.statuses) {
            const cls = s.code < 200 ? 'badge-info' : s.code < 300 ? 'badge-ok' : s.code < 400 ? 'badge-warn' : 'badge-err';
            httpList.appendChild(
              h(
                'div',
                { class: 'list-item' },
                h('div', { class: 'row' }, h('span', { class: `badge ${cls}` }, String(s.code)), h('strong', {}, s.title)),
                h('div', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, s.description),
              ),
            );
          }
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
          h('h2', { class: 'card-title' }, 'IPv4 CIDR Subnet Calculator'),
          h('div', { class: 'row' }, cidrIn, h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: evalCidr }, 'Calculate')),
          cidrGrid,
        ),
        h(
          'div',
          { class: 'card' },
          h('h2', { class: 'card-title' }, 'Linux chmod Permission Matrix'),
          chmodTable,
          chmodResult,
        ),
        h(
          'div',
          { class: 'card' },
          h('h2', { class: 'card-title' }, 'Color Converter & WCAG 2.1 Contrast Checker'),
          h('div', { class: 'row' }, h('span', { style: { fontSize: '12px' } }, 'FG:'), fgIn, h('span', { style: { fontSize: '12px' } }, 'BG:'), bgIn, h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: evalContrast }, 'Check')),
          contrastPreview,
          contrastBadges,
        ),
        h(
          'div',
          { class: 'card' },
          h('h2', { class: 'card-title' }, 'HTTP Status Code Reference'),
          httpQuery,
          httpList,
        ),
      );

      root.appendChild(layout);
      void evalCidr();
      refreshChmod();
      void evalContrast();
      void loadHttpStatuses();
    },
  });
})();

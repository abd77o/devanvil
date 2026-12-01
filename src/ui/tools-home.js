(function () {
  'use strict';
  const { h, api, selectTool, registerTool } = window.DevAnvil;

  function metric(value, label, hint) {
    return h('div', { class: 'metric-card' }, h('div', { class: 'metric-value' }, value), h('div', { class: 'metric-label' }, label), h('div', { class: 'metric-hint' }, hint));
  }

  function actionCard(icon, title, subtitle, toolId, tone) {
    return h(
      'button',
      { type: 'button', class: `action-card ${tone || ''}`, onClick: () => selectTool(toolId) },
      h('span', { class: 'action-icon' }, icon),
      h('span', { class: 'action-copy' }, h('span', { class: 'action-title' }, title), h('span', { class: 'action-subtitle' }, subtitle)),
      h('span', { class: 'action-arrow' }, '→'),
    );
  }

  function row(label, value, tone) {
    return h('div', { class: 'status-row' }, h('span', { class: 'status-label' }, label), h('span', { class: `status-value ${tone || ''}` }, value));
  }

  registerTool({
    id: 'control-center',
    group: 'Overview',
    name: 'Control Center',
    icon: '◆',
    subtitle: 'Local-first status, quick actions & sovereign launch path',
    keywords: ['home', 'dashboard', 'overview', 'start', 'launch', 'status', 'devanvil'],
    render(root) {
      const statusBody = h('div', { class: 'status-list' }, row('Endpoint', '127.0.0.1:4321', 'ok'), row('Runtime', 'checking…', ''), row('SSRF Guard', 'checking…', ''), row('Memory', '—', ''));

      api('/api/health')
        .then((health) => {
          const strict = String(health?.security?.ssrfGuard || '').includes('strict');
          const rss = health?.metrics?.memoryRssMb ? `${health.metrics.memoryRssMb} MB` : 'local';
          statusBody.textContent = '';
          const rows = [
            row('Endpoint', '127.0.0.1:4321', 'ok'),
            row('Runtime', health?.nodeVersion || 'Node.js 20+', 'ok'),
            row('SSRF Guard', strict ? 'STRICT' : 'Private allowed', strict ? 'ok' : 'warn'),
            row('Memory', rss, ''),
            row('Telemetry', 'NONE · local-only', 'ok'),
          ];
          rows.forEach((item) => statusBody.appendChild(item));
        })
        .catch(() => {
          statusBody.textContent = '';
          [row('Endpoint', '127.0.0.1:4321', 'ok'), row('Runtime', 'offline-ready', 'ok'), row('Telemetry', 'NONE · local-only', 'ok')].forEach((item) => statusBody.appendChild(item));
        });

      const hero = h(
        'section',
        { class: 'home-hero' },
        h(
          'div',
          { class: 'home-hero-copy' },
          h('div', { class: 'home-eyebrow' }, h('span', { class: 'pulse-dot' }), 'LOCAL-FIRST DEVELOPER OS · v2.1.5'),
          h('h2', { class: 'home-title' }, 'Sovereign tooling for serious developers.'),
          h('p', { class: 'home-lede' }, '18 offline Studios, 16 MCP tools, Secret Guard, JWT, OpenAPI mocks and SQL EXPLAIN — all running on your machine with zero dependencies and zero telemetry.'),
          h(
            'div',
            { class: 'home-cta-row' },
            h('button', { type: 'button', class: 'btn btn-primary btn-lg', onClick: () => selectTool('openapi-mock') }, 'Mount a live mock', h('span', { class: 'btn-kbd' }, '↵')),
            h('button', { type: 'button', class: 'btn btn-lg', onClick: () => selectTool('secret-scanner') }, 'Scan secrets'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onClick: () => document.getElementById('openCmdPalette')?.click() }, 'Command menu', h('span', { class: 'btn-kbd' }, '⌘K')),
          ),
          h('div', { class: 'home-trust-row' }, h('span', { class: 'badge badge-ok' }, '0 deps'), h('span', { class: 'badge badge-ok' }, '100% offline'), h('span', { class: 'badge badge-info' }, 'MIT'), h('span', { class: 'badge badge-warn' }, 'SSRF Strict')),
        ),
        h(
          'div',
          { class: 'home-emblem', 'aria-hidden': 'true' },
          h('div', { class: 'emblem-orbit orbit-a' }),
          h('div', { class: 'emblem-orbit orbit-b' }),
          h('img', { class: 'home-logo', src: '/logo.png', alt: '', width: '156', height: '156' }),
          h('div', { class: 'emblem-caption' }, h('strong', {}, 'DevAnvil'), h('span', {}, 'Your work. Your machine. Your data.')),
        ),
      );

      const metrics = h(
        'section',
        { class: 'home-metrics', 'aria-label': 'DevAnvil at a glance' },
        metric('18', 'Built-in Studios', 'API · JWT · Secrets · Mock · SQL'),
        metric('16', 'MCP Tools', 'Claude · Cursor · Local agents'),
        metric('0', 'Dependencies', 'Pure Node.js 20+ runtime'),
        metric('100%', 'Offline', 'No cloud. No telemetry.'),
      );

      const launch = h(
        'section',
        { class: 'home-grid' },
        h(
          'div',
          { class: 'card launch-card' },
          h('h3', { class: 'card-title' }, 'Your first 60 seconds', h('span', { class: 'badge badge-subtle' }, '3 steps')),
          h(
            'div',
            { class: 'launch-steps' },
            h('button', { type: 'button', class: 'launch-step', onClick: () => selectTool('openapi-mock') }, h('span', { class: 'step-num' }, '1'), h('span', {}, h('strong', {}, 'Paste OpenAPI → get a real mock'), h('small', {}, 'Mount /mock/* routes in one click'))),
            h('button', { type: 'button', class: 'launch-step', onClick: () => selectTool('secret-scanner') }, h('span', { class: 'step-num' }, '2'), h('span', {}, h('strong', {}, 'Redact leaked credentials'), h('small', {}, '.env drift + SARIF-ready Secret Guard'))),
            h('button', { type: 'button', class: 'launch-step', onClick: () => selectTool('workspaces-mcp') }, h('span', { class: 'step-num' }, '3'), h('span', {}, h('strong', {}, 'Wire Claude / Cursor via MCP'), h('small', {}, '16 local tools, no data leaves localhost'))),
          ),
        ),
        h(
          'div',
          { class: 'card status-card' },
          h('h3', { class: 'card-title' }, 'Runtime status', h('span', { class: 'live-badge' }, h('span', { class: 'pulse-dot' }), 'LIVE')),
          statusBody,
          h('div', { class: 'status-foot' }, 'Private by design: localhost only, strict SSRF, no analytics, no external calls unless you explicitly proxy one.'),
        ),
      );

      const actions = h(
        'section',
        { class: 'action-grid', 'aria-label': 'Featured studios' },
        actionCard('↗', 'API Studio', 'CORS-free client, cURL import, codegen & timings', 'api-studio', 'amber'),
        actionCard('🔑', 'JWT Studio', 'Decode, sign & verify 9 algorithms locally', 'jwt-studio', 'cyan'),
        actionCard('{}', 'Data Studio', 'JSON ↔ YAML ↔ TOML ↔ CSV ↔ XML + JSONPath', 'data-studio', 'green'),
        actionCard('◎', 'LLM Token Studio', 'Token cost, context windows & Smart Compactor', 'llm-tokens', 'violet'),
        actionCard('🛡', 'Secret Guard', '18 providers, Shannon entropy & .env drift check', 'secret-scanner', 'red'),
        actionCard('↯', 'Mock & Webhooks', 'Capture webhooks and serve generated mocks', 'mock-webhook', 'amber'),
      );

      root.appendChild(h('div', { class: 'home-wrap' }, hero, metrics, launch, actions));
    },
  });
})();

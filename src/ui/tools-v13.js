(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 15. TLS / X.509 Inspector, GraphQL Studio & RFC 6455 WebSocket Tester
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'tls-gql-ws',
    group: 'Network & API',
    name: 'TLS, GraphQL & WebSocket',
    icon: '🔐',
    subtitle: 'X.509 SSL/TLS Certificate Inspector (Offline PEM + Live), GraphQL Studio & WebSocket Tester',
    keywords: ['tls', 'ssl', 'x509', 'certificate', 'pem', 'graphql', 'introspect', 'websocket', 'ws', 'wss'],
    render(root) {
      let activeTab = 'tls';
      const tabBar = h('div', { class: 'tabs' });
      const paneTls = h('div', { class: 'stack' });
      const paneGql = h('div', { class: 'stack' });
      const paneWs = h('div', { class: 'stack' });

      function parseHeaderLines(text) {
        const out = {};
        for (const line of text.split(/\r?\n/)) {
          const idx = line.indexOf(':');
          if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
        return out;
      }

      // ─── Tab 1: X.509 / TLS Certificate Inspector ─────────────────────────
      const remoteHostIn = h('input', { type: 'text', value: 'example.com', placeholder: 'Domain or HTTPS URL (e.g. github.com)' });
      const remotePortIn = h('input', { type: 'number', value: '443', style: { width: '95px', flexShrink: '0' } });
      const pemArea = h('textarea', {
        rows: 7,
        placeholder: 'Paste one or more -----BEGIN CERTIFICATE----- PEM blocks here for 100% offline inspection…',
      });
      const tlsBadges = h('div', { class: 'row' });
      const tlsOut = h('pre', { class: 'code-box' }, 'Enter a domain for live TLS inspection or paste a PEM certificate for offline X.509 analysis.');

      function renderCertSummary(cert, extraBadges) {
        tlsBadges.textContent = '';
        for (const [cls, text] of extraBadges) {
          tlsBadges.appendChild(h('span', { class: `badge ${cls}` }, text));
        }
        if (cert.expired) tlsBadges.appendChild(h('span', { class: 'badge badge-err' }, `EXPIRED (${cert.daysRemaining}d)`));
        else if (cert.expiringSoon) tlsBadges.appendChild(h('span', { class: 'badge badge-warn' }, `Expiring soon (${cert.daysRemaining}d)`));
        else tlsBadges.appendChild(h('span', { class: 'badge badge-ok' }, `Valid · ${cert.daysRemaining} days left`));
        if (cert.selfSigned) tlsBadges.appendChild(h('span', { class: 'badge badge-warn' }, 'Self-Signed'));
      }

      const inspectRemoteBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: async () => {
            inspectRemoteBtn.disabled = true;
            inspectRemoteBtn.textContent = 'Probing…';
            try {
              const res = await api('/api/tls/inspect-remote', {
                body: { target: remoteHostIn.value.trim(), port: Number(remotePortIn.value) || 443 },
              });
              renderCertSummary(res.leaf, [
                ['badge-info', `${res.tlsProtocol} · ${res.cipherName}`],
                [res.authorized ? 'badge-ok' : 'badge-warn', res.authorized ? 'Trusted Chain' : `Untrusted: ${res.authorizationError || 'unknown'}`],
                ['badge-subtle', `${res.handshakeMs}ms · ${res.chain.length} cert(s)`],
              ]);
              tlsOut.textContent = JSON.stringify(res, null, 2);
              toast(`TLS inspected ${res.host}:${res.port} (${res.tlsProtocol})`, 'ok');
            } catch (err) {
              tlsBadges.textContent = '';
              tlsBadges.appendChild(h('span', { class: 'badge badge-err' }, 'TLS Probe Failed'));
              tlsOut.textContent = err.message;
              toast(err.message, 'err');
            } finally {
              inspectRemoteBtn.disabled = false;
              inspectRemoteBtn.textContent = 'Inspect Live TLS';
            }
          },
        },
        'Inspect Live TLS',
      );

      paneTls.appendChild(
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Live Remote TLS Handshake (SSRF-Guarded)'),
            h('div', { class: 'row' }, remoteHostIn, remotePortIn, inspectRemoteBtn),
            h('label', { class: 'field-label' }, 'Or Inspect PEM Certificate Offline (100% Local)'),
            pemArea,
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
                      const res = await api('/api/tls/inspect-pem', { body: { pem: pemArea.value } });
                      if (res.certificates && res.certificates[0]) {
                        renderCertSummary(res.certificates[0], [['badge-info', `Offline PEM · ${res.count} cert(s)`]]);
                      }
                      tlsOut.textContent = JSON.stringify(res, null, 2);
                      toast(`Parsed ${res.count} X.509 certificate(s) offline`, 'ok');
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Inspect PEM Offline',
              ),
            ),
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Certificate Chain & Security Findings'),
              h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(tlsOut.textContent) }, 'Copy JSON'),
            ),
            tlsBadges,
            tlsOut,
          ),
        ),
      );

      // ─── Tab 2: GraphQL Studio + Introspection ────────────────────────────
      const gqlUrl = h('input', { type: 'text', value: 'https://countries.trevorblades.com/graphql', placeholder: 'https://api.example.com/graphql or {{BASE_URL}}/graphql' });
      const gqlHeaders = h('textarea', { rows: 2, value: 'Accept: application/json', placeholder: 'Authorization: Bearer {{env.API_TOKEN}}' });
      const gqlQuery = h('textarea', {
        rows: 9,
        value: 'query GetCountry($code: ID!) {\n  country(code: $code) {\n    name\n    capital\n    currency\n  }\n}',
      });
      const gqlVars = h('textarea', { rows: 3, value: '{\n  "code": "EG"\n}' });
      const gqlMeta = h('div', { class: 'row' });
      const gqlOut = h('pre', { class: 'code-box' }, 'Run a GraphQL query or click "Introspect Schema" to inspect available types & fields.');

      async function runGraphql(introspect) {
        try {
          const res = await api('/api/graphql', {
            body: {
              url: gqlUrl.value.trim(),
              headers: parseHeaderLines(gqlHeaders.value),
              query: gqlQuery.value,
              variables: gqlVars.value,
              introspect,
              useEnvironment: true,
            },
          });
          gqlMeta.textContent = '';
          gqlMeta.appendChild(h('span', { class: `badge ${res.status < 400 ? 'badge-ok' : 'badge-err'}` }, `HTTP ${res.status}`));
          gqlMeta.appendChild(h('span', { class: 'badge badge-info' }, `${res.timings.totalMs}ms`));
          try {
            gqlOut.textContent = JSON.stringify(JSON.parse(res.body), null, 2);
          } catch {
            gqlOut.textContent = res.body;
          }
          toast(introspect ? 'Schema introspection complete!' : `GraphQL HTTP ${res.status} (${res.timings.totalMs}ms)`, 'ok');
        } catch (err) {
          gqlMeta.textContent = '';
          gqlMeta.appendChild(h('span', { class: 'badge badge-err' }, 'GraphQL Failed'));
          gqlOut.textContent = err.message;
          toast(err.message, 'err');
        }
      }

      paneGql.appendChild(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row' },
            gqlUrl,
            h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => runGraphql(false) }, 'Execute Query'),
            h('button', { type: 'button', class: 'btn btn-sm', onClick: () => runGraphql(true) }, 'Introspect Schema'),
          ),
          h(
            'div',
            { class: 'grid-2' },
            h(
              'div',
              { class: 'stack' },
              h('label', { class: 'field-label' }, 'Query / Mutation'),
              gqlQuery,
              h('label', { class: 'field-label' }, 'Variables (JSON)'),
              gqlVars,
              h('label', { class: 'field-label' }, 'Headers (supports {{VAR}} & {{env.SECRET}})'),
              gqlHeaders,
            ),
            h(
              'div',
              { class: 'stack' },
              h(
                'div',
                { class: 'row-between' },
                h('label', { class: 'field-label' }, 'GraphQL Response'),
                h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(gqlOut.textContent) }, 'Copy'),
              ),
              gqlMeta,
              gqlOut,
            ),
          ),
        ),
      );

      // ─── Tab 3: RFC 6455 WebSocket Live Tester ────────────────────────────
      const wsUrl = h('input', { type: 'text', value: 'wss://echo.websocket.events', placeholder: 'wss://echo.websocket.events or ws://{{HOST}}/ws' });
      const wsHeaders = h('textarea', { rows: 2, placeholder: 'Authorization: Bearer {{env.WS_TOKEN}}' });
      const wsMsgs = h('textarea', { rows: 5, value: '{"type":"ping","from":"DevAnvil"}\nHello WebSocket!' });
      const wsDuration = h('input', { type: 'number', value: '2500', style: { width: '110px' } });
      const wsMeta = h('div', { class: 'row' });
      const wsOut = h('pre', { class: 'code-box' }, 'Connect to any ws:// or wss:// endpoint, send test frames (1 message per line), and capture responses with millisecond timing.');

      const wsBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: async () => {
            wsBtn.disabled = true;
            wsBtn.textContent = 'Probing…';
            try {
              const messages = wsMsgs.value.split(/\r?\n/).filter((l) => l.length > 0);
              const res = await api('/api/proxy/ws', {
                body: {
                  url: wsUrl.value.trim(),
                  headers: parseHeaderLines(wsHeaders.value),
                  messages,
                  maxMessages: 20,
                  maxDurationMs: Number(wsDuration.value) || 2500,
                  useEnvironment: true,
                },
              });
              wsMeta.textContent = '';
              wsMeta.appendChild(h('span', { class: 'badge badge-ok' }, `Connected in ${res.connectMs}ms`));
              wsMeta.appendChild(h('span', { class: 'badge badge-info' }, `${res.messages.length} frame(s) · ${res.totalMs}ms`));
              wsMeta.appendChild(h('span', { class: 'badge badge-subtle' }, `stop: ${res.stoppedReason}`));
              wsOut.textContent = res.messages.length
                ? res.messages.map((m) => `[+${m.deltaMs}ms] ${m.direction === 'sent' ? '-> SENT' : '<- RECV'} (${m.opcode}) ${m.data}`).join('\n')
                : '(connected cleanly, 0 frames received before timeout)';
              toast(`WebSocket probe completed (${res.messages.length} frame(s))`, 'ok');
            } catch (err) {
              wsMeta.textContent = '';
              wsMeta.appendChild(h('span', { class: 'badge badge-err' }, 'WebSocket Failed'));
              wsOut.textContent = err.message;
              toast(err.message, 'err');
            } finally {
              wsBtn.disabled = false;
              wsBtn.textContent = 'Connect & Probe';
            }
          },
        },
        'Connect & Probe',
      );

      paneWs.appendChild(
        h(
          'div',
          { class: 'card' },
          h('div', { class: 'row' }, wsUrl, h('span', { style: { fontSize: '12px', color: 'var(--text-dim)' } }, 'Max ms:'), wsDuration, wsBtn),
          h(
            'div',
            { class: 'grid-2' },
            h(
              'div',
              { class: 'stack' },
              h('label', { class: 'field-label' }, 'Outbound Messages (one frame per line)'),
              wsMsgs,
              h('label', { class: 'field-label' }, 'Custom Upgrade Headers'),
              wsHeaders,
            ),
            h(
              'div',
              { class: 'stack' },
              h(
                'div',
                { class: 'row-between' },
                h('label', { class: 'field-label' }, 'Live Frame Timeline'),
                h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(wsOut.textContent) }, 'Copy'),
              ),
              wsMeta,
              wsOut,
            ),
          ),
        ),
      );

      // Tabs wiring
      function showTab(id) {
        activeTab = id;
        paneTls.style.display = id === 'tls' ? '' : 'none';
        paneGql.style.display = id === 'gql' ? '' : 'none';
        paneWs.style.display = id === 'ws' ? '' : 'none';
        Array.from(tabBar.children).forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === id));
      }

      [
        ['tls', 'TLS / X.509 Inspector'],
        ['gql', 'GraphQL Studio'],
        ['ws', 'WebSocket Live Tester'],
      ].forEach(([id, label]) => {
        tabBar.appendChild(
          h('button', { type: 'button', class: `tab-btn ${activeTab === id ? 'active' : ''}`, 'data-tab': id, onClick: () => showTab(id) }, label),
        );
      });

      root.appendChild(h('div', { class: 'stack' }, tabBar, paneTls, paneGql, paneWs));
      showTab('tls');
    },
  });
})();

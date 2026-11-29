(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 18. Contract Drift, Traffic Recorder, OAuth2 PKCE & Protobuf Wire Inspector
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'contract-auth-proto',
    group: 'Performance & DB',
    name: 'Contract, Auth & Protobuf',
    icon: '🛰️',
    subtitle: 'OpenAPI Contract Drift Detector + Traffic Recorder -> OpenAPI/Mocks + OAuth 2.0/OIDC PKCE + Protobuf Wire Decoder',
    keywords: ['contract', 'drift', 'openapi', 'recorder', 'oauth', 'oidc', 'pkce', 'protobuf', 'proto', 'grpc', 'wire'],
    render(root) {
      let activeTab = 'contract';
      const tabBar = h('div', { class: 'tabs' });
      const paneContract = h('div', { class: 'stack' });
      const paneOAuth = h('div', { class: 'stack' });
      const paneProto = h('div', { class: 'stack' });

      // ─── Tab 1: OpenAPI Contract Drift Detector & Live Traffic Recorder ───
      const sampleSpec = [
        'openapi: 3.0.3',
        'info:',
        '  title: Orders API',
        '  version: 1.0.0',
        'paths:',
        '  /orders/{id}:',
        '    get:',
        '      responses:',
        '        "200":',
        '          content:',
        '            application/json:',
        '              schema:',
        '                type: object',
        '                required: [id, status, amount]',
        '                properties:',
        '                  id: { type: integer }',
        '                  status: { type: string, enum: [pending, paid, shipped] }',
        '                  amount: { type: number }',
        '                  customerEmail: { type: string, format: email }',
      ].join('\n');

      const sampleResp = JSON.stringify(
        {
          id: 'ord-42',
          status: 'cancelled',
          customerEmail: 'not-an-email',
          extraInternalFlag: true,
        },
        null,
        2,
      );

      const driftMethod = h(
        'select',
        { style: { width: '95px', flexShrink: '0' } },
        ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => h('option', { value: m }, m)),
      );
      const driftPath = h('input', { type: 'text', value: '/orders/42', placeholder: '/orders/42' });
      const driftStatus = h('input', { type: 'number', value: '200', style: { width: '80px' } });
      const driftSpecIn = h('textarea', { rows: 10, value: sampleSpec });
      const driftBodyIn = h('textarea', { rows: 10, value: sampleResp });
      const driftBadges = h('div', { class: 'row' });
      const driftIssuesBox = h('div', { class: 'stack' });

      async function runContractCheck() {
        try {
          const rep = await api('/api/contract/check', {
            body: {
              spec: driftSpecIn.value,
              method: driftMethod.value,
              path: driftPath.value.trim(),
              status: Number(driftStatus.value) || 200,
              body: driftBodyIn.value,
            },
          });
          driftBadges.textContent = '';
          driftBadges.appendChild(h('span', { class: rep.compatible ? 'badge badge-ok' : 'badge badge-err' }, rep.compatible ? 'COMPATIBLE' : 'BREAKING DRIFT'));
          driftBadges.appendChild(h('span', { class: 'badge badge-info' }, `Score ${rep.score}/100`));
          driftBadges.appendChild(h('span', { class: rep.summary.breaking ? 'badge badge-err' : 'badge badge-ok' }, `${rep.summary.breaking} breaking`));
          driftBadges.appendChild(h('span', { class: rep.summary.warning ? 'badge badge-warn' : 'badge badge-subtle' }, `${rep.summary.warning} warnings`));

          driftIssuesBox.textContent = '';
          if (!rep.issues.length) {
            driftIssuesBox.appendChild(h('div', { class: 'finding pass' }, `Response matches "${rep.matchedTemplate}" with zero contract drift!`));
          } else {
            for (const iss of rep.issues) {
              const cls = iss.severity === 'breaking' ? 'fail' : 'warn';
              driftIssuesBox.appendChild(
                h(
                  'div',
                  { class: `finding ${cls}` },
                  h('span', { class: iss.severity === 'breaking' ? 'badge badge-err' : 'badge badge-warn' }, iss.code),
                  ` ${iss.message}`,
                ),
              );
            }
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // Traffic Recorder Panel
      const recBadge = h('span', { class: 'badge badge-subtle' }, '0 captured');
      const recOut = h('pre', { class: 'code-box' }, 'Send requests via API Studio — DevAnvil automatically records them (with Authorization/Cookie redacted) so you can infer OpenAPI 3.0, mount Live Mocks, or save a Collection in 1 click.');

      async function refreshRecorder() {
        try {
          const data = await api('/api/recorder');
          recBadge.textContent = `${data.entries.length} captured (${data.enabled ? 'ON' : 'PAUSED'})`;
          if (data.entries.length) {
            recOut.textContent = JSON.stringify(
              data.entries.slice(0, 10).map((e) => ({
                method: e.method,
                pathname: e.pathname,
                status: e.status,
                durationMs: e.durationMs,
                recordedAt: e.recordedAt,
              })),
              null,
              2,
            );
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      paneContract.appendChild(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('h2', { class: 'card-title' }, 'OpenAPI Contract Drift Detector'),
            h('div', { class: 'row' }, driftMethod, driftPath, driftStatus, h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: runContractCheck }, 'Check Drift')),
          ),
          h('div', { class: 'grid-2' }, driftSpecIn, driftBodyIn),
          driftBadges,
          driftIssuesBox,
        ),
      );

      paneContract.appendChild(
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('div', { class: 'row' }, h('h2', { class: 'card-title' }, 'Live Traffic Recorder -> OpenAPI / Mocks / Collection'), recBadge),
            h(
              'div',
              { class: 'row' },
              h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onClick: refreshRecorder }, 'Refresh'),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-xs btn-primary',
                  onClick: async () => {
                    try {
                      const res = await api('/api/recorder/export', { body: { mode: 'openapi' } });
                      recOut.textContent = JSON.stringify(res.spec, null, 2);
                      await copyText(recOut.textContent, 'Inferred OpenAPI 3.0.3 copied to clipboard!');
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Infer OpenAPI 3.0',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-xs',
                  onClick: async () => {
                    try {
                      const res = await api('/api/recorder/export', { body: { mode: 'mocks' } });
                      toast(`Mounted ${res.mountedCount} recorded route(s) at /mock/*`, 'ok');
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Mount as Mocks',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-xs',
                  onClick: async () => {
                    try {
                      const res = await api('/api/recorder/export', { body: { mode: 'collection' } });
                      toast(`Saved ${res.requestCount} recorded request(s) to Workspace Collection`, 'ok');
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Save Collection',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-xs btn-ghost',
                  onClick: async () => {
                    try {
                      await api('/api/recorder', { method: 'DELETE' });
                      recOut.textContent = 'Recorder cleared.';
                      await refreshRecorder();
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Clear',
              ),
            ),
          ),
          recOut,
        ),
      );

      // ─── Tab 2: OAuth 2.0 / OIDC PKCE Studio & Callback Debugger ──────────
      const authEpIn = h('input', { type: 'text', value: 'https://auth.example.com/oauth2/authorize', placeholder: 'Authorization Endpoint URL' });
      const clientIdIn = h('input', { type: 'text', value: 'devanvil-cli', placeholder: 'client_id' });
      const redirectIn = h('input', { type: 'text', value: 'http://localhost:4321/callback', placeholder: 'redirect_uri' });
      const scopeIn = h('input', { type: 'text', value: 'openid profile email', placeholder: 'scope' });
      const pkceOut = h('pre', { class: 'code-box' }, '');
      let lastPkce = null;

      async function generatePkce() {
        try {
          const b = await api('/api/oauth/pkce', {
            body: {
              authorizationEndpoint: authEpIn.value.trim(),
              clientId: clientIdIn.value.trim(),
              redirectUri: redirectIn.value.trim(),
              scope: scopeIn.value.trim(),
            },
          });
          lastPkce = b;
          pkceOut.textContent = JSON.stringify(b, null, 2);
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const callbackIn = h('textarea', {
        rows: 3,
        placeholder: 'Paste OAuth redirect callback URL (e.g. http://localhost:4321/callback?code=abc&state=...&id_token=eyJ...)',
      });
      const callbackFindings = h('div', { class: 'stack' });
      const callbackJson = h('pre', { class: 'code-box' }, 'Paste a callback URL and click "Analyze Callback" to verify state, PKCE S256 verifier/challenge, nonce, and decode JWT id_token.');

      paneOAuth.appendChild(
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'RFC 7636 PKCE (S256) Generator'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: generatePkce }, 'Regenerate PKCE'),
            ),
            authEpIn,
            h('div', { class: 'grid-2' }, clientIdIn, redirectIn),
            scopeIn,
            pkceOut,
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'OAuth / OIDC Callback & Token Debugger'),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: async () => {
                    try {
                      const rep = await api('/api/oauth/analyze-callback', {
                        body: {
                          callbackUrl: callbackIn.value,
                          expectedState: lastPkce ? lastPkce.state : undefined,
                          expectedNonce: lastPkce ? lastPkce.nonce : undefined,
                          codeVerifier: lastPkce ? lastPkce.codeVerifier : undefined,
                          codeChallenge: lastPkce ? lastPkce.codeChallenge : undefined,
                        },
                      });
                      callbackFindings.textContent = '';
                      for (const f of rep.securityFindings || []) {
                        callbackFindings.appendChild(h('div', { class: `finding ${f.severity}` }, f.message));
                      }
                      callbackJson.textContent = JSON.stringify(rep, null, 2);
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Analyze Callback',
              ),
            ),
            callbackIn,
            callbackFindings,
            callbackJson,
          ),
        ),
      );

      // ─── Tab 3: Zero-Dependency Protobuf Binary Wire Decoder ──────────────
      // Sample message: { id: 150 (varint), name: "DevAnvil", active: true } -> 08 96 01 12 08 446576416e76696c 18 01
      const sampleProtoHex = '0896011208446576416e76696c1801';
      const sampleProtoSchema = [
        'syntax = "proto3";',
        'message ServiceStatus {',
        '  int32 id = 1;',
        '  string name = 2;',
        '  bool active = 3;',
        '}',
      ].join('\n');

      const protoPayloadIn = h('textarea', { rows: 4, value: sampleProtoHex, placeholder: 'Paste Protobuf binary payload as Hex or Base64…' });
      const protoSchemaIn = h('textarea', { rows: 8, value: sampleProtoSchema, placeholder: 'Optional .proto schema to map field numbers to names & types…' });
      const protoOut = h('pre', { class: 'code-box' }, '');

      async function runProtoDecode() {
        try {
          const res = await api('/api/protobuf/decode', {
            body: {
              input: protoPayloadIn.value.trim(),
              protoSchema: protoSchemaIn.value.trim() || undefined,
            },
          });
          protoOut.textContent = JSON.stringify(res, null, 2);
        } catch (err) {
          protoOut.textContent = err.message;
          toast(err.message, 'err');
        }
      }

      paneProto.appendChild(
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Protobuf Wire Payload (Hex or Base64)'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: runProtoDecode }, 'Decode Wire'),
            ),
            protoPayloadIn,
            h('label', { class: 'field-label' }, 'Optional .proto Schema (auto-maps field names, bool, sint ZigZag, float/double)'),
            protoSchemaIn,
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Decoded Wire Fields & Mapped Object'),
              h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(protoOut.textContent) }, 'Copy JSON'),
            ),
            protoOut,
          ),
        ),
      );

      function showTab(id) {
        activeTab = id;
        paneContract.style.display = id === 'contract' ? '' : 'none';
        paneOAuth.style.display = id === 'oauth' ? '' : 'none';
        paneProto.style.display = id === 'proto' ? '' : 'none';
        Array.from(tabBar.children).forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
      }

      [
        ['contract', 'OpenAPI Contract Drift & Recorder'],
        ['oauth', 'OAuth 2.0 / OIDC PKCE Debugger'],
        ['proto', 'Protobuf Wire Decoder'],
      ].forEach(([id, label]) => {
        tabBar.appendChild(h('button', { type: 'button', class: `tab-btn ${activeTab === id ? 'active' : ''}`, 'data-tab': id, onClick: () => showTab(id) }, label));
      });

      root.appendChild(h('div', { class: 'stack' }, tabBar, paneContract, paneOAuth, paneProto));
      showTab('contract');
      void runContractCheck();
      void refreshRecorder();
      void generatePkce();
      void runProtoDecode();
    },
  });
})();

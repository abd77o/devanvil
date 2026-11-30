(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool, openInApiStudio, consumePendingApiRequest } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 1. CORS-Free API Studio
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'api-studio',
    group: 'Network & API',
    name: 'API Studio',
    icon: '⚡',
    subtitle: 'CORS-free HTTP client with timings, cURL import & multi-language codegen',
    keywords: ['http', 'rest', 'postman', 'curl', 'fetch', 'request', 'proxy', 'api'],
    render(root) {
      const pending = consumePendingApiRequest ? consumePendingApiRequest() : null;
      let method = pending?.method || 'GET';
      let respTab = 'body';
      let codeLang = 'curl';
      let lastResponse = null;
      let lastSnippets = null;

      function loadHistory() {
        try {
          return JSON.parse(localStorage.getItem('devanvil.apiHistory') || '[]');
        } catch {
          return [];
        }
      }
      function saveHistory(entry) {
        const list = loadHistory().filter((x) => !(x.method === entry.method && x.url === entry.url));
        list.unshift(entry);
        try {
          localStorage.setItem('devanvil.apiHistory', JSON.stringify(list.slice(0, 12)));
        } catch {
          // Ignore storage quota or sandboxed iframe restrictions
        }
        renderHistory();
      }

      const methodSel = h(
        'select',
        { style: { width: '115px', flexShrink: '0', fontFamily: 'var(--font-mono)', fontWeight: '700' }, onChange: (e) => { method = e.target.value; } },
        ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => h('option', { value: m, selected: m === method }, m)),
      );
      const urlInput = h('input', {
        type: 'text',
        value: pending?.url || 'https://httpbin.org/json',
        placeholder: 'https://api.example.com/v1/resource or {{BASE_URL}}/mock/users',
        class: 'mono',
        style: { flex: '1' },
      });
      const sendBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: sendRequest }, 'Send Request');
      const sseBtn = h('button', { type: 'button', class: 'btn btn-sm', onClick: sendSseStream }, 'SSE Stream (TTFT)');
      const recordMockChk = h('input', { type: 'checkbox' });
      const envSelect = h('select', { style: { width: '160px' }, onChange: async (e) => {
        if (!e.target.value) return;
        try {
          await api('/api/workspace/environments/active', { body: { id: e.target.value } });
          toast('Active environment switched', 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      } });

      async function loadEnvironments() {
        try {
          const data = await api('/api/workspace');
          const ws = data.workspace;
          envSelect.textContent = '';
          for (const env of ws.environments || []) {
            envSelect.appendChild(h('option', { value: env.id, selected: env.id === ws.activeEnvironmentId }, `Env: ${env.name}`));
          }
        } catch { /* ignore */ }
      }

      async function saveToCollection() {
        try {
          await api('/api/workspace/collections', {
            body: {
              request: {
                name: `${method} ${urlInput.value.trim().slice(0, 40)}`,
                method,
                url: urlInput.value.trim(),
                headers: buildEffectiveHeaders(),
                body: bodyArea.value,
              },
            },
          });
          toast('Saved request to Workspace Collection!', 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const initialHeadersText = pending?.headers
        ? Object.entries(pending.headers).map(([k, v]) => `${k}: ${v}`).join('\n')
        : 'Accept: application/json\nUser-Agent: DevAnvil/2.1';

      const headersArea = h('textarea', {
        rows: 5,
        value: initialHeadersText,
        placeholder: 'Header-Name: value (one per line)',
      });
      const bodyArea = h('textarea', {
        rows: 6,
        value: pending?.body !== undefined ? pending.body : '{\n  "tool": "DevAnvil",\n  "offline": true\n}',
        placeholder: 'Request body (JSON, text, form data)…',
      });
      const curlImportInput = h('input', {
        type: 'text',
        class: 'mono',
        placeholder: 'Paste a curl command to import… e.g. curl -X POST https://httpbin.org/post -H "Content-Type: application/json" -d \'{"ok":1}\'',
      });

      // Auth helper bar
      const authTypeSel = h(
        'select',
        { style: { width: '140px' } },
        [
          ['none', 'Auth: None'],
          ['bearer', 'Bearer Token'],
          ['apikey', 'X-API-Key'],
          ['basic', 'Basic Auth (u:p)'],
        ].map(([v, l]) => h('option', { value: v }, l)),
      );
      const authValInput = h('input', { type: 'password', class: 'mono', placeholder: 'Token, API key, or user:pass (injected into request headers)', style: { flex: '1' } });
      const historyRow = h('div', { class: 'row' });

      function renderHistory() {
        const list = loadHistory();
        historyRow.textContent = '';
        if (!list.length) {
          historyRow.appendChild(h('span', { style: { fontSize: '11.5px', color: 'var(--text-dim)' } }, 'No recent requests yet'));
          return;
        }
        for (const item of list.slice(0, 6)) {
          historyRow.appendChild(
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs mono',
                onClick: () => {
                  method = item.method;
                  methodSel.value = item.method;
                  urlInput.value = item.url;
                  headersArea.value = item.headers || '';
                  bodyArea.value = item.body || '';
                  void refreshCodegen();
                },
              },
              `${item.method} ${item.url.replace(/^https?:\/\//, '').slice(0, 28)}`,
            ),
          );
        }
      }

      function utf8ToBase64(str) {
        const bytes = new TextEncoder().encode(str);
        let bin = '';
        for (const b of bytes) bin += String.fromCharCode(b);
        return btoa(bin);
      }

      function buildEffectiveHeaders() {
        const hdrs = parseHeadersText(headersArea.value);
        const aType = authTypeSel.value;
        const aVal = authValInput.value.trim();
        if (aType === 'bearer' && aVal) hdrs['Authorization'] = `Bearer ${aVal}`;
        else if (aType === 'apikey' && aVal) hdrs['X-API-Key'] = aVal;
        else if (aType === 'basic' && aVal) hdrs['Authorization'] = `Basic ${utf8ToBase64(aVal)}`;
        return hdrs;
      }

      const statusMeta = h('div', { class: 'row' });
      const responseContent = h('pre', { class: 'code-box' }, 'Send a request to inspect status, headers, response body & timings.');
      const codeOutput = h('pre', { class: 'code-box' }, '');

      function parseHeadersText(text) {
        const out = {};
        for (const line of text.split('\n')) {
          const idx = line.indexOf(':');
          if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
        return out;
      }

      async function refreshCodegen() {
        try {
          lastSnippets = await api('/api/curl/generate', {
            body: { method, url: urlInput.value, headers: buildEffectiveHeaders(), body: bodyArea.value },
          });
          codeOutput.textContent = lastSnippets[codeLang] || '';
        } catch (err) {
          codeOutput.textContent = `Error: ${err.message}`;
        }
      }

      function renderResponseView() {
        if (!lastResponse) return;
        statusMeta.textContent = '';
        const ok = lastResponse.status >= 200 && lastResponse.status < 300;
        const warn = lastResponse.status >= 300 && lastResponse.status < 400;
        statusMeta.appendChild(
          h('span', { class: `badge ${ok ? 'badge-ok' : warn ? 'badge-warn' : 'badge-err'}` }, `${lastResponse.status} ${lastResponse.statusText}`),
        );
        statusMeta.appendChild(h('span', { class: 'badge badge-subtle' }, `Total ${lastResponse.timings.totalMs}ms`));
        statusMeta.appendChild(h('span', { class: 'badge badge-subtle' }, `TTFB ${lastResponse.timings.ttfbMs}ms`));
        statusMeta.appendChild(h('span', { class: 'badge badge-subtle' }, `${lastResponse.sizeBytes.toLocaleString()} B`));
        if (lastResponse.redirects > 0) {
          statusMeta.appendChild(h('span', { class: 'badge badge-info' }, `${lastResponse.redirects} redirect(s)`));
        }
        if (Array.isArray(lastResponse.warnings) && lastResponse.warnings.length > 0) {
          statusMeta.appendChild(
            h(
              'span',
              {
                class: 'badge badge-warn',
                title: lastResponse.warnings.join(' | '),
              },
              `${lastResponse.warnings.length} warning(s)`,
            ),
          );
        }

        if (respTab === 'headers') {
          responseContent.textContent = Object.entries(lastResponse.headers)
            .map(([k, v]) => `${k}: ${v}`)
            .join('\n');
        } else if (respTab === 'timings') {
          responseContent.textContent = JSON.stringify(
            {
              finalUrl: lastResponse.finalUrl,
              contentType: lastResponse.contentType,
              sizeBytes: lastResponse.sizeBytes,
              timings: lastResponse.timings,
              ...(Array.isArray(lastResponse.warnings) && lastResponse.warnings.length > 0
                ? { warnings: lastResponse.warnings }
                : {}),
            },
            null,
            2,
          );
        } else {
          try {
            const parsed = JSON.parse(lastResponse.body);
            responseContent.textContent = JSON.stringify(parsed, null, 2);
          } catch {
            responseContent.textContent = lastResponse.body || '(empty response body)';
          }
        }
      }

      async function sendRequest() {
        sendBtn.disabled = true;
        sendBtn.textContent = 'Sending…';
        try {
          lastResponse = await api('/api/proxy', {
            body: {
              method,
              url: urlInput.value.trim(),
              headers: buildEffectiveHeaders(),
              body: bodyArea.value,
              useEnvironment: true,
              recordAsMock: recordMockChk.checked,
            },
          });
          saveHistory({ method, url: urlInput.value.trim(), headers: headersArea.value, body: bodyArea.value });
          renderResponseView();
          await refreshCodegen();
          if (lastResponse.recordedMockPath) {
            toast(`Recorded live mock at ${lastResponse.recordedMockPath}!`, 'ok');
          } else {
            toast(`Received HTTP ${lastResponse.status} in ${lastResponse.timings.totalMs}ms`, 'ok');
          }
        } catch (err) {
          statusMeta.textContent = '';
          statusMeta.appendChild(h('span', { class: 'badge badge-err' }, 'Request Blocked / Failed'));
          responseContent.textContent = err.message;
          toast(err.message, 'err');
        } finally {
          sendBtn.disabled = false;
          sendBtn.textContent = 'Send Request';
        }
      }

      async function sendSseStream() {
        sseBtn.disabled = true;
        sseBtn.textContent = 'Streaming…';
        try {
          const res = await api('/api/proxy/sse', {
            body: {
              method,
              url: urlInput.value.trim(),
              headers: buildEffectiveHeaders(),
              body: bodyArea.value,
              useEnvironment: true,
              maxEvents: 30,
              maxDurationMs: 6000,
            },
          });
          statusMeta.textContent = '';
          statusMeta.appendChild(h('span', { class: 'badge badge-ok' }, `SSE HTTP ${res.status}`));
          statusMeta.appendChild(h('span', { class: 'badge badge-info' }, `TTFT ${res.ttfbMs}ms`));
          statusMeta.appendChild(h('span', { class: 'badge badge-subtle' }, `${res.eventCount} event(s) · ${res.totalMs}ms`));
          statusMeta.appendChild(h('span', { class: 'badge badge-subtle' }, `stop: ${res.stoppedReason}`));
          responseContent.textContent = res.events.length
            ? res.events.map((e) => `#${e.index} [+${e.deltaMs}ms] (${e.event}) ${e.data}`).join('\n')
            : '(stream closed with 0 SSE data frames)';
          toast(`Captured ${res.eventCount} SSE event(s) · TTFT ${res.ttfbMs}ms`, 'ok');
        } catch (err) {
          statusMeta.textContent = '';
          statusMeta.appendChild(h('span', { class: 'badge badge-err' }, 'SSE Stream Failed'));
          responseContent.textContent = err.message;
          toast(err.message, 'err');
        } finally {
          sseBtn.disabled = false;
          sseBtn.textContent = 'SSE Stream (TTFT)';
        }
      }

      async function importCurl() {
        if (!curlImportInput.value.trim()) return;
        try {
          const parsed = await api('/api/curl/parse', { body: { command: curlImportInput.value } });
          method = parsed.method;
          methodSel.value = parsed.method;
          urlInput.value = parsed.url;
          headersArea.value = Object.entries(parsed.headers || {})
            .map(([k, v]) => `${k}: ${v}`)
            .join('\n');
          bodyArea.value = parsed.body || '';
          await refreshCodegen();
          toast('Imported cURL request', 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const respTabs = h('div', { class: 'tabs' });
      ['body', 'headers', 'timings'].forEach((t) => {
        const btn = h(
          'button',
          {
            type: 'button',
            class: `tab-btn ${respTab === t ? 'active' : ''}`,
            onClick: () => {
              respTab = t;
              Array.from(respTabs.children).forEach((el) => el.classList.remove('active'));
              btn.classList.add('active');
              renderResponseView();
            },
          },
          t.toUpperCase(),
        );
        respTabs.appendChild(btn);
      });

      const langTabs = h('div', { class: 'tabs' });
      [
        ['curl', 'cURL'],
        ['fetch', 'JS Fetch'],
        ['python', 'Python'],
        ['go', 'Go'],
      ].forEach(([id, label]) => {
        const btn = h(
          'button',
          {
            type: 'button',
            class: `tab-btn ${codeLang === id ? 'active' : ''}`,
            onClick: () => {
              codeLang = id;
              Array.from(langTabs.children).forEach((el) => el.classList.remove('active'));
              btn.classList.add('active');
              if (lastSnippets) codeOutput.textContent = lastSnippets[codeLang] || '';
              else void refreshCodegen();
            },
          },
          label,
        );
        langTabs.appendChild(btn);
      });

      const layout = h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'card' },
          h('div', { class: 'row' }, methodSel, urlInput, sendBtn, sseBtn),
          h(
            'div',
            { class: 'row-between' },
            h(
              'div',
              { class: 'row' },
              envSelect,
              h('label', { class: 'row', style: { fontSize: '12px' } }, recordMockChk, 'Record response -> Live /mock/*'),
            ),
            h(
              'div',
              { class: 'row' },
              h('button', { type: 'button', class: 'btn btn-sm', onClick: saveToCollection }, 'Save to Collection'),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  onClick: () => {
                    const boundary = `----DevAnvilForm${Date.now().toString(16)}`;
                    const fields = [
                      ['name', 'devanvil-sample'],
                      ['mode', 'offline'],
                    ];
                    const parts = fields.map(
                      ([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
                    );
                    parts.push(
                      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="hello.txt"\r\nContent-Type: text/plain\r\n\r\nHello from DevAnvil multipart builder!\r\n--${boundary}--\r\n`,
                    );
                    if (method === 'GET' || method === 'HEAD') {
                      method = 'POST';
                      methodSel.value = 'POST';
                    }
                    const hdrs = parseHeadersText(headersArea.value);
                    delete hdrs['content-type'];
                    hdrs['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
                    headersArea.value = Object.entries(hdrs).map(([k, v]) => `${k}: ${v}`).join('\n');
                    bodyArea.value = parts.join('');
                    void refreshCodegen();
                    toast('Built multipart/form-data payload & Content-Type boundary', 'ok');
                  },
                },
                'Multipart Builder',
              ),
              h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: refreshCodegen }, 'Generate Code'),
            ),
          ),
          h(
            'div',
            { class: 'row' },
            curlImportInput,
            h('button', { type: 'button', class: 'btn btn-sm', onClick: importCurl }, 'Import cURL'),
          ),
          h('div', { class: 'row' }, authTypeSel, authValInput),
          h('div', { class: 'row' }, h('span', { style: { fontSize: '11.5px', color: 'var(--text-dim)' } }, 'Recent:'), historyRow),
        ),
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Request Headers & Body'),
            h('div', {}, h('label', { class: 'field-label' }, 'Headers (Key: Value per line)'), headersArea),
            h('div', {}, h('label', { class: 'field-label' }, 'Payload Body'), bodyArea),
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Response'),
              h('div', { class: 'row' }, respTabs, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(responseContent.textContent) }, 'Copy')),
            ),
            statusMeta,
            responseContent,
          ),
        ),
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('h2', { class: 'card-title' }, 'Code Snippet Generator'),
            h('div', { class: 'row' }, langTabs, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(codeOutput.textContent) }, 'Copy Snippet')),
          ),
          codeOutput,
        ),
      );

      root.appendChild(layout);
      renderHistory();
      void loadEnvironments();
      void refreshCodegen();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Live Mock API Server & Real-Time SSE Webhook Catcher
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'mock-webhook',
    group: 'Network & API',
    name: 'Mock & Webhooks',
    icon: '🛰',
    subtitle: 'Instant dynamic Mock API endpoints (/mock/*) + live SSE Webhook Catcher (/hook/*)',
    keywords: ['mock', 'server', 'webhook', 'sse', 'stub', 'endpoint', 'ngrok'],
    render(root) {
      let sseSource = null;
      let activeChannel = 'default';

      // --- Mock API Builder ---
      const mockMethod = h(
        'select',
        { style: { width: '105px' } },
        ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ANY'].map((m) => h('option', { value: m }, m)),
      );
      const mockPath = h('input', { type: 'text', class: 'mono', value: '/orders/:id', placeholder: '/users/:id' });
      const mockStatus = h('input', { type: 'number', value: '200', min: '100', max: '599', style: { width: '90px' } });
      const mockDelay = h('input', { type: 'number', value: '0', min: '0', max: '5000', style: { width: '100px' }, title: 'Simulated latency ms' });
      const mockBody = h('textarea', {
        rows: 5,
        value: '{\n  "orderId": "{{param.id}}",\n  "status": "shipped",\n  "generatedAt": "{{timestamp}}",\n  "traceId": "{{uuid}}"\n}',
      });
      const mockList = h('div', { class: 'stack' });
      const mockPreview = h('pre', { class: 'code-box' }, 'Click "Test" on any mock route to call it live.');

      async function loadMocks() {
        try {
          const { routes } = await api('/api/mocks');
          mockList.textContent = '';
          if (!routes.length) {
            mockList.appendChild(h('div', { style: { color: 'var(--text-dim)' } }, 'No mock routes yet. Add one above.'));
            return;
          }
          for (const r of routes) {
            const samplePath = `/mock${r.path.replace(/:([a-zA-Z0-9_]+)/g, '42')}`;
            const item = h(
              'div',
              { class: 'list-item' },
              h(
                'div',
                { class: 'row-between' },
                h(
                  'div',
                  { class: 'row' },
                  h('span', { class: 'badge badge-info' }, r.method),
                  h('span', { class: 'mono', style: { fontWeight: '600' } }, `/mock${r.path}`),
                  h('span', { class: `badge ${r.status < 300 ? 'badge-ok' : r.status < 400 ? 'badge-warn' : 'badge-err'}` }, String(r.status)),
                  h('span', { class: 'badge badge-subtle' }, `${r.hits} hits`),
                ),
                h(
                  'div',
                  { class: 'row' },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-xs',
                      onClick: async () => {
                        try {
                          const testMethod = r.method === 'ANY' ? 'GET' : r.method;
                          const resp = await fetch(samplePath, {
                            method: testMethod,
                            headers: testMethod !== 'GET' && testMethod !== 'HEAD' ? { 'Content-Type': 'application/json' } : {},
                            body: testMethod !== 'GET' && testMethod !== 'HEAD' ? '{"sample":true}' : undefined,
                          });
                          const txt = await resp.text();
                          mockPreview.textContent = `${testMethod} ${samplePath} -> HTTP ${resp.status}\n\n${txt}`;
                          await loadMocks();
                        } catch (err) {
                          toast(err.message, 'err');
                        }
                      },
                    },
                    'Test Live',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      onClick: () => copyText(`${window.location.origin}${samplePath}`, 'Copied mock URL'),
                    },
                    'Copy URL',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-danger btn-xs',
                      onClick: async () => {
                        try {
                          await api(`/api/mocks/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
                          toast('Mock route removed', 'ok');
                          await loadMocks();
                        } catch (err) {
                          toast(err.message, 'err');
                        }
                      },
                    },
                    'Delete',
                  ),
                ),
              ),
            );
            mockList.appendChild(item);
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      async function createMock() {
        try {
          await api('/api/mocks', {
            body: {
              method: mockMethod.value,
              path: mockPath.value,
              status: Number(mockStatus.value),
              delayMs: Number(mockDelay.value),
              body: mockBody.value,
              headers: { 'Content-Type': 'application/json' },
            },
          });
          toast('Mock route registered live', 'ok');
          await loadMocks();
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // --- Live SSE Webhook Catcher ---
      const channelInput = h('input', { type: 'text', class: 'mono', value: activeChannel, style: { width: '160px' } });
      const hookUrlBox = h('code', { class: 'mono', style: { color: 'var(--accent)', fontSize: '12px' } });
      const sseBadge = h('span', { class: 'badge badge-subtle' }, 'Connecting…');
      const webhookFeed = h('div', { class: 'stack' });
      const webhookDetail = h('pre', { class: 'code-box' }, 'Trigger a webhook or click "Send Test Webhook" to inspect live payloads.');

      function updateHookUrl() {
        hookUrlBox.textContent = `${window.location.origin}/hook/${activeChannel}`;
      }

      function renderWebhookEvents(events) {
        webhookFeed.textContent = '';
        if (!events.length) {
          webhookFeed.appendChild(h('div', { style: { color: 'var(--text-dim)', fontSize: '12.5px' } }, 'Listening for incoming HTTP requests on this channel…'));
          return;
        }
        for (const ev of events) {
          const row = h(
            'div',
            { class: 'list-item', style: { cursor: 'pointer' }, onClick: () => {
              webhookDetail.textContent = JSON.stringify(ev, null, 2);
            } },
            h(
              'div',
              { class: 'row-between' },
              h('div', { class: 'row' }, h('span', { class: 'badge badge-ok' }, ev.method), h('span', { class: 'mono' }, ev.path), h('span', { class: 'badge badge-subtle' }, `${ev.sizeBytes} B`)),
              h(
                'div',
                { class: 'row' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    onClick: (e) => {
                      e.stopPropagation();
                      const cleanHeaders = {};
                      for (const [hk, hv] of Object.entries(ev.headers || {})) {
                        if (!['host', 'content-length', 'connection'].includes(hk.toLowerCase())) cleanHeaders[hk] = hv;
                      }
                      openInApiStudio({
                        method: ev.method,
                        url: `${window.location.origin}/hook/${encodeURIComponent(activeChannel)}${ev.path}`,
                        headers: cleanHeaders,
                        body: ev.body || '',
                      });
                    },
                  },
                  'Replay -> API Studio',
                ),
                h('span', { class: 'mono', style: { fontSize: '11px', color: 'var(--text-dim)' } }, ev.receivedAt.slice(11, 23) + 'Z'),
              ),
            ),
          );
          webhookFeed.appendChild(row);
        }
        webhookDetail.textContent = JSON.stringify(events[0], null, 2);
      }

      async function connectChannel(ch) {
        activeChannel = ch.trim() || 'default';
        updateHookUrl();
        if (sseSource) {
          sseSource.close();
          sseSource = null;
        }
        try {
          const data = await api(`/api/webhooks/${encodeURIComponent(activeChannel)}`);
          renderWebhookEvents(data.events || []);
          const tok = typeof window.DevAnvil.getSessionAuthToken === 'function' ? window.DevAnvil.getSessionAuthToken() : '';
          const streamUrl = `/api/webhooks/${encodeURIComponent(activeChannel)}/stream${tok ? `?token=${encodeURIComponent(tok)}` : ''}`;
          sseSource = new EventSource(streamUrl);
          sseSource.addEventListener('connected', () => {
            sseBadge.textContent = 'SSE Live';
            sseBadge.className = 'badge badge-ok';
          });
          sseSource.addEventListener('webhook', async () => {
            try {
              const refreshed = await api(`/api/webhooks/${encodeURIComponent(activeChannel)}`);
              renderWebhookEvents(refreshed.events || []);
            } catch {
              // Ignore transient refresh errors while SSE stays active
            }
          });
          sseSource.addEventListener('cleared', () => {
            renderWebhookEvents([]);
            webhookDetail.textContent = 'Channel cleared.';
          });
          sseSource.onerror = () => {
            sseBadge.textContent = 'Reconnecting…';
            sseBadge.className = 'badge badge-warn';
          };
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      async function sendTestWebhook() {
        try {
          const resp = await fetch(`/hook/${encodeURIComponent(activeChannel)}/stripe-demo?env=staging`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': 't=1700000000,v1=demo_sig' },
            body: JSON.stringify({ event: 'invoice.paid', amount: 4900, currency: 'usd', liveTest: true }),
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          toast('Captured test webhook live!', 'ok');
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
            h('h2', { class: 'card-title' }, 'Create Live Mock Endpoint (/mock/*)'),
            h('div', { class: 'row' }, mockMethod, h('div', { style: { flex: '1' } }, mockPath), mockStatus, mockDelay),
            h('div', {}, h('label', { class: 'field-label' }, 'Response Body (supports {{param.id}}, {{query.x}}, {{timestamp}}, {{uuid}})'), mockBody),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: createMock }, 'Add Mock Route')),
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'Active Mock Routes'),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  onClick: async () => {
                    try {
                      const data = await api('/api/mocks');
                      await copyText(JSON.stringify(data.routes, null, 2), 'Exported mock routes JSON to clipboard');
                    } catch (err) {
                      toast(err.message, 'err');
                    }
                  },
                },
                'Export JSON',
              ),
            ),
            mockList,
          ),
          h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Live Mock Test Output'), mockPreview),
        ),
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'card' },
            h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Live Webhook Inspector (SSE)'), sseBadge),
            h(
              'div',
              { class: 'row' },
              channelInput,
              h('button', { type: 'button', class: 'btn btn-sm', onClick: () => connectChannel(channelInput.value) }, 'Switch Channel'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: sendTestWebhook }, 'Send Test Webhook'),
              h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: async () => {
                try {
                  await api(`/api/webhooks/${encodeURIComponent(activeChannel)}`, { method: 'DELETE' });
                } catch (err) {
                  toast(err.message, 'err');
                }
              } }, 'Clear'),
            ),
            h(
              'div',
              { class: 'row-between', style: { padding: '8px 10px', borderRadius: '7px', background: 'var(--bg-input)', border: '1px solid var(--border)' } },
              hookUrlBox,
              h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(hookUrlBox.textContent, 'Copied webhook URL') }, 'Copy'),
            ),
            webhookFeed,
          ),
          h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Selected Event Inspector'), webhookDetail),
        ),
      );

      root.appendChild(layout);
      void loadMocks();
      void connectChannel(activeChannel);

      return () => {
        if (sseSource) sseSource.close();
      };
    },
  });
})();

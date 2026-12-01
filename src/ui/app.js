(function () {
  'use strict';

  function safeStorageGet(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {
      // Ignore storage errors in sandboxed iframes or strict privacy modes
    }
  }

  const tools = [];
  function readHashToolId() {
    try {
      const h = (window.location.hash || '').replace(/^#\/?/, '').trim();
      return h || '';
    } catch {
      return '';
    }
  }
  let activeToolId = readHashToolId() || safeStorageGet('devanvil.activeTool', 'control-center');
  let activeCleanup = null;

  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class' || k === 'className') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly') el[k] = Boolean(v);
      else if (k === 'value') el.value = String(v);
      else el.setAttribute(k, String(v));
    }
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue;
      el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  function toast(message, kind = 'info') {
    const stack = document.getElementById('toastStack');
    const item = h('div', { class: `toast ${kind}` }, message);
    stack.appendChild(item);
    setTimeout(() => item.remove(), 3200);
  }

  async function copyText(text, label = 'Copied to clipboard') {
    try {
      await navigator.clipboard.writeText(String(text));
      toast(label, 'ok');
    } catch {
      const ta = h('textarea', { value: String(text) });
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(label, 'ok');
    }
  }

  function getSessionAuthToken() {
    try {
      return sessionStorage.getItem('devanvil.authToken') || '';
    } catch {
      return '';
    }
  }

  function setSessionAuthToken(tok) {
    try {
      if (tok) sessionStorage.setItem('devanvil.authToken', tok);
      else sessionStorage.removeItem('devanvil.authToken');
    } catch {
      // Ignore storage errors in sandboxed iframes
    }
  }

  let pendingAuthPromise = null;

  function promptAuthTokenModal() {
    if (pendingAuthPromise) return pendingAuthPromise;
    pendingAuthPromise = new Promise((resolve) => {
      const backdrop = h('div', { id: 'devanvilAuthBackdrop', class: 'modal-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'DevAnvil Authentication' });
      const input = h('input', {
        type: 'password',
        placeholder: 'Paste Bearer / X-DevAnvil-Token…',
        autocomplete: 'off',
        style: { width: '100%' },
      });
      const finish = (val) => {
        backdrop.remove();
        pendingAuthPromise = null;
        resolve(val);
      };
      const submitBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: () => finish(input.value.trim()),
        },
        'Authenticate',
      );
      const cancelBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost',
          onClick: () => finish(''),
        },
        'Cancel',
      );
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(input.value.trim());
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish('');
        }
      });
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) finish('');
      });
      const modal = h(
        'div',
        { class: 'cmd-modal', style: { padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' } },
        h('div', { style: { fontWeight: '700', fontSize: '15px' } }, 'DevAnvil Server Authentication'),
        h(
          'div',
          { style: { fontSize: '13px', color: 'var(--text-dim)' } },
          'This server has --auth-token / DEVANVIL_AUTH_TOKEN enabled. Enter the token for this browser session:',
        ),
        input,
        h('div', { class: 'row', style: { justifyContent: 'flex-end', gap: '8px' } }, cancelBtn, submitBtn),
      );
      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);
      input.focus();
    });
    return pendingAuthPromise;
  }

  async function api(path, options = {}) {
    const token = getSessionAuthToken();
    const init = {
      method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
      headers: {
        Accept: 'application/json',
        ...(token ? { 'X-DevAnvil-Token': token } : {}),
        ...(options.headers || {}),
      },
    };
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    let resp = await fetch(path, init);
    if (resp.status === 401 && !options._retriedAuth) {
      const entered = await promptAuthTokenModal();
      if (entered && entered.trim()) {
        setSessionAuthToken(entered.trim());
        return api(path, { ...options, _retriedAuth: true });
      }
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }
    return data;
  }

  function registerTool(toolDef) {
    tools.push(toolDef);
  }

  function renderNav() {
    const nav = document.getElementById('navGroups');
    nav.textContent = '';
    const groups = new Map();
    for (const t of tools) {
      if (!groups.has(t.group)) groups.set(t.group, []);
      groups.get(t.group).push(t);
    }

    for (const [groupName, items] of groups.entries()) {
      const section = h('div', { class: 'nav-group' }, h('div', { class: 'nav-group-label' }, groupName));
      for (const item of items) {
        const btn = h(
          'button',
          {
            type: 'button',
            class: `nav-item ${item.id === activeToolId ? 'active' : ''}`,
            'data-tool': item.id,
            onClick: () => selectTool(item.id),
          },
          h('span', { class: 'nav-ico' }, item.icon),
          h('span', {}, item.name),
        );
        section.appendChild(btn);
      }
      nav.appendChild(section);
    }
  }

  function selectTool(toolId) {
    const found = tools.find((t) => t.id === toolId) || tools[0];
    if (!found) return;
    if (typeof activeCleanup === 'function') {
      try {
        activeCleanup();
      } catch {
        // ignore cleanup errors
      }
      activeCleanup = null;
    }

    activeToolId = found.id;
    safeStorageSet('devanvil.activeTool', activeToolId);
    try {
      const desiredHash = `#${activeToolId}`;
      if (window.location.hash !== desiredHash) {
        history.replaceState(null, '', desiredHash);
      }
    } catch {
      // Ignore history API restrictions in opaque origins
    }
    document.getElementById('toolTitle').textContent = found.name;
    document.getElementById('toolSubtitle').textContent = found.subtitle;
    document.getElementById('sidebar').classList.remove('open');

    renderNav();
    const ws = document.getElementById('workspace');
    ws.textContent = '';
    const cleanup = found.render(ws);
    if (typeof cleanup === 'function') activeCleanup = cleanup;
  }

  // Theme switcher
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    safeStorageSet('devanvil.theme', theme);
    const btn = document.getElementById('themeToggleBtn');
    btn.textContent = theme === 'dark' ? '☀ Light' : '☾ Dark';
  }

  // Command palette
  let cmdSelectedIdx = 0;
  let cmdFiltered = [];

  function openCmdPalette() {
    const backdrop = document.getElementById('cmdBackdrop');
    const input = document.getElementById('cmdInput');
    backdrop.classList.remove('hidden');
    input.value = '';
    cmdSelectedIdx = 0;
    updateCmdResults('');
    input.focus();
  }

  function closeCmdPalette() {
    document.getElementById('cmdBackdrop').classList.add('hidden');
  }

  function updateCmdResults(query) {
    const q = query.trim().toLowerCase();
    cmdFiltered = tools.filter((t) => {
      if (!q) return true;
      const haystack = `${t.name} ${t.subtitle} ${t.group} ${(t.keywords || []).join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
    if (cmdSelectedIdx >= cmdFiltered.length) cmdSelectedIdx = 0;

    const list = document.getElementById('cmdResults');
    list.textContent = '';
    if (cmdFiltered.length === 0) {
      list.appendChild(h('div', { style: { padding: '14px', color: 'var(--text-dim)', textAlign: 'center' } }, 'No matching tools'));
      return;
    }

    cmdFiltered.forEach((t, idx) => {
      const row = h(
        'button',
        {
          type: 'button',
          class: `cmd-row ${idx === cmdSelectedIdx ? 'selected' : ''}`,
          onClick: () => {
            closeCmdPalette();
            selectTool(t.id);
          },
        },
        h('div', {}, h('div', { style: { fontWeight: '600' } }, `${t.icon}  ${t.name}`), h('div', { class: 'cmd-row-sub' }, t.subtitle)),
        h('span', { class: 'badge badge-subtle' }, t.group),
      );
      list.appendChild(row);
    });
  }

  async function loadHealth() {
    try {
      const health = await api('/api/health');
      const badge = document.getElementById('ssrfBadge');
      const strict = String(health.security?.ssrfGuard || '').includes('strict');
      badge.textContent = strict ? 'SSRF Guard: Strict' : 'SSRF Guard: Private Allowed';
      badge.className = `badge ${strict ? 'badge-ok' : 'badge-warn'}`;
      const pill = document.getElementById('securityPill');
      pill.textContent = '';
      pill.appendChild(h('span', { class: 'dot dot-ok' }));
      const rss = health.metrics?.memoryRssMb ? ` · ${health.metrics.memoryRssMb}MB` : '';
      pill.appendChild(h('span', {}, `0 deps · ${health.nodeVersion}${rss}`));
    } catch {
      // ignore if offline
    }
  }

  function boot() {
    applyTheme(safeStorageGet('devanvil.theme', 'dark'));

    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'dark';
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('openSidebarBtn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.add('open');
    });
    document.getElementById('closeSidebarBtn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.remove('open');
    });

    document.getElementById('openCmdPalette').addEventListener('click', openCmdPalette);
    document.getElementById('cmdBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'cmdBackdrop') closeCmdPalette();
    });

    const cmdInput = document.getElementById('cmdInput');
    cmdInput.addEventListener('input', () => {
      cmdSelectedIdx = 0;
      updateCmdResults(cmdInput.value);
    });
    cmdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeCmdPalette();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        cmdSelectedIdx = (cmdSelectedIdx + 1) % Math.max(cmdFiltered.length, 1);
        updateCmdResults(cmdInput.value);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        cmdSelectedIdx = (cmdSelectedIdx - 1 + Math.max(cmdFiltered.length, 1)) % Math.max(cmdFiltered.length, 1);
        updateCmdResults(cmdInput.value);
      } else if (e.key === 'Enter' && cmdFiltered[cmdSelectedIdx]) {
        e.preventDefault();
        const chosen = cmdFiltered[cmdSelectedIdx];
        closeCmdPalette();
        selectTool(chosen.id);
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const backdrop = document.getElementById('cmdBackdrop');
        if (backdrop.classList.contains('hidden')) openCmdPalette();
        else closeCmdPalette();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        const backdrop = document.getElementById('cmdBackdrop');
        if (!backdrop.classList.contains('hidden')) return;
        const primaryBtn = document.querySelector('#workspace .btn-primary:not([disabled])');
        if (primaryBtn instanceof HTMLButtonElement) {
          e.preventDefault();
          primaryBtn.click();
        }
      }
    });

    window.addEventListener('hashchange', () => {
      const targetId = readHashToolId();
      if (targetId && targetId !== activeToolId && tools.some((t) => t.id === targetId)) {
        selectTool(targetId);
      }
    });

    renderNav();
    selectTool(readHashToolId() || activeToolId);
    void loadHealth();
  }

  let pendingApiRequest = null;

  function openInApiStudio(reqData) {
    pendingApiRequest = reqData;
    selectTool('api-studio');
  }

  function consumePendingApiRequest() {
    const req = pendingApiRequest;
    pendingApiRequest = null;
    return req;
  }

  window.DevAnvil = {
    h,
    api,
    toast,
    copyText,
    registerTool,
    selectTool,
    openInApiStudio,
    consumePendingApiRequest,
    getSessionAuthToken,
    setSessionAuthToken,
  };
  window.addEventListener('DOMContentLoaded', boot);
})();

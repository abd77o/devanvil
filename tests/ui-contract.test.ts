import * as assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import * as vm from 'node:vm';

const UI_DIR = join(process.cwd(), 'src', 'ui');

interface MockNode {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  value: string;
  type: string;
  checked: boolean;
  disabled: boolean;
  children: MockNode[];
  parentNode: MockNode | null;
  attrs: Record<string, string>;
  style: Record<string, string>;
  dataset: Record<string, string>;
  listeners: Record<string, Array<(e: unknown) => void>>;
  classList: {
    add: (...cls: string[]) => void;
    remove: (...cls: string[]) => void;
    toggle: (cls: string, force?: boolean) => boolean;
    contains: (cls: string) => boolean;
  };
  appendChild: (child: MockNode) => MockNode;
  removeChild: (child: MockNode) => MockNode;
  remove: () => void;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  addEventListener: (ev: string, fn: (e: unknown) => void) => void;
  removeEventListener: (ev: string, fn: (e: unknown) => void) => void;
  dispatchEvent: (ev: { type: string; key?: string; target?: unknown; preventDefault?: () => void }) => void;
  focus: () => void;
  select: () => void;
  click: () => void;
  querySelector: (sel: string) => MockNode | null;
  querySelectorAll: (sel: string) => MockNode[];
}

class MockDomNode {}

function makeMockElement(tag: string, registry: Map<string, MockNode>): MockNode {
  const classes = new Set<string>();
  let textVal = '';
  const el = Object.assign(new MockDomNode(), {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    value: '',
    type: '',
    checked: false,
    disabled: false,
    children: [] as MockNode[],
    parentNode: null as MockNode | null,
    attrs: {} as Record<string, string>,
    style: {} as Record<string, string>,
    dataset: {} as Record<string, string>,
    listeners: {} as Record<string, Array<(e: unknown) => void>>,
    classList: {
      add: (...cls: string[]) => {
        for (const c of cls) classes.add(c);
        el.className = Array.from(classes).join(' ');
      },
      remove: (...cls: string[]) => {
        for (const c of cls) classes.delete(c);
        el.className = Array.from(classes).join(' ');
      },
      toggle: (cls: string, force?: boolean) => {
        const shouldHave = force !== undefined ? force : !classes.has(cls);
        if (shouldHave) classes.add(cls);
        else classes.delete(cls);
        el.className = Array.from(classes).join(' ');
        return shouldHave;
      },
      contains: (cls: string) => classes.has(cls),
    },
    appendChild(child: MockNode) {
      if (child && typeof child === 'object') {
        child.parentNode = el;
        el.children.push(child);
      }
      return child;
    },
    removeChild(child: MockNode) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      if (child) child.parentNode = null;
      return child;
    },
    remove() {
      if (el.parentNode) el.parentNode.removeChild(el);
    },
    setAttribute(k: string, v: string) {
      const sv = String(v);
      el.attrs[k] = sv;
      if (k === 'id') {
        el.id = sv;
        registry.set(sv, el);
      } else if (k === 'class') {
        el.className = sv;
        classes.clear();
        for (const part of sv.split(/\s+/).filter(Boolean)) classes.add(part);
      } else if (k === 'type') {
        el.type = sv;
      } else if (k === 'value') {
        el.value = sv;
      } else if (k.startsWith('data-')) {
        el.dataset[k.slice(5)] = sv;
      }
    },
    getAttribute(k: string) {
      return Object.prototype.hasOwnProperty.call(el.attrs, k) ? el.attrs[k]! : null;
    },
    addEventListener(ev: string, fn: (e: unknown) => void) {
      if (!el.listeners[ev]) el.listeners[ev] = [];
      el.listeners[ev]!.push(fn);
    },
    removeEventListener(ev: string, fn: (e: unknown) => void) {
      if (!el.listeners[ev]) return;
      el.listeners[ev] = el.listeners[ev]!.filter((f) => f !== fn);
    },
    dispatchEvent(ev: { type: string; key?: string; target?: unknown; preventDefault?: () => void }) {
      for (const fn of el.listeners[ev.type] ?? []) fn(ev);
    },
    focus() {},
    select() {},
    click() {
      el.dispatchEvent({ type: 'click', target: el, preventDefault() {} });
    },
    querySelector(sel: string) {
      return el.querySelectorAll(sel)[0] ?? null;
    },
    querySelectorAll(sel: string) {
      const out: MockNode[] = [];
      const walk = (n: MockNode) => {
        for (const ch of n.children) {
          if (sel.startsWith('#') && ch.id === sel.slice(1)) out.push(ch);
          else if (sel.startsWith('.') && ch.className.split(/\s+/).includes(sel.slice(1))) out.push(ch);
          else if (ch.tagName.toLowerCase() === sel.toLowerCase()) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
  }) as unknown as MockNode;

  Object.defineProperty(el, 'textContent', {
    get() {
      if (el.children.length === 0) return textVal;
      return el.children.map((ch) => ch.textContent).join('');
    },
    set(v: string) {
      textVal = String(v ?? '');
      el.children.length = 0;
    },
    enumerable: true,
    configurable: true,
  });
  return el;
}

describe('Zero-Dependency Studio UI DOM & Contract Verification (All 18 Studios)', () => {
  it('verifies all UI scripts are valid JS and contain zero unsafe DOM/prompt sinks', () => {
    const jsFiles = readdirSync(UI_DIR)
      .filter((f) => f.endsWith('.js'))
      .sort();
    assert.ok(jsFiles.length >= 10, `Expected >= 10 UI scripts, found ${jsFiles.length}`);

    for (const f of jsFiles) {
      const code = readFileSync(join(UI_DIR, f), 'utf8');
      // Compile-check every script
      new vm.Script(code, { filename: f });
      assert.equal(/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|window\.prompt/.test(code), false, `Unsafe sink detected in ${f}`);
    }
  });

  it('loads all Studio UI bundles in a VM DOM, registers Control Center + 18 studios, and exercises Auth Modal', async () => {
    const html = readFileSync(join(UI_DIR, 'index.html'), 'utf8');
    const scriptOrder = Array.from(html.matchAll(/<script\s+defer\s+src="\/([^"]+\.js)"/g)).map((m) => m[1]!);
    assert.ok(scriptOrder.length >= 10, `Expected script tags in index.html, got ${scriptOrder.length}`);

    const byId = new Map<string, MockNode>();
    const docEl = makeMockElement('html', byId);
    const body = makeMockElement('body', byId);

    // Populate every element id declared in src/ui/index.html automatically
    const htmlIds = Array.from(html.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]!);
    for (const id of new Set(htmlIds)) {
      const tag = /input/i.test(id) ? 'input' : /btn|toggle/i.test(id) ? 'button' : 'div';
      const el = makeMockElement(tag, byId);
      el.setAttribute('id', id);
      body.appendChild(el);
    }

    const storageMap = new Map<string, string>();
    const storageApi = {
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      setItem: (k: string, v: string) => storageMap.set(k, String(v)),
      removeItem: (k: string) => storageMap.delete(k),
    };

    const fetchCalls: Array<{ path: string; headers: Record<string, string> }> = [];
    let requireAuth = false;
    const mockFetch = async (path: string, init?: { headers?: Record<string, string> }) => {
      const headers = init?.headers ?? {};
      fetchCalls.push({ path, headers });
      if (requireAuth && headers['X-DevAnvil-Token'] !== 'modal-tok-99') {
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'Unauthorized' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          version: '2.1.3',
          status: 'ok',
          metrics: { mockRoutesCount: 2, webhookChannelsCount: 0 },
          routes: [],
          channels: [],
          events: [],
          plugins: [],
          captures: [],
          workspace: { environments: [], collections: [], mocks: [] },
        }),
      };
    };

    const sseUrls: string[] = [];
    class MockEventSource {
      url: string;
      constructor(url: string) {
        this.url = url;
        sseUrls.push(url);
      }
      addEventListener() {}
      close() {}
    }

    const windowListeners: Record<string, Array<(e?: unknown) => void>> = {};
    const docListeners: Record<string, Array<(e?: unknown) => void>> = {};

    const sandboxWindow: Record<string, unknown> = {
      location: { origin: 'http://127.0.0.1:4321', hash: '', protocol: 'http:', host: '127.0.0.1:4321' },
      history: {
        replaceState: (_s: unknown, _t: string, url: string) => {
          (sandboxWindow.location as { hash: string }).hash = url;
        },
      },
      localStorage: storageApi,
      sessionStorage: storageApi,
      navigator: { clipboard: { writeText: async () => {} } },
      fetch: mockFetch,
      EventSource: MockEventSource,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      btoa,
      atob,
      Node: MockDomNode,
      Blob: class MockBlob {},
      addEventListener: (ev: string, fn: (e?: unknown) => void) => {
        if (!windowListeners[ev]) windowListeners[ev] = [];
        windowListeners[ev]!.push(fn);
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      console,
      prompt: () => {
        throw new Error('window.prompt must never be called!');
      },
    };
    sandboxWindow.window = sandboxWindow;
    sandboxWindow.globalThis = sandboxWindow;

    const sandboxDocument = {
      documentElement: docEl,
      body,
      createElement: (tag: string) => makeMockElement(tag, byId),
      createTextNode: (text: string) => {
        const n = makeMockElement('#text', byId);
        n.textContent = String(text);
        return n;
      },
      getElementById: (id: string) => byId.get(id) ?? null,
      querySelector: (sel: string) => body.querySelector(sel),
      querySelectorAll: (sel: string) => body.querySelectorAll(sel),
      addEventListener: (ev: string, fn: (e?: unknown) => void) => {
        if (!docListeners[ev]) docListeners[ev] = [];
        docListeners[ev]!.push(fn);
      },
    };
    sandboxWindow.document = sandboxDocument;

    const ctx = vm.createContext(sandboxWindow);
    for (const file of scriptOrder) {
      const code = readFileSync(join(UI_DIR, file), 'utf8');
      vm.runInContext(code, ctx, { filename: file });
    }

    // Fire DOMContentLoaded to boot app.js
    for (const fn of windowListeners['DOMContentLoaded'] ?? []) {
      await fn();
    }

    // Verify Control Center + all 18 studios registered and rendered in sidebar
    const navItems = byId.get('navGroups')!.querySelectorAll('.nav-item');
    const toolIds = navItems.map((el) => el.getAttribute('data-tool')).filter(Boolean) as string[];
    assert.ok(toolIds.includes('control-center'), `Expected Control Center in sidebar, got: ${toolIds.join(', ')}`);
    const studioIds = toolIds.filter((id) => id !== 'control-center');
    assert.equal(studioIds.length, 18, `Expected 18 registered studios plus Control Center, got ${toolIds.length}: ${toolIds.join(', ')}`);

    // Render every single studio cleanly inside #workspace
    const DevAnvil = sandboxWindow.DevAnvil as {
      selectTool: (id: string) => void;
      api: (path: string, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
      getSessionAuthToken: () => string;
      setSessionAuthToken: (t: string) => void;
    };
    for (const id of toolIds) {
      DevAnvil.selectTool(id);
      assert.ok(byId.get('workspace')!.children.length > 0, `Studio "${id}" rendered empty workspace`);
      assert.ok(byId.get('toolTitle')!.textContent.length > 0, `Studio "${id}" rendered empty title`);
    }

    // Exercise In-App Auth Token Modal deduplication on concurrent 401s (zero window.prompt)
    requireAuth = true;
    const p1 = DevAnvil.api('/api/mocks');
    const p2 = DevAnvil.api('/api/webhooks');
    await new Promise((r) => setTimeout(r, 15));

    const modals = body.querySelectorAll('.modal-backdrop');
    assert.equal(modals.length, 1, 'Concurrent 401s must share a single Auth Modal instance');
    const pwInput = modals[0]!.querySelector('input');
    const submitBtn = modals[0]!.querySelector('.btn-primary');
    assert.ok(pwInput && submitBtn);
    pwInput.value = 'modal-tok-99';
    submitBtn.click();

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.status, 'ok');
    assert.equal(r2.status, 'ok');
    assert.equal(DevAnvil.getSessionAuthToken(), 'modal-tok-99');
    assert.equal(body.querySelectorAll('.modal-backdrop').length, 0);
  });
});

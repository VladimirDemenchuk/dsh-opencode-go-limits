import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

// Use the shipped module entry point. Only the DSH services and HTTP are mocked.
const window = new Window({ url: 'http://local/' });
const { document } = window;
Object.assign(globalThis, {
  window, document, Node: window.Node, HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
let plugin;
window.__ModuleLoader__ = {
  load({ id, factory }) {
    assert.equal(id, 'dsh-opencode-go-limits');
    plugin = factory(createRequire(import.meta.url));
  },
};
await import('../client.js');
after(() => window.close());

const usage = (percent = 30) => ({
  ok: true, stale: false, fetchedAt: Date.now(),
  windows: {
    rolling: { status: 'ok', percent, resetsAt: new Date(Date.now() + 120000).toISOString() },
    weekly: { status: 'ok', percent: 84 },
    monthly: null,
  },
});

const get = selector => document.querySelector(selector);
const click = selector => act(async () => get(selector).click());
const visible = async state => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  await act(async () => document.dispatchEvent(new window.Event('visibilitychange')));
};

async function mount(t, replies, { lang = 'ru', hidden = false } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    // StrictMode immediately cancels the first mount. Like a real request,
    // a cancelled fetch must never consume the next reply.
    await Promise.resolve();
    init.signal.throwIfAborted();
    calls.push({ url, init });
    const reply = replies.shift();
    if (reply instanceof Response) return reply;
    if (typeof reply === 'function') return reply(init);
    return Response.json(reply);
  });
  const snapshot = { active: lang };
  const locale = { getLocale: () => snapshot };
  let Pill;
  plugin.apply({
    get: name => name === 'locale' ? locale : undefined,
    slots: {
      inject(name, register) {
        assert.equal(name, 'conversation.composer.dock');
        register();
      },
      register(_, component) { Pill = component; },
    },
  });
  await visible(hidden ? 'hidden' : 'visible');
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  t.after(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  await act(async () => root.render(React.createElement(React.StrictMode, null, React.createElement(Pill))));
  return calls;
}

test('Russian panel uses accurate percentages and returns keyboard focus on Escape', async t => {
  await mount(t, [usage(99.96)]);
  assert.match(get('.ogm-pill').textContent, /5ч 99,96% · нед\. 84% · мес\. —/);
  await click('.ogm-pill');
  assert.equal(document.activeElement, get('[role=dialog]'));
  assert.equal(get('.ogm-remaining').textContent, 'Осталось 0,04%');
  assert.equal(get('[role=progressbar]').getAttribute('aria-valuenow'), '99.96');
  assert.equal(get('.ogm-statusText').textContent, 'Лимит близко');
  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
  assert.equal(get('[role=dialog]'), null);
  assert.equal(document.activeElement, get('.ogm-pill'));
});

test('manual refresh marks stale data without announcing success and recovers', async t => {
  const first = usage();
  const calls = await mount(t, [first, { ...first, stale: true, code: 'timeout' }, usage(51)], { lang: 'en' });
  await click('.ogm-pill');
  await click('.ogm-iconBtn');
  assert.equal(calls.at(-1).url, '/opencode-go-limits/api/usage?refresh=1');
  assert.equal(calls.at(-1).init.credentials, 'same-origin');
  assert.match(get('.ogm-notice').textContent, /did not respond in time/);
  assert.equal(get('.ogm-srOnly').textContent, '');
  await click('.ogm-iconBtn');
  assert.match(get('.ogm-pill').textContent, /5h 51%/);
  assert.equal(get('.ogm-notice'), null);
  assert.match(get('.ogm-srOnly').textContent, /Updated/);
});

test('a malformed reply preserves the last snapshot but losing Host access clears it', async t => {
  await mount(t, [usage(), { ok: true }, new Response('forbidden', { status: 403 })]);
  await click('.ogm-pill');
  await click('.ogm-iconBtn');
  assert.match(get('.ogm-pill').textContent, /30%.*устарело/);
  await click('.ogm-iconBtn');
  assert.match(get('.ogm-errorTitle').textContent, /Локальный API/);
  assert.doesNotMatch(get('.ogm-pill').textContent, /30%/);
});

test('upstream 403 explains Go access, 401 reports a rejected key and local errors take priority', async t => {
  const denied = { ok: false, code: 'key-rejected', upstreamStatus: 403 };
  await mount(t, [denied, { ...denied, upstreamStatus: 401 }, new Response('bad gateway', { status: 502 })]);
  await click('.ogm-pill');
  assert.match(get('.ogm-errorTitle').textContent, /нет доступа/);
  await click('.ogm-retry');
  assert.match(get('.ogm-errorTitle').textContent, /отклонил ключ/);
  await click('.ogm-retry');
  assert.match(get('.ogm-errorTitle').textContent, /Локальный API/);
});

test('hidden tabs defer requests, refresh at reset and catch up once on return', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const first = usage();
  first.windows.rolling.resetsAt = new Date(Date.now() + 2000).toISOString();
  const calls = await mount(t, [first, usage(0), usage(20)], { hidden: true });
  assert.equal(calls.length, 0);
  await visible('visible');
  assert.equal(calls.length, 1);
  await act(async () => t.mock.timers.tick(2000));
  assert.equal(calls.length, 2);
  assert.match(get('.ogm-pill').textContent, /5ч 0%/);
  await visible('hidden');
  await act(async () => t.mock.timers.tick(90000));
  assert.equal(calls.length, 2);
  await visible('visible');
  assert.equal(calls.length, 3);
  assert.match(get('.ogm-pill').textContent, /5ч 20%/);
});

test('the browser allows the full Host timeout, aborts a hung request and can retry', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const stalled = ({ signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const calls = await mount(t, [stalled, usage(12)]);
  await act(async () => t.mock.timers.tick(30000));
  assert.equal(calls[0].init.signal.aborted, false);
  await act(async () => t.mock.timers.tick(5000));
  assert.equal(calls[0].init.signal.aborted, true);
  await click('.ogm-pill');
  await click('.ogm-retry');
  assert.match(get('.ogm-pill').textContent, /5ч 12%/);
});

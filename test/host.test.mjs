import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parse } from 'yaml';
import {
  createRuntime,
  normalizeUsage,
  requestUsageWithKey,
  resolveSettings,
} from '../index.js';

const SAMPLE = {
  usage: {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
    weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-11-23T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 50, resetsAt: '2026-12-01T00:00:00.000Z' },
  },
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('normalizeUsage keeps the three documented windows and normalizes values', () => {
  const windows = normalizeUsage(SAMPLE);
  assert.deepEqual(windows, {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
    weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-11-23T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 50, resetsAt: '2026-12-01T00:00:00.000Z' },
  });
  assert.equal(normalizeUsage(null), null);
  assert.equal(normalizeUsage({}), null);
  assert.equal(normalizeUsage({ usage: {} }), null);
  assert.equal(normalizeUsage({ usage: { rolling: {} } }), null);
});

test('normalizeUsage accepts partial and string-shaped replies defensively', () => {
  const windows = normalizeUsage({
    usage: {
      rolling: { percent: 150, status: 'ok', resetsAt: 'not-a-date' },
      weekly: { percent: '-4' },
      monthly: 'bad',
    },
  });
  assert.deepEqual(windows.rolling, { status: 'ok', percent: 100, resetsAt: null });
  assert.deepEqual(windows.weekly, { status: 'ok', percent: 0, resetsAt: null });
  assert.equal(windows.monthly, null);
});

test('resolveSettings applies defaults, accepts strings and arrays, and clamps numbers', () => {
  assert.deepEqual(resolveSettings(undefined), {
    apiKeyRefs: ['OPENCODE_API_KEY', 'OPENCODE_GO_API_KEY'],
    quotaTtlMs: 30000,
    requestTimeoutMs: 10000,
  });
  assert.deepEqual(resolveSettings({ apiKeyRef: ' MY_KEY ' }), {
    apiKeyRefs: ['MY_KEY'],
    quotaTtlMs: 30000,
    requestTimeoutMs: 10000,
  });
  assert.deepEqual(resolveSettings({ apiKeyRef: ['A', 'B', 'A', ''], quotaTtlSeconds: 1, requestTimeoutMs: 999999 }), {
    apiKeyRefs: ['A', 'B'],
    quotaTtlMs: 5000,
    requestTimeoutMs: 30000,
  });
  assert.deepEqual(resolveSettings(null).apiKeyRefs, ['OPENCODE_API_KEY', 'OPENCODE_GO_API_KEY']);
});

test('requestUsageWithKey falls back to the older Zen path and sends the key only to OpenCode', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    if (calls.length === 1) return jsonResponse({ error: 'not found' }, 404);
    return jsonResponse(SAMPLE);
  };
  const result = await requestUsageWithKey('secret-key', { requestTimeoutMs: 1000 }, fakeFetch);
  assert.equal(result.ok, true);
  assert.equal(result.endpoint, '/zen/go/v1/usage');
  assert.deepEqual(result.windows, normalizeUsage(SAMPLE));
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^https:\/\/opencode\.ai\/inference\/go\/v1\/usage$/);
  assert.match(calls[1].url, /^https:\/\/opencode\.ai\/zen\/go\/v1\/usage$/);
  for (const call of calls) {
    assert.equal(call.init.method, 'GET');
    assert.equal(call.init.redirect, 'error');
    assert.equal(call.init.headers.authorization, 'Bearer secret-key');
  }
});

test('requestUsageWithKey classifies authentication, rate-limit and timeout failures', async () => {
  const rejected = await requestUsageWithKey('bad', { requestTimeoutMs: 1000 }, async () => jsonResponse({}, 401));
  assert.deepEqual(rejected, { ok: false, code: 'key-rejected', upstreamStatus: 401 });

  let calls = 0;
  const limited = await requestUsageWithKey('key', { requestTimeoutMs: 1000 }, async () => {
    calls += 1;
    return jsonResponse({}, 429);
  });
  assert.deepEqual(limited, { ok: false, code: 'rate-limited', upstreamStatus: 429 });
  assert.equal(calls, 1);

  const timedOut = await requestUsageWithKey('key', { requestTimeoutMs: 1000 }, async () => {
    throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  });
  assert.deepEqual(timedOut, { ok: false, code: 'timeout' });
});

function runtimeFixture({ key = 'secret-key', fetchImpl }) {
  const resolveCalls = [];
  const ctx = {
    get(name) {
      if (name !== 'credentials') return undefined;
      return {
        async resolve(ref) {
          resolveCalls.push(ref);
          if (key === null || ref !== 'OPENCODE_API_KEY') return undefined;
          return { value: key, source: 'test' };
        },
      };
    },
  };
  const settings = { apiKeyRefs: ['OPENCODE_API_KEY'], quotaTtlMs: 5, requestTimeoutMs: 1000 };
  return { runtime: createRuntime(ctx, settings, fetchImpl), resolveCalls };
}

test('createRuntime caches successful snapshots and refreshes after the TTL', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonResponse(SAMPLE);
  };
  const { runtime } = runtimeFixture({ fetchImpl });
  const first = await (await runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(first.ok, true);
  assert.equal(first.stale, false);
  assert.equal(first.keyRef, 'OPENCODE_API_KEY');
  assert.equal(first.windows.rolling.percent, 30);
  assert.equal(calls, 1);

  const second = await (await runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(second.ok, true);
  assert.equal(calls, 1, 'a fresh in-memory snapshot must not call upstream again');

  t.mock.timers.tick(5);
  const third = await (await runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(third.ok, true);
  assert.equal(calls, 2);
});

test('createRuntime keeps the last good snapshot as stale on a transient upstream failure', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return calls === 1 ? jsonResponse(SAMPLE) : jsonResponse({}, 503);
  };
  const { runtime } = runtimeFixture({ fetchImpl });
  const first = await (await runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(first.ok, true);
  t.mock.timers.tick(5);
  const stale = await (await runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(stale.ok, true);
  assert.equal(stale.stale, true);
  assert.equal(stale.code, 'upstream-error');
  assert.equal(stale.upstreamStatus, 503);
  assert.equal(stale.fetchedAt, first.fetchedAt);
  assert.equal(stale.windows.rolling.percent, 30);
});

test('createRuntime reports missing and rejected keys without leaking key material', async () => {
  let called = 0;
  const missing = runtimeFixture({ key: null, fetchImpl: async () => { called += 1; return jsonResponse(SAMPLE); } });
  const missingBody = await (await missing.runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(missingBody.ok, false);
  assert.equal(missingBody.code, 'missing-key');
  assert.deepEqual(missingBody.refs, ['OPENCODE_API_KEY']);
  assert.equal(called, 0);
  assert.equal(JSON.stringify(missingBody).includes('secret-key'), false);

  const rejected = runtimeFixture({ fetchImpl: async () => jsonResponse({}, 403) });
  const rejectedBody = await (await rejected.runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(rejectedBody.ok, false);
  assert.equal(rejectedBody.code, 'key-rejected');
  assert.equal(rejectedBody.upstreamStatus, 403);
  assert.equal(JSON.stringify(rejectedBody).includes('secret-key'), false);
  assert.equal(JSON.stringify(rejectedBody).includes('Bearer'), false);
});

test('handle serves only the usage route and rejects unknown paths', async () => {
  const { runtime } = runtimeFixture({ fetchImpl: async () => jsonResponse(SAMPLE) });
  const unknown = await runtime.handle(new Request('http://local/opencode-go-limits/api/other'));
  assert.equal(unknown.status, 404);
  const body = await unknown.json();
  assert.equal(body.code, 'not-found');
});

async function snapshot(runtime, force = false) {
  const url = 'http://local/opencode-go-limits/api/usage' + (force ? '?refresh=1' : '');
  const response = await runtime.handle(new Request(url));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return response.json();
}

test('the shipped DSH patch finds a Go-only credential and respects explicit overrides', async () => {
  const patch = parse(await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8'));
  const row = patch[0].insert.find(entry => entry.name === 'dsh-opencode-go-limits');
  const calls = [];
  const credentials = { resolve(ref) {
    calls.push(ref);
    if (ref === 'OPENCODE_GO_API_KEY') return { value: 'go-only' };
  } };
  const runtime = createRuntime({ credentials }, resolveSettings(row.config), async () => jsonResponse(SAMPLE));
  assert.equal((await snapshot(runtime)).keyRef, 'OPENCODE_GO_API_KEY');
  assert.deepEqual(calls, ['OPENCODE_API_KEY', 'OPENCODE_GO_API_KEY']);
  const explicit = createRuntime({ credentials }, resolveSettings({ apiKeyRef: 'OPENCODE_API_KEY' }));
  assert.equal((await snapshot(explicit)).code, 'missing-key');
});

test('a replaced or removed key never reuses cached or stale data, even during cooldown', async () => {
  let key = 'first';
  const credentials = { resolve: () => key && { value: key } };
  const runtime = createRuntime({ credentials }, resolveSettings(), async (_, init) =>
    init.headers.authorization === 'Bearer first' ? jsonResponse(SAMPLE) : jsonResponse({}, 503));
  assert.equal((await snapshot(runtime, true)).ok, true);
  key = 'second';
  const failed = await snapshot(runtime);
  assert.equal(failed.code, 'upstream-error');
  assert.equal(failed.windows, null);
  key = null;
  assert.equal((await snapshot(runtime, true)).code, 'missing-key');
  key = 'first';
  assert.equal((await snapshot(runtime)).ok, true);
  key = 'third';
  assert.equal((await snapshot(runtime, true)).windows, null);
});

test('a late response for a previous key cannot overwrite the current snapshot', async () => {
  let key = 'old';
  const credentials = { resolve: () => ({ value: key }) };
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const runtime = createRuntime({ credentials }, resolveSettings(), async (_, init) => {
    if (init.headers.authorization === 'Bearer old') {
      started.resolve();
      return pending.promise;
    }
    return jsonResponse({ usage: { rolling: { percent: 42 } } });
  });
  const old = snapshot(runtime);
  await started.promise;
  key = 'new';
  const current = snapshot(runtime);
  pending.resolve(jsonResponse(SAMPLE));
  assert.equal((await current).windows.rolling.percent, 42);
  await old;
  assert.equal((await snapshot(runtime)).windows.rolling.percent, 42);
});

test('a rejected key clears the last good snapshot before the next transient error', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const replies = [jsonResponse(SAMPLE), jsonResponse({}, 403), jsonResponse({}, 503)];
  const { runtime } = runtimeFixture({ fetchImpl: async () => replies.shift() });
  assert.equal((await snapshot(runtime)).ok, true);
  assert.equal((await snapshot(runtime, true)).code, 'key-rejected');
  t.mock.timers.tick(5);
  const failed = await snapshot(runtime);
  assert.equal(failed.code, 'upstream-error');
  assert.equal(failed.windows, null);
});

test('an interrupted body reports a network error and a failed cancellation preserves the status', async () => {
  const interrupted = await requestUsageWithKey('key', resolveSettings(), async () =>
    new Response(new ReadableStream({ start(c) { c.error(new TypeError('connection closed')); } })));
  assert.equal(interrupted.code, 'network-error');
  const cancelled = await requestUsageWithKey('key', resolveSettings(), async () =>
    new Response(new ReadableStream({ cancel() { throw new Error('already closed'); } }), { status: 429 }));
  assert.equal(cancelled.code, 'rate-limited');
});

test('concurrent refreshes share one request and the cooldown expires after 2.5 seconds', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let calls = 0;
  const { runtime } = runtimeFixture({ fetchImpl: async () => { calls++; return jsonResponse(SAMPLE); } });
  await Promise.all([snapshot(runtime, true), snapshot(runtime, true), snapshot(runtime)]);
  assert.equal(calls, 1);
  t.mock.timers.tick(2499);
  await snapshot(runtime, true);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  await snapshot(runtime, true);
  assert.equal(calls, 2);
});

test('a window reset expires the cache early, without retrying each read after a failure', async t => {
  const reset = Date.parse(SAMPLE.usage.rolling.resetsAt);
  t.mock.timers.enable({ apis: ['Date'], now: reset - 1000 });
  let calls = 0;
  const runtime = createRuntime({ credentials: { resolve: () => ({ value: 'test' }) } },
    resolveSettings(), async () => ++calls === 1 ? jsonResponse(SAMPLE) : jsonResponse({}, 503));
  assert.equal((await snapshot(runtime)).stale, false);
  t.mock.timers.tick(1000);
  assert.equal((await snapshot(runtime)).stale, true);
  assert.equal((await snapshot(runtime)).stale, true);
  assert.equal(calls, 2);
});

test('only known status codes are forwarded and malformed values cannot fake exhaustion', () => {
  const windows = normalizeUsage({ usage: {
    rolling: { status: 'untrusted message', percent: 20 },
    weekly: { status: 'untrusted message' },
    monthly: { status: 'rate-limited' },
  } });
  assert.equal(windows.rolling.status, 'ok');
  assert.equal(windows.weekly, null);
  assert.equal(windows.monthly.status, 'rate-limited');
});

test('invalid settings use defaults, including null, booleans and empty strings', () => {
  for (const invalid of [null, false, ' ', [], {}, 'bad']) {
    assert.deepEqual(resolveSettings({ quotaTtlSeconds: invalid, requestTimeoutMs: invalid }), resolveSettings());
  }
});

test('a timeout while reading the body is not retried as malformed JSON', async () => {
  let calls = 0;
  const result = await requestUsageWithKey('key', resolveSettings(), async () => {
    calls++;
    return new Response(new ReadableStream({
      start(controller) { controller.error(new DOMException('timeout', 'TimeoutError')); },
    }));
  });
  assert.deepEqual(result, { ok: false, code: 'timeout' });
  assert.equal(calls, 1);
});

test('both endpoints share a single timeout budget, including malformed and oversized replies', async () => {
  const signals = [];
  const result = await requestUsageWithKey('key', resolveSettings(), async (_, init) => {
    signals.push(init.signal);
    return new Response(signals.length === 1 ? '{' : ' '.repeat(256 * 1024 + 1));
  });
  assert.deepEqual(result, { ok: false, code: 'invalid-response' });
  assert.equal(signals.length, 2);
  assert.equal(signals[0], signals[1]);
});

test('only GET requests can trigger a lookup, and HEAD returns headers without a body', async () => {
  const { runtime, resolveCalls } = runtimeFixture({ fetchImpl: async () => jsonResponse(SAMPLE) });
  const response = await runtime.handle(new Request('http://local/opencode-go-limits/api/usage?refresh=1', { method: 'POST' }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, HEAD');
  const head = await runtime.handle(new Request('http://local/opencode-go-limits/api/usage', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.deepEqual(resolveCalls, []);
});

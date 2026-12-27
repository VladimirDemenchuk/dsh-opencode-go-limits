import assert from 'node:assert/strict';
import test from 'node:test';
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

test('createRuntime caches successful snapshots and refreshes after the TTL', async () => {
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

  await new Promise(resolve => setTimeout(resolve, 12));
  const third = await (await runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(third.ok, true);
  assert.equal(calls, 2);
});

test('createRuntime keeps the last good snapshot as stale on a transient upstream failure', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return calls === 1 ? jsonResponse(SAMPLE) : jsonResponse({}, 503);
  };
  const { runtime } = runtimeFixture({ fetchImpl });
  const first = await (await runtime.handle(new Request('http://local/opencode-go-limits/api/usage'))).json();
  assert.equal(first.ok, true);
  await new Promise(resolve => setTimeout(resolve, 12));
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

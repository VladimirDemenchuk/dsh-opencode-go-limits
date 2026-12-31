/**
 * OpenCode Go limits — Host half.
 *
 * Owns the only code that sees the account's OpenCode API key. The browser
 * receives a sanitized snapshot from an authenticated GET route; the key is
 * resolved per upstream request from the DSH credential store and is never
 * included in a response, URL, or log.
 */

import { createHash } from 'node:crypto';

export const inject = ['credentials'];

const API_PREFIX = '/opencode-go-limits/api';
const USAGE_ROUTE = `${API_PREFIX}/usage`;
const UPSTREAM_ORIGIN = 'https://opencode.ai';
// Current documented route first; the older Zen route stays as a fallback.
const USAGE_PATHS = ['/inference/go/v1/usage', '/zen/go/v1/usage'];
const WINDOW_KEYS = ['rolling', 'weekly', 'monthly'];
const DEFAULT_KEY_REFS = ['OPENCODE_API_KEY', 'OPENCODE_GO_API_KEY'];
const MAX_BODY_BYTES = 256 * 1024;
const FORCE_COOLDOWN_MS = 2500;
const USER_AGENT = 'dsh-opencode-go-limits/1.0';
const STALE_ON_FAILURE = new Set([
  'timeout',
  'network-error',
  'rate-limited',
  'upstream-error',
  'invalid-response',
  'unavailable',
]);

function clampedNumber(value, fallback, min, max) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function normalizeKeyRefs(raw) {
  let values;
  if (Array.isArray(raw)) values = raw;
  else if (typeof raw === 'string') values = [raw];
  else values = DEFAULT_KEY_REFS;
  const refs = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed !== '' && !refs.includes(trimmed)) refs.push(trimmed);
    if (refs.length === 4) break;
  }
  return refs.length > 0 ? refs : DEFAULT_KEY_REFS.slice();
}

/**
 * Resolve plugin configuration against safe defaults.
 * @param {unknown} config - raw Loader row config.
 * @returns {{apiKeyRefs: string[], quotaTtlMs: number, requestTimeoutMs: number}} settings.
 */
export function resolveSettings(config) {
  const source = config !== null && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const rawRefs = source.apiKeyRef ?? source.apiKeyRefs;
  return {
    apiKeyRefs: normalizeKeyRefs(rawRefs),
    quotaTtlMs: Math.round(clampedNumber(source.quotaTtlSeconds, 30, 5, 300) * 1000),
    requestTimeoutMs: Math.round(clampedNumber(source.requestTimeoutMs, 10000, 2000, 30000)),
  };
}

/**
 * Normalize the usage payload published by OpenCode.
 *
 * The percentages are authoritative; they are clamped to 0..100 only to keep
 * a malformed reply from breaking the meter. `null` means the response did not
 * contain any recognizable window.
 *
 * @param {unknown} body - parsed upstream JSON.
 * @returns {Record<string, {status: string, percent: number | null, resetsAt: string | null}> | null} normalized windows.
 */
export function normalizeUsage(body) {
  const usage = body !== null && typeof body === 'object' && !Array.isArray(body) ? body.usage : null;
  if (usage === null || typeof usage !== 'object' || Array.isArray(usage)) return null;
  const windows = {};
  let recognized = false;
  for (const key of WINDOW_KEYS) {
    const raw = usage[key];
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      windows[key] = null;
      continue;
    }
    let percent = null;
    if (typeof raw.percent === 'number') percent = raw.percent;
    else if (typeof raw.percent === 'string' && raw.percent.trim() !== '') percent = Number(raw.percent);
    if (!Number.isFinite(percent)) percent = null;
    else percent = Math.min(100, Math.max(0, percent));

    // Never pass arbitrary upstream text through to the browser.
    const status = typeof raw.status === 'string' ? raw.status.trim() : '';
    const hasStatus = status === 'ok' || status === 'rate-limited';

    let resetsAt = null;
    if (typeof raw.resetsAt === 'string') {
      const parsed = Date.parse(raw.resetsAt);
      if (Number.isFinite(parsed)) resetsAt = new Date(parsed).toISOString();
    }

    if (percent === null && !hasStatus && resetsAt === null) {
      windows[key] = null;
      continue;
    }
    windows[key] = { status: hasStatus ? status : 'ok', percent, resetsAt };
    recognized = true;
  }
  return recognized ? windows : null;
}

async function readBodyText(response, maxBytes) {
  if (response.body === null || response.body === undefined) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new RangeError('response-too-large');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
}

async function cancelBody(response) {
  try { await response.body?.cancel(); } catch { /* already closed */ }
}

function isTimeout(error, signal) {
  return signal.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError';
}

/**
 * Ask OpenCode for the current usage snapshot. Exported for unit tests; the
 * URL origin is fixed so the API key can only ever be sent to OpenCode over
 * HTTPS, and redirects are refused.
 *
 * @param {string} key - OpenCode API key.
 * @param {{requestTimeoutMs: number}} settings - resolved timeout.
 * @param {typeof fetch} [fetchImpl] - fetch implementation, default global fetch.
 * @returns {Promise<object>} classified result, never containing the key.
 */
export async function requestUsageWithKey(key, settings, fetchImpl = fetch) {
  const signal = AbortSignal.timeout(settings.requestTimeoutMs);
  let lastFailure = { code: 'unavailable' };
  for (const path of USAGE_PATHS) {
    let response;
    try {
      response = await fetchImpl(`${UPSTREAM_ORIGIN}${path}`, {
        method: 'GET',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${key}`,
          'user-agent': USER_AGENT,
        },
        signal,
      });
    } catch (error) {
      return { ok: false, code: isTimeout(error, signal) ? 'timeout' : 'network-error' };
    }

    if (!response.ok) {
      void cancelBody(response);
      const { status } = response;
      if (status === 404 || status === 405) {
        lastFailure = { code: 'unavailable', upstreamStatus: status };
        continue;
      }
      const code = status === 401 || status === 403 ? 'key-rejected'
        : status === 429 ? 'rate-limited' : 'upstream-error';
      return { ok: false, code, upstreamStatus: status };
    }

    let body;
    try {
      const text = await readBodyText(response, MAX_BODY_BYTES);
      body = text === '' ? null : JSON.parse(text);
    } catch (error) {
      if (isTimeout(error, signal)) return { ok: false, code: 'timeout' };
      if (!(error instanceof SyntaxError || error instanceof RangeError)) {
        return { ok: false, code: 'network-error' };
      }
      lastFailure = { code: 'invalid-response' };
      continue;
    }
    const windows = normalizeUsage(body);
    if (windows === null) {
      lastFailure = { code: 'invalid-response' };
      continue;
    }
    return { ok: true, windows, endpoint: path };
  }
  return { ok: false, ...lastFailure };
}

function jsonResponse(status, body, headers = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

/**
 * Build the Host runtime. Exported for unit tests; `apply` wires it to the
 * real credential and web-server services.
 *
 * @param {any} ctx - plugin context with a `credentials` service.
 * @param {ReturnType<typeof resolveSettings>} settings - resolved settings.
 * @param {typeof fetch} [fetchImpl] - fetch implementation.
 * @returns {{handle: (request: Request) => Promise<Response>}} route handler.
 */
export function createRuntime(ctx, settings, fetchImpl = fetch) {
  // Retain a fingerprint, never the key. Each in-flight request writes only
  // into its own cache, even when the credential changes before it finishes.
  let activeCache = null;

  async function resolveKey() {
    let credentials;
    try {
      credentials = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined;
      credentials ??= ctx.credentials;
    } catch {
      credentials = undefined;
    }
    if (credentials === undefined || credentials === null || typeof credentials.resolve !== 'function') return null;
    for (const ref of settings.apiKeyRefs) {
      try {
        const resolved = await credentials.resolve(ref);
        if (typeof resolved?.value === 'string' && resolved.value.trim() !== '') {
          return { key: resolved.value.trim(), ref };
        }
      } catch {
        // Try the next configured name; a missing reference is not an error.
      }
    }
    return null;
  }

  function failure(code, keyRef = null, upstreamStatus = null) {
    return {
      ok: false, stale: false, code, upstreamStatus, keyRef,
      refs: settings.apiKeyRefs.slice(), fetchedAt: null, windows: null,
    };
  }

  async function perform(credential, cache) {
    const result = await requestUsageWithKey(credential.key, settings, fetchImpl);
    if (result.ok) {
      cache.lastSuccess = {
        ok: true,
        stale: false,
        code: null,
        upstreamStatus: null,
        keyRef: credential.ref,
        endpoint: result.endpoint,
        fetchedAt: Date.now(),
        windows: result.windows,
      };
      return cache.lastSuccess;
    }
    if (result.code === 'key-rejected') cache.lastSuccess = null;
    if (STALE_ON_FAILURE.has(result.code) && cache.lastSuccess !== null) {
      return {
        ...cache.lastSuccess,
        stale: true,
        code: result.code,
        upstreamStatus: result.upstreamStatus ?? null,
      };
    }
    return failure(result.code, credential.ref, result.upstreamStatus);
  }

  function expiry(outcome) {
    const now = Date.now();
    let expiresAt = now + settings.quotaTtlMs;
    // A cached result cannot describe the next quota window. Past resets
    // and failed attempts must still respect the TTL to avoid retry loops.
    if (outcome.ok && !outcome.stale) {
      for (const window of Object.values(outcome.windows)) {
        const reset = Date.parse(window?.resetsAt);
        if (reset > now) expiresAt = Math.min(expiresAt, reset);
      }
    }
    return expiresAt;
  }

  async function readUsage(force) {
    const credential = await resolveKey();
    if (credential === null) {
      activeCache = null;
      return failure('missing-key');
    }

    const fingerprint = createHash('sha256').update(credential.key).digest('hex');
    if (activeCache?.fingerprint !== fingerprint || activeCache.ref !== credential.ref) {
      activeCache = {
        fingerprint, ref: credential.ref, outcome: null, lastSuccess: null,
        expiresAt: 0, forceAfter: 0, inflight: null,
      };
    }
    const cache = activeCache;
    if (cache.inflight) return cache.inflight;
    const now = Date.now();
    if (cache.outcome && now < (force ? cache.forceAfter : cache.expiresAt)) return cache.outcome;
    if (force) cache.forceAfter = now + FORCE_COOLDOWN_MS;

    cache.inflight = perform(credential, cache);
    try {
      cache.outcome = await cache.inflight;
      cache.expiresAt = expiry(cache.outcome);
      return cache.outcome;
    } finally {
      cache.inflight = null;
    }
  }

  async function handle(request) {
    let url;
    try {
      url = new URL(request.url ?? '/', 'http://opencode-go-limits.invalid');
    } catch {
      return jsonResponse(400, { ok: false, stale: false, code: 'bad-request', windows: null, fetchedAt: null });
    }
    if (url.pathname !== USAGE_ROUTE && url.pathname !== `${USAGE_ROUTE}/`) {
      return jsonResponse(404, { ok: false, stale: false, code: 'not-found', windows: null, fetchedAt: null });
    }
    if (request.method === 'HEAD') return jsonResponse(200, null);
    if (request.method !== 'GET') {
      return jsonResponse(405, { ok: false, stale: false, code: 'method-not-allowed', windows: null, fetchedAt: null }, { allow: 'GET, HEAD' });
    }
    const force = url.searchParams.get('refresh') === '1';
    let outcome;
    try {
      outcome = await readUsage(force);
    } catch {
      outcome = failure('internal-error');
    }
    return jsonResponse(200, { ...outcome, checkedAt: Date.now() });
  }

  return { handle };
}

/**
 * Mount the authenticated snapshot route.
 * @param {any} ctx - Cordis plugin context.
 * @param {unknown} config - raw Loader row config.
 * @returns {void}
 */
export function apply(ctx, config) {
  const settings = resolveSettings(config);
  const runtime = createRuntime(ctx, settings);
  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      // Default WebServer admission is `required`: the browser must hold a
      // valid, same-origin authenticated Peer before this handler runs.
      resource: (request) => runtime.handle(request),
    }), 'opencode-go-limits: usage API');
  });
}

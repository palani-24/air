/**
 * Shared outbound HTTP and API-response helpers.
 * All upstream calls use an explicit timeout so a stalled provider cannot
 * accumulate pending requests on the server.
 */

const DEFAULT_TIMEOUT_MS = 8000;

const fetchWithTimeout = async (url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const { signal: callerSignal, ...fetchOptions } = options;
  try {
    return await fetch(url, {
      ...fetchOptions,
      signal: callerSignal ? AbortSignal.any([controller.signal, callerSignal]) : controller.signal,
      headers: {
        'User-Agent': 'AirGuard-AI-App/1.0 (+environmental-health-assistant)',
        ...(options.headers || {})
      }
    });
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Fetch and fully consume a JSON response under one timeout. Keeping the
 * AbortController alive until the body is read prevents a provider that sends
 * headers and then stalls from hanging a request indefinitely.
 */
const fetchJsonWithTimeout = async (url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const { signal: callerSignal, ...fetchOptions } = options;
  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: callerSignal ? AbortSignal.any([controller.signal, callerSignal]) : controller.signal,
      headers: {
        'User-Agent': 'AirGuard-AI-App/1.0 (+environmental-health-assistant)',
        ...(options.headers || {})
      }
    });
    const text = await response.text();
    if (!text) return { ok: response.ok, status: response.status, data: null };
    try {
      return { ok: response.ok, status: response.status, data: JSON.parse(text) };
    } catch (_err) {
      return { ok: false, status: 502, data: null, invalidJson: true };
    }
  } finally {
    clearTimeout(timer);
  }
};

/** Common cache/diagnostic metadata wrapper used by public data endpoints. */
const withMeta = (payload, { cached, latencyMs, ttlSeconds }) => ({
  ...payload,
  meta: { cached, latencyMs, ttlSeconds }
});

/** Client-safe error message: never forwards upstream bodies or stack traces. */
const upstreamFailure = (serviceName, status) => ({
  success: false,
  error: `${serviceName} is temporarily unavailable${status ? ` (upstream HTTP ${status})` : ''}.`,
  code: 'UPSTREAM_UNAVAILABLE'
});

module.exports = {
  fetchWithTimeout,
  fetchJsonWithTimeout,
  withMeta,
  upstreamFailure,
  DEFAULT_TIMEOUT_MS
};

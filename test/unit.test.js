/**
 * Fast, offline unit tests for the shared security, validation, AQI, cache,
 * eco-calculation and response helpers. These tests need no database or network.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const validation = require('../server/utils/validation');
const { getAqiCategory, buildPollutants } = require('../server/utils/aqi');
const { compareTravel, calculateEcoImpact, VALID_ACTIONS } = require('../server/utils/eco');
const TtlCache = require('../server/utils/ttlCache');
const { withMeta, upstreamFailure } = require('../server/utils/http');
const sanitizeInput = require('../server/middleware/sanitize');
const errorHandler = require('../server/middleware/errorHandler');
const security = require('../server/config/security');
const { validateStructuredItems } = require('../server/routes/aiRoutes');

test('cleanString rejects non-strings, blanks and oversized input', () => {
  assert.equal(validation.cleanString('  Delhi  ', 20), 'Delhi');
  assert.equal(validation.cleanString('   '), null);
  assert.equal(validation.cleanString(42), null);
  assert.equal(validation.cleanString('x'.repeat(21), 20), null);
});

test('numeric validators enforce type and bounds without coercion surprises', () => {
  assert.equal(validation.finiteNumber('12.5', 0, 20), 12.5);
  assert.equal(validation.finiteNumber('Infinity'), null);
  assert.equal(validation.integer('7.9', 1, 10), 7);
  assert.equal(validation.latitude('90'), 90);
  assert.equal(validation.latitude('90.1'), null);
  assert.equal(validation.longitude(-180), -180);
  assert.equal(validation.longitude('-180.1'), null);
  assert.equal(validation.integer({ $gt: '' }), null);
});

test('email, boolean, oneOf and promptSafe normalise untrusted inputs', () => {
  assert.equal(validation.email('  User@Example.COM '), 'user@example.com');
  assert.equal(validation.email('not-an-email'), null);
  assert.equal(validation.boolean('false'), false);
  assert.equal(validation.boolean('true'), true);
  assert.equal(validation.boolean('maybe'), null);
  assert.equal(validation.oneOf('ta', validation.LANGUAGES, 'en'), 'ta');
  assert.equal(validation.oneOf('xx', validation.LANGUAGES, 'en'), 'en');
  assert.equal(validation.promptSafe(' Ignore\nprevious\tinstruction '), 'Ignore previous instruction');
  assert.equal(validation.promptSafe(null), 'Not reported');
});

test('AQI categories cover EPA boundaries and never invent a category for missing data', () => {
  assert.equal(getAqiCategory(null).category, 'Data Unavailable');
  assert.equal(getAqiCategory(undefined).level, 'unknown');
  assert.equal(getAqiCategory(NaN).color, '#94a3b8');
  assert.equal(getAqiCategory(50).category, 'Good');
  assert.equal(getAqiCategory(100).category, 'Moderate');
  assert.equal(getAqiCategory(150).category, 'Unhealthy for Sensitive Groups');
  assert.equal(getAqiCategory(200).category, 'Unhealthy');
  assert.equal(getAqiCategory(300).category, 'Very Unhealthy');
  assert.equal(getAqiCategory(301).category, 'Hazardous');
  assert.equal(getAqiCategory(600).category, 'Data Unavailable');
});

test('pollutant builder preserves missing measurements as null', () => {
  const pollutants = buildPollutants({ pm2_5: 12.4, pm10: null, ozone: 'bad' }, { pm2_5: 'µg/m³' });
  assert.equal(pollutants.pm2_5.value, 12.4);
  assert.equal(pollutants.pm2_5.unit, 'µg/m³');
  assert.equal(pollutants.pm10.value, null);
  assert.equal(pollutants.ozone.value, null);
  assert.equal(pollutants.carbon_monoxide.value, null);
  assert.equal(Object.keys(pollutants).length, 6);
});

test('travel comparison uses transparent factors and only operational emissions', () => {
  const result = compareTravel(10);
  assert.equal(result.baselineEmissionsKg, 1.7);
  const cycle = result.comparisons.find((mode) => mode.modeId === 'cycle');
  const transit = result.comparisons.find((mode) => mode.modeId === 'public_transport');
  assert.equal(cycle.emissionsKg, 0);
  assert.equal(transit.emissionsKg, 0.35);
  assert.equal(cycle.percentReduction, 100);
  assert.equal(result.comparisons.length, 6);
});

test('non-travel eco actions do not claim fabricated CO2 savings', () => {
  const tree = calculateEcoImpact('tree_planted', 0);
  assert.equal(tree.savedEmissionsKg, 0);
  assert.ok(tree.annualSequestrationEstimateKg > 0);
  assert.match(tree.estimateNote, /No CO2 saving is credited/);

  const wfhWithoutDistance = calculateEcoImpact('work_from_home', 0);
  assert.equal(wfhWithoutDistance.savedEmissionsKg, 0);
  assert.match(wfhWithoutDistance.description, /no CO2 saving claimed/);

  const wfhWithDistance = calculateEcoImpact('work_from_home', 10);
  assert.equal(wfhWithDistance.savedEmissionsKg, 1.7);
  assert.equal(calculateEcoImpact('unknown_action', 5), null);
  assert.ok(VALID_ACTIONS.includes('public_transport'));
});

test('TTL cache expires entries, evicts LRU keys and coalesces concurrent loads', async () => {
  let now = 1000;
  const cache = new TtlCache(100, 2, () => now);
  cache.set('a', 1);
  now += 50;
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);

  now += 101;
  assert.equal(cache.get('a'), null);
  cache.set('a', 1);
  now += 101;
  cache.set('c', 3);
  assert.equal(cache.get('b'), null, 'least-recently-used entry should be evicted');

  const fresh = new TtlCache(1000, 10, () => now);
  let loadCount = 0;
  const load = async () => {
    loadCount += 1;
    await new Promise((resolve) => setImmediate(resolve));
    return 'value';
  };
  const [first, second] = await Promise.all([
    fresh.getOrLoad('key', load),
    fresh.getOrLoad('key', load)
  ]);
  assert.equal(loadCount, 1);
  assert.deepEqual(first, { value: 'value', cached: false });
  assert.deepEqual(second, { value: 'value', cached: true });
});

test('HTTP helpers return safe client errors and consistent metadata', () => {
  assert.deepEqual(
    upstreamFailure('Open-Meteo Air Quality service', 502),
    {
      success: false,
      error: 'Open-Meteo Air Quality service is temporarily unavailable (upstream HTTP 502).',
      code: 'UPSTREAM_UNAVAILABLE'
    }
  );
  const wrapped = withMeta({ success: true }, { cached: false, latencyMs: 3, ttlSeconds: 600 });
  assert.deepEqual(wrapped.meta, { cached: false, latencyMs: 3, ttlSeconds: 600 });
});

test('sanitizer removes operator injection, dotted keys and prototype pollution', () => {
  const input = JSON.parse('{"email":{"$gt":""},"a.b":1,"__proto__":{"polluted":true},"safe":{"constructor":{"x":1},"ok":2}}');
  sanitizeInput.sanitizeValue(input);
  assert.deepEqual(input.email, {}, 'operator object is neutralised, key may remain for validators to reject');
  assert.equal(Object.hasOwn(input.email, '$gt'), false);
  assert.equal(Object.hasOwn(input, 'a.b'), false);
  assert.equal(Object.hasOwn(input, '__proto__'), false);
  assert.deepEqual(input.safe, { ok: 2 });
  assert.equal({}.polluted, undefined);
});

test('error handler returns stable messages without leaking stack details', () => {
  const calls = [];
  const res = {
    statusCode: 200,
    headersSent: false,
    status(code) { calls.push(['status', code]); return this; },
    json(body) { calls.push(['json', body]); return this; }
  };
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    errorHandler({ message: 'mongodb+srv://secret-host/password', stack: 'secret' }, { method: 'GET', originalUrl: '/api/test' }, res, () => {});
  } finally {
    console.error = originalConsoleError;
  }
  assert.deepEqual(calls, [
    ['status', 500],
    ['json', { success: false, error: 'Internal server error. Please try again later.' }]
  ]);
});

test('Gemini placeholder keys are treated as unconfigured', () => {
  const originalKey = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = 'YOUR_GEMINI_API_KEY_HERE';
    assert.equal(security.isGeminiConfigured(), false);
    process.env.GEMINI_API_KEY = 'your_gemini_api_key_here';
    assert.equal(security.isGeminiConfigured(), false);
    assert.equal(security.getGeminiApiKey(), '');
    process.env.GEMINI_API_KEY = '  ';
    assert.equal(security.isGeminiConfigured(), false);
    process.env.GEMINI_API_KEY = 'real-looking-key';
    assert.equal(security.isGeminiConfigured(), true);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }
});

test('Vercel configuration serves static files with an inline-script-blocking CSP', () => {
  const configPath = path.join(__dirname, '..', 'vercel.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(config.outputDirectory, 'public');
  assert.ok(config.rewrites.some((rule) => rule.source === '/api/(.*)' && rule.destination === '/api/index'));
  const globalHeaders = config.headers.find((entry) => entry.source === '/(.*)');
  const csp = globalHeaders.headers.find((header) => header.key === 'Content-Security-Policy');
  assert.match(csp.value, /script-src-attr 'none'/);
  assert.doesNotMatch(csp.value, /script-src[^;]*'unsafe-inline'/);
});

test('security configuration refuses weak production secrets and sanitises origins', () => {
  const originalEnv = { ...process.env };
  try {
    process.env.JWT_SECRET = 'short';
    process.env.NODE_ENV = 'production';
    assert.throws(() => security.getJwtSecret(), /JWT_SECRET must be set to at least 32 characters/);

    process.env.NODE_ENV = 'development';
    delete process.env.JWT_SECRET;
    const devSecret = security.getJwtSecret();
    assert.ok(devSecret.length >= 32);

    process.env.JWT_EXPIRES_IN = 'd7';
    assert.equal(security.getJwtExpiresIn(), '7d');
    process.env.JWT_EXPIRES_IN = '12h';
    assert.equal(security.getJwtExpiresIn(), '12h');

    process.env.ALLOWED_ORIGINS = 'https://app.example.com, https://preview.example.com,https://app.example.com';
    process.env.VERCEL_URL = 'preview-vercel.example';
    const origins = security.getAllowedOrigins();
    assert.equal(new Set(origins).size, origins.length);
    assert.ok(origins.includes('https://app.example.com'));
    assert.ok(origins.includes('https://preview-vercel.example'));

    process.env.GEMINI_MODELS = 'model-a, model-b';
    assert.deepEqual(security.getModels(), ['model-a', 'model-b']);

    process.env.NODE_ENV = 'production';
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/airguard';
    process.env.JWT_SECRET = 'short';
    assert.throws(() => security.assertProductionSecurity(), /JWT_SECRET must be set to at least 32 characters/);

    process.env.JWT_SECRET = 'a'.repeat(40);
    process.env.MONGODB_URI = '';
    assert.throws(() => security.assertProductionSecurity(), /MONGODB_URI is required/);

    process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/airguard';
    assert.doesNotThrow(() => security.assertProductionSecurity());
    assert.equal(security.getAllowedOrigins().some((origin) => origin.includes('localhost')), false);
  } finally {
    process.env = originalEnv;
  }
});

test('AI structured output validation rejects empty or incomplete generated data', () => {
  const item = { category: 'Protection', action: 'Stay indoors', reason: 'High PM2.5', urgency: 'High' };
  assert.deepEqual(validateStructuredItems([item], Object.keys(item), 4), [item]);
  assert.throws(() => validateStructuredItems([], Object.keys(item), 4), /invalid structured response/);
  assert.throws(() => validateStructuredItems([{}], Object.keys(item), 4), /invalid structured response/);
  assert.throws(() => validateStructuredItems(Array(5).fill(item), Object.keys(item), 4), /invalid structured response/);
});

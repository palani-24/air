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
const notificationRoutes = require('../server/routes/notificationRoutes');
const Notification = require('../server/models/Notification');

test('cleanString rejects non-strings, blanks and oversized input', () => {
  assert.equal(validation.cleanString('  Delhi  ', 20), 'Delhi');
  assert.equal(validation.cleanString('   '), null);
  assert.equal(validation.cleanString(42), null);
  assert.equal(validation.cleanString('x'.repeat(21), 20), null);
});

test('numeric validators enforce type and bounds without coercion surprises', () => {
  assert.equal(validation.finiteNumber('12.5', 0, 20), 12.5);
  assert.equal(validation.finiteNumber('Infinity'), null);
  assert.equal(validation.integer('7.9', 1, 10), null);
  assert.equal(validation.integer('8', 1, 10), 8);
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
  assert.equal(getAqiCategory(600).category, 'Hazardous');
  assert.match(getAqiCategory(600).healthImplications, /exceeds the standard/);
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
  assert.deepEqual(second, { value: 'value', cached: false, coalesced: true });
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

test('sanitizer prunes deeply nested subtrees instead of leaving operator keys intact', () => {
  const buildDeep = (depth, leaf) => {
    let node = leaf;
    for (let i = 0; i < depth; i += 1) node = { nested: node };
    return { root: node };
  };

  const beyondBound = buildDeep(14, JSON.parse('{"$gt":"","a.b":1,"__proto__":{"polluted":true}}'));
  sanitizeInput.sanitizeValue(beyondBound);
  const serialized = JSON.stringify(beyondBound);
  assert.equal(serialized.includes('$gt'), false);
  assert.equal(serialized.includes('a.b'), false);
  assert.equal(serialized.includes('polluted'), false);

  const atBound = buildDeep(11, { safe: 'value', $ne: null });
  sanitizeInput.sanitizeValue(atBound);
  assert.equal(JSON.stringify(atBound).includes('$ne'), false);
  assert.equal(JSON.stringify(atBound).includes('safe'), true);
  assert.equal({}.polluted, undefined);
});

test('threshold alerts use real readings, measurement time and context-aware deduplication', async () => {
  const originalExists = Notification.exists;
  const originalCreate = Notification.create;
  const queries = [];
  const created = [];
  Notification.exists = async (query) => { queries.push(query); return false; };
  Notification.create = async (doc) => { created.push(doc); return doc; };

  try {
    const fetcher = async () => ({
      ok: true,
      data: { current: { us_aqi: 180, pm2_5: 60, time: '2026-11-28T10:00' } }
    });
    const user = {
      _id: '000000000000000000000001',
      latitude: 28.6,
      longitude: 77.2,
      alertPreferences: { enabled: true, aqiThreshold: 150, pm25Threshold: 55 }
    };
    await notificationRoutes.evaluateThresholdAlerts(user, fetcher);

    assert.equal(created.length, 2);
    assert.equal(created[0].readingValue, 180);
    assert.equal(created[0].threshold, 150);
    assert.equal(created[0].locationKey, '28.6000,77.2000');
    assert.equal(created[0].measuredAt, '2026-11-28T10:00');
    assert.match(created[0].message, /Measured at 2026-11-28T10:00/);
    for (const query of queries) {
      assert.equal(query.locationKey, '28.6000,77.2000');
      assert.ok(Number.isFinite(query.threshold));
    }

    created.length = 0;
    queries.length = 0;
    await notificationRoutes.evaluateThresholdAlerts({
      ...user,
      alertPreferences: { enabled: true, aqiThreshold: 300, pm25Threshold: 100 }
    }, fetcher);
    assert.equal(created.length, 0, 'readings below threshold must not create alerts');

    created.length = 0;
    await notificationRoutes.evaluateThresholdAlerts(user, async () => ({
      ok: true,
      data: { current: { us_aqi: null, pm2_5: null, time: null } }
    }));
    assert.equal(created.length, 0, 'missing measurements must never create alerts');

    created.length = 0;
    await notificationRoutes.evaluateThresholdAlerts({
      _id: user._id,
      latitude: user.latitude,
      longitude: user.longitude
    }, fetcher);
    assert.equal(created.length, 2, 'legacy users without stored preferences keep safe enabled defaults');
    assert.equal(created[0].threshold, 150);
    assert.equal(created[1].threshold, 55);

    created.length = 0;
    await notificationRoutes.evaluateThresholdAlerts({
      ...user,
      alertPreferences: { enabled: false }
    }, fetcher);
    assert.equal(created.length, 0, 'disabled alerts must suppress all notifications');
  } finally {
    Notification.exists = originalExists;
    Notification.create = originalCreate;
  }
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
  assert.ok(config.rewrites.some((rule) => rule.destination === '/index.html'));
  assert.equal(config.functions?.['api/index.js']?.maxDuration, 60);
  const globalHeaders = config.headers.find((entry) => entry.source === '/(.*)');
  const headerMap = new Map(globalHeaders.headers.map((header) => [header.key, header.value]));
  assert.match(headerMap.get('Content-Security-Policy'), /script-src-attr 'none'/);
  assert.doesNotMatch(headerMap.get('Content-Security-Policy'), /script-src[^;]*'unsafe-inline'/);
  assert.match(headerMap.get('Strict-Transport-Security'), /max-age=31536000/);
  const rootCache = config.headers.find((entry) => entry.source === '/');
  assert.equal(rootCache.headers[0].value, 'no-cache');
  const jsCache = config.headers.find((entry) => entry.source === '/js/(.*)');
  assert.match(jsCache.headers[0].value, /must-revalidate/);
});

test('CI and deployment hygiene expose every suite and exclude local secrets', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.private, true);
  for (const script of ['test:unit', 'test:integration', 'test:e2e', 'test:all', 'ci']) {
    assert.ok(pkg.scripts[script], `${script} must be available`);
  }
  assert.match(pkg.scripts.ci, /test:all/);

  const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(workflow, /image: mongo:7/);
  assert.match(workflow, /npm run test:integration/);
  assert.match(workflow, /npm run test:e2e/);

  const vercelIgnore = fs.readFileSync(path.join(root, '.vercelignore'), 'utf8');
  assert.match(vercelIgnore, /^\.env$/m);
  assert.match(vercelIgnore, /^\.env\.\*$/m);

  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const spaRewrite = config.rewrites.find((rule) => rule.destination === '/index.html');
  assert.match(spaRewrite.source, /\(\?!api\//);
  assert.ok(spaRewrite.source.includes('.*\\..*'), 'SPA fallback must not capture asset paths with extensions');
});

test('security configuration refuses weak production secrets and sanitises origins', () => {
  const keys = ['JWT_SECRET', 'NODE_ENV', 'JWT_EXPIRES_IN', 'ALLOWED_ORIGINS', 'VERCEL_URL', 'GEMINI_MODELS', 'MONGODB_URI'];
  const originalEnv = new Map(keys.map((key) => [key, process.env[key]]));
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
    const productionOrigins = security.getAllowedOrigins();
    assert.ok(productionOrigins.includes('https://airguard-ai-beta.vercel.app'));
    assert.equal(productionOrigins.some((origin) => origin.includes('localhost')), false, 'localhost must never be in production allowlist');
    assert.equal(productionOrigins.includes('*'), false);
  } finally {
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('CORS origin normalisation rejects wildcards and credentials in URLs', () => {
  assert.equal(security.normalizeOrigin('https://airguard-ai-beta.vercel.app/'), 'https://airguard-ai-beta.vercel.app');
  assert.equal(security.normalizeOrigin('localhost:5173'), 'http://localhost:5173');
  assert.equal(security.normalizeOrigin('*'), null);
  assert.equal(security.normalizeOrigin('https://user:pass@example.com'), null);
  assert.equal(security.normalizeOrigin('ftp://example.com'), null);
  assert.equal(security.normalizeOrigin('   '), null);
});

test('isAllowedOrigin permits same-origin requests, configured domains, and rejects untrusted origins', () => {
  assert.equal(security.isAllowedOrigin(undefined), true);
  assert.equal(security.isAllowedOrigin(''), true);
  assert.equal(security.isAllowedOrigin('https://airguard-ai-beta.vercel.app'), true);
  assert.equal(security.isAllowedOrigin('https://airguard-ai-beta-nine-black.vercel.app', 'airguard-ai-beta-nine-black.vercel.app'), true);
  assert.equal(security.isAllowedOrigin('https://preview-branch-123.vercel.app', 'preview-branch-123.vercel.app:443'), true);
  assert.equal(security.isAllowedOrigin('http://localhost:3000'), true);
  assert.equal(security.isAllowedOrigin('http://127.0.0.1:5173'), true);
  assert.equal(security.isAllowedOrigin('https://evil.example', 'airguard-ai-beta.vercel.app'), false);
  assert.equal(security.isAllowedOrigin('https://attacker.vercel.app', 'airguard-ai-beta.vercel.app'), false);
  assert.equal(security.isAllowedOrigin('https://attacker-vercel.app.evil.com'), false);
  assert.equal(security.isAllowedOrigin('*'), false);
});

test('normalizeMongoUri strips accidental angle brackets and sets default database name', () => {
  const { normalizeMongoUri } = require('../server/config/db');
  assert.equal(
    normalizeMongoUri('mongodb+srv://palani:<201206>@cluster0.fnbimqn.mongodb.net/?compressors=zlib'),
    'mongodb+srv://palani:201206@cluster0.fnbimqn.mongodb.net/airguard?compressors=zlib'
  );
  assert.equal(
    normalizeMongoUri('mongodb://<admin>:<pass123>@127.0.0.1:27017/'),
    'mongodb://admin:pass123@127.0.0.1:27017/'
  );
  assert.equal(normalizeMongoUri(''), '');
  assert.equal(normalizeMongoUri(null), '');
});

test('AI structured output validation rejects empty or incomplete generated data', () => {
  const item = { category: 'Protection', action: 'Stay indoors', reason: 'High PM2.5', urgency: 'High' };
  assert.deepEqual(validateStructuredItems([item], Object.keys(item), 4), [item]);
  assert.throws(() => validateStructuredItems([], Object.keys(item), 4), /invalid structured response/);
  assert.throws(() => validateStructuredItems([{}], Object.keys(item), 4), /invalid structured response/);
  assert.throws(() => validateStructuredItems(Array(5).fill(item), Object.keys(item), 4), /invalid structured response/);
  assert.throws(() => validateStructuredItems([item], Object.keys(item), 4, 4), /invalid structured response/);
});

/**
 * AirGuard AI - Integration and security test suite.
 *
 * Requires a running server: npm start (in another terminal), then npm test.
 * Tests assert real response shapes and explicit unavailable states; they do
 * not accept fabricated values as a substitute for a working endpoint.
 */

require('dotenv').config();
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../server/config/security');

const http = require('node:http');
const app = require('../server/app');
const { connectDB } = require('../server/config/db');

let BASE_URL = process.env.TEST_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
let serverInstance = null;
const User = require('../server/models/User');
const CommunityPost = require('../server/models/CommunityPost');
const EcoActivity = require('../server/models/EcoActivity');
const Notification = require('../server/models/Notification');
const ChatSession = require('../server/models/ChatSession');

const runTests = async () => {
  // Ensure server is reachable, or launch ephemeral instance automatically
  let isReachable = false;
  try {
    const probe = await fetch(`${BASE_URL}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (probe.ok) isReachable = true;
  } catch (_err) {}

  if (!isReachable) {
    await connectDB().catch(() => {});
    await new Promise((resolve) => {
      serverInstance = http.createServer(app);
      serverInstance.listen(0, '127.0.0.1', () => {
        const port = serverInstance.address().port;
        BASE_URL = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  }

  console.log('====================================================');
  console.log('  AIRGUARD AI - INTEGRATION & SECURITY TEST SUITE');
  console.log(`  Target URL: ${BASE_URL}`);
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;
  const failures = [];

  const test = async (name, fn) => {
    process.stdout.write(`[TEST] ${name} ... `);
    try {
      await fn();
      console.log('PASSED');
      passed += 1;
    } catch (err) {
      console.log('FAILED');
      console.error(`       ${err.message}`);
      failed += 1;
      failures.push(name);
    }
  };

  const req = async (path, options = {}) => {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(`${BASE_URL}${path}`, { ...options, headers });
    const text = await response.text();
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch (_err) {
      body = { raw: text };
    }
    return { status: response.status, ok: response.ok, body, headers: response.headers, text };
  };

  const authHeaders = (token) => ({ Authorization: `Bearer ${token}` });

  const assertNoLeaks = (body) => {
    const serialised = JSON.stringify(body);
    assert.doesNotMatch(serialised, /mongodb\+srv:|AIza[0-9A-Za-z_-]{20,}|"stack"\s*:/i);
  };

  const testEmail = `integration_${Date.now()}@airguard.local`;
  const testPassword = 'IntegrationTest123!';
  let authToken = '';
  let testUserId = '';
  let postId = '';
  let geminiConfigured = false;
  let databaseSource = null;
  let secondaryUserId = '';
  let secondaryToken = '';

  // ---------------------------------------------------------------- health
  await test('Health endpoint reports real database and AI configuration state', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'online');
    assert.equal(res.body.database.connected, true);
    assert.equal(typeof res.body.geminiAi.configured, 'boolean');
    geminiConfigured = res.body.geminiAi.configured === true;
    databaseSource = res.body.database.source;
    assert.ok(databaseSource, 'health must report the active database source');
    assert.equal(res.body.database.error, null);
    assert.equal(res.body.openMeteo.status, 'external-service');
    assertNoLeaks(res.body);
  });

  // ------------------------------------------------------------ registration
  await test('Registration creates a real account with a safe public user shape', async () => {
    const res = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Integration Tester',
        email: testEmail,
        password: testPassword,
        city: 'New Delhi',
        country: 'India',
        lifestyle: 'Active',
        familySize: 3
      })
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.success, true);
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, testEmail.toLowerCase());
    assert.equal(res.body.user.password, undefined);
    assert.equal(res.body.user.alertPreferences.enabled, true);
    authToken = res.body.token;
    testUserId = String(res.body.user.id);
    assertNoLeaks(res.body);
  });

  await test('Registration rejects a password shorter than 8 characters', async () => {
    const res = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Short Password', email: `short_${Date.now()}@airguard.local`, password: '123' })
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.match(res.body.error, /8 and 128 characters/);
  });

  await test('Registration rejects duplicate email with conflict status', async () => {
    const res = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Duplicate', email: testEmail, password: testPassword })
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.success, false);
  });

  await test('Login rejects an incorrect password without account enumeration', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: 'WrongPassword123!' })
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.success, false);
    assert.match(res.body.error, /Invalid email or password/);
  });

  await test('Login returns a JWT and no password hash', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: testPassword })
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.password, undefined);
    authToken = res.body.token;
  });

  // --------------------------------------------------------------- auth/N/JWT
  await test('Protected route rejects missing and malformed tokens', async () => {
    const missing = await req('/api/auth/me');
    assert.equal(missing.status, 401);
    const malformed = await req('/api/auth/me', { headers: { Authorization: 'Bearer not-a-jwt' } });
    assert.equal(malformed.status, 401);
    assertNoLeaks(malformed.body);
  });

  await test('Protected route succeeds with a valid Bearer token', async () => {
    const res = await req('/api/auth/me', { headers: authHeaders(authToken) });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.email, testEmail);
    assert.equal(String(res.body.user.id), testUserId);
    assert.equal(res.body.user.password, undefined);
  });

  await test('JWT verification rejects wrong secrets, alg:none, missing claims and expiry', async () => {
    const wrongSecret = jwt.sign({ id: testUserId }, 'a'.repeat(40), { algorithm: 'HS256' });
    const noId = jwt.sign({}, getJwtSecret(), { algorithm: 'HS256' });
    const badId = jwt.sign({ id: 42 }, getJwtSecret(), { algorithm: 'HS256' });
    const expired = jwt.sign({ id: testUserId }, getJwtSecret(), { algorithm: 'HS256', expiresIn: -10 });
    const algNone = jwt.sign({ id: testUserId }, '', { algorithm: 'none' });

    for (const token of [wrongSecret, noId, badId, expired, algNone]) {
      const res = await req('/api/auth/me', { headers: authHeaders(token) });
      assert.equal(res.status, 401, `token should be rejected: ${token.slice(0, 20)}`);
      assertNoLeaks(res.body);
    }
  });

  await test('Bearer scheme is case-insensitive but rejects other schemes', async () => {
    const lower = await req('/api/auth/me', { headers: { Authorization: `bearer ${authToken}` } });
    assert.equal(lower.status, 200);
    const basic = await req('/api/auth/me', { headers: { Authorization: `Basic ${authToken}` } });
    assert.equal(basic.status, 401);
  });

  await test('Profile update validates coordinates and persists safe fields', async () => {
    const invalid = await req('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(authToken),
      body: JSON.stringify({ latitude: 95 })
    });
    assert.equal(invalid.status, 400);

    const valid = await req('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(authToken),
      body: JSON.stringify({ city: 'Test City', latitude: 28.6139, longitude: 77.209, theme: 'dark' })
    });
    assert.equal(valid.status, 200);
    assert.equal(valid.body.user.latitude, 28.6139);
    assert.equal(valid.body.user.theme, 'dark');
    assert.equal(valid.body.user.password, undefined);
  });

  await test('Profile update rejects fractional integers and invalid alert preferences', async () => {
    const fractional = await req('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(authToken),
      body: JSON.stringify({ familySize: 3.9 })
    });
    assert.equal(fractional.status, 400);

    const invalidPreference = await req('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(authToken),
      body: JSON.stringify({ alertPreferences: { aqiThreshold: 900 } })
    });
    assert.equal(invalidPreference.status, 400);

    const emailPreference = await req('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(authToken),
      body: JSON.stringify({ alertPreferences: { emailAlerts: true } })
    });
    assert.equal(emailPreference.status, 400);
    assert.match(emailPreference.body.error, /not available/);
  });

  // ------------------------------------------------- Open-Meteo integration
  await test('Current AQI endpoint returns reported values with honest nulls or upstream state', async () => {
    const res = await req('/api/air-quality/current?lat=28.6139&lon=77.2090');
    if (res.status === 502) {
      assert.equal(res.body.success, false);
      assert.match(res.body.error, /Open-Meteo|upstream/i);
      return;
    }
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.success, true);
    assert.equal(res.body.source, 'Open-Meteo Air Quality Global API');
    assert.ok('usAqi' in res.body);
    assert.ok(res.body.timestamp === null || typeof res.body.timestamp === 'string');
    assert.ok(res.body.pollutants);

    for (const [key, pollutant] of Object.entries(res.body.pollutants)) {
      assert.ok(key);
      assert.equal(pollutant.value === null || Number.isFinite(pollutant.value), true);
    }
    if (typeof res.body.usAqi === 'number') {
      assert.notEqual(res.body.category, 'Data Unavailable');
    } else {
      assert.equal(res.body.category, 'Data Unavailable');
    }
    assert.equal(typeof res.body.meta.cached, 'boolean');
    assertNoLeaks(res.body);
  });

  await test('Geocoding search returns real coordinates for a known city', async () => {
    const res = await req('/api/air-quality/search?q=London');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.success, true);
    assert.ok(res.body.results.length > 0);
    assert.equal(Number.isFinite(res.body.results[0].latitude), true);
    assert.equal(Number.isFinite(res.body.results[0].longitude), true);
  });

  await test('Coordinate validation rejects out-of-range latitude and longitude', async () => {
    const badLat = await req('/api/air-quality/current?lat=95.5&lon=77.2090');
    assert.equal(badLat.status, 400);
    const badLon = await req('/api/air-quality/current?lat=28.6&lon=-195');
    assert.equal(badLon.status, 400);
    const nonNumeric = await req('/api/air-quality/current?lat=abc&lon=77');
    assert.equal(nonNumeric.status, 400);
  });

  await test('City lookup with no geocoding result returns 404, not a default city', async () => {
    const res = await req('/api/air-quality/current?city=zzzznotarealcityzzzz');
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
    assert.match(res.body.error, /No coordinates found/);
  });

  await test('Forecast endpoint returns real hourly arrays from Open-Meteo or upstream state', async () => {
    const res = await req('/api/air-quality/forecast?lat=28.6139&lon=77.2090');
    if (res.status === 502) {
      assert.equal(res.body.success, false);
      assert.match(res.body.error, /Open-Meteo|upstream/i);
      return;
    }
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.success, true);
    assert.ok(Array.isArray(res.body.hourly.time));
    assert.ok(Array.isArray(res.body.hourly.pm2_5));
    assert.equal(res.body.hourly.time.length, res.body.hourly.pm2_5.length);
    for (const value of res.body.hourly.pm2_5.slice(0, 24)) {
      assert.equal(value === null || Number.isFinite(value), true);
    }
  });

  // ------------------------------------------------------------ cache behaviour
  await test('Atmospheric cache is keyed by exact coordinates and reports its own hits', async () => {
    const query = '/api/air-quality/current?lat=28.6138&lon=77.2091';
    const first = await req(query);
    if (first.status === 502) {
      assert.equal(first.body.success, false);
      return;
    }
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.meta.cached, false);
    const second = await req(query);
    assert.equal(second.status, 200);
    assert.equal(second.body.meta.cached, true);
    assert.equal(typeof second.body.meta.latencyMs, 'number');
  });

  await test('Geocoding cache reports a hit for a repeated query', async () => {
    const query = '/api/air-quality/search?q=Berlin';
    const first = await req(query);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.meta.cached, false);
    const second = await req(query);
    assert.equal(second.status, 200);
    assert.equal(second.body.meta.cached, true);
    assert.equal(second.body.meta.ttlSeconds, 900);
  });

  // ---------------------------------------------------------------- eco tools
  await test('Eco comparison uses the published petrol-car baseline exactly', async () => {
    const res = await req('/api/eco/compare', {
      method: 'POST',
      body: JSON.stringify({ startLocation: 'Green Park', destination: 'Connaught Place', distanceKm: 10 })
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.baseline.totalEmissionsKg, 1.7);
    assert.equal(res.body.baseline.factor, '170 g CO2/km');
    const cycle = res.body.comparisons.find((mode) => mode.modeId === 'cycle');
    assert.equal(cycle.emissionsKg, 0);
  });

  await test('Eco calculator rejects out-of-range distance instead of silently clamping', async () => {
    const res = await req('/api/eco/compare', {
      method: 'POST',
      body: JSON.stringify({ distanceKm: -5 })
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });

  await test('Eco activity log returns a transparent breakdown', async () => {
    const res = await req('/api/eco/activity', {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify({ actionType: 'public_transport', distanceKm: 15, notes: 'Metro commute' })
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.activity.savedEmissionsKg, 2.025);
    assert.match(res.body.impactBreakdown.disclaimer, /estimates, not verified carbon offsets/);
    assert.ok(res.body.impactBreakdown.estimateNote);
  });

  await test('Tree action reports no immediate avoided CO2 saving', async () => {
    const res = await req('/api/eco/activity', {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify({ actionType: 'tree_planted' })
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.activity.savedEmissionsKg, 0);
    assert.match(res.body.impactBreakdown.estimateNote, /No CO2 saving is credited/);
  });

  await test('Eco history returns plain lean documents with a bounded limit', async () => {
    const res = await req('/api/eco/history?limit=5', { headers: authHeaders(authToken) });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.activities));
    assert.ok(res.body.activities.length <= 5);
    for (const activity of res.body.activities) {
      assert.equal(activity.$__, undefined);
      assert.ok(activity._id);
    }
  });

  await test('Eco summary aggregates only logged activities', async () => {
    const res = await req('/api/eco/summary', { headers: authHeaders(authToken) });
    assert.equal(res.status, 200);
    assert.equal(res.body.summary.totalActivitiesLogged, 2);
    assert.equal(res.body.summary.weeklyChart.savingsKg.length, 7);
    assert.equal(res.body.summary.assumptions.baselinePetrolCarGramsPerKm, 170);
  });

  // --------------------------------------------------------------- community
  await test('Community post creation and listing work with moderation', async () => {
    const created = await req('/api/community/posts', {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify({
        category: 'Clean Air Tip',
        title: 'Seal balcony doors during inversions',
        content: 'Weatherstrips reduced indoor particle levels in my apartment.'
      })
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    postId = String(created.body.post._id);
    assert.equal(created.body.post.isModerated, true);

    const listed = await req('/api/community/posts');
    assert.equal(listed.status, 200);
    assert.ok(listed.body.posts.some((post) => String(post._id) === postId));
  });

  await test('Community moderation rejects spam content', async () => {
    const res = await req('/api/community/posts', {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify({ title: 'Great product', content: 'Buy now from my affiliate link today.' })
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /community safety guidelines/);

    const punctuated = await req('/api/community/posts', {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify({ title: 'Great product!', content: 'This is spam.' })
    });
    assert.equal(punctuated.status, 400);
    assert.match(punctuated.body.error, /community safety guidelines/);
  });

  await test('Community like endpoint toggles and counts likes correctly', async () => {
    const liked = await req(`/api/community/posts/${postId}/like`, {
      method: 'POST',
      headers: authHeaders(authToken)
    });
    assert.equal(liked.status, 200);
    assert.equal(liked.body.liked, true);
    assert.equal(liked.body.likesCount, 1);

    const unliked = await req(`/api/community/posts/${postId}/like`, {
      method: 'POST',
      headers: authHeaders(authToken)
    });
    assert.equal(unliked.status, 200);
    assert.equal(unliked.body.liked, false);
    assert.equal(unliked.body.likesCount, 0);
  });

  await test('Community challenges expose goals without invented participant counts', async () => {
    const res = await req('/api/community/challenges');
    assert.equal(res.status, 200);
    assert.ok(res.body.challenges.length > 0);
    for (const challenge of res.body.challenges) {
      assert.ok(challenge.id && challenge.title && challenge.badge && challenge.goal);
      assert.equal(challenge.participantsCount, 0);
    }
  });

  await test('Community leaderboard exposes real aggregated eco activity', async () => {
    const res = await req('/api/community/leaderboard');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.leaderboard));
    assert.ok(res.body.leaderboard.length > 0);
    res.body.leaderboard.forEach((entry, index) => {
      assert.equal(entry.rank, index + 1);
      assert.ok(Number.isFinite(entry.totalPoints));
      assert.ok(Number.isFinite(entry.totalSavedCo2Kg));
      assert.ok(Number.isFinite(entry.actionsCount));
    });
  });

  await test('Community post rejects under-length content', async () => {
    const res = await req('/api/community/posts', {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify({ title: 'Hi', content: 'too short' })
    });
    assert.equal(res.status, 400);
  });

  // ----------------------------------------------------------- notifications
  await test('Notification thresholds update and are echoed as numbers', async () => {
    const res = await req('/api/notifications/preferences', {
      method: 'PUT',
      headers: authHeaders(authToken),
      body: JSON.stringify({ enabled: true, aqiThreshold: 120, pm25Threshold: 45 })
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.alertPreferences.aqiThreshold, 120);
    assert.equal(res.body.alertPreferences.pm25Threshold, 45);
  });

  await test('Notification feed returns an array and a numeric unread count', async () => {
    const res = await req('/api/notifications', { headers: authHeaders(authToken) });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.notifications));
    assert.equal(typeof res.body.unreadCount, 'number');
    assert.ok(res.body.notifications.length > 0);
    const welcomeAlerts = res.body.notifications.filter((item) => item.title === 'Welcome to AirGuard AI');
    assert.equal(welcomeAlerts.length, 1, 'welcome alert must be created atomically once');
    assert.ok(res.body.unreadCount >= 1, 'welcome alert must be included in the unread count');
  });

  await test('Notification mark-read and read-all endpoints work', async () => {
    const feed = await req('/api/notifications', { headers: authHeaders(authToken) });
    const unread = feed.body.notifications.find((item) => !item.read);
    assert.ok(unread, 'a known unread notification is required to exercise single-read');
    const single = await req(`/api/notifications/${unread._id}/read`, {
      method: 'PUT',
      headers: authHeaders(authToken)
    });
    assert.equal(single.status, 200);
    assert.equal(single.body.notification.read, true);
    const all = await req('/api/notifications/read-all', {
      method: 'PUT',
      headers: authHeaders(authToken)
    });
    assert.equal(all.status, 200);
    const after = await req('/api/notifications', { headers: authHeaders(authToken) });
    assert.equal(after.body.unreadCount, 0);
  });

  // --------------------------------------------------------------------- AI
  await test('AI chat rejects an empty message with a validation error', async () => {
    const res = await req('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ message: '   ' })
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });

  await test('AI chat returns a real configured reply or an explicit missing-key state', async () => {
    const res = await req('/api/ai/chat', {
      method: 'POST',
      headers: { ...authHeaders(authToken), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Given no measurement, how should I dress for outdoor air today?',
        language: 'en',
        context: { aqi: null, pm25: null, city: 'Test City' }
      })
    });
    if (geminiConfigured) {
      assert.equal(res.status, 200, `Gemini is configured but chat failed: ${res.text}`);
      assert.ok(res.body.reply.length > 0);
      assert.ok(res.body.modelUsed);
      assert.equal(res.body.success, true);
    } else {
      assert.equal(res.status, 503);
      assert.equal(res.body.code, 'MISSING_API_KEY');
    }
    assertNoLeaks(res.body);
  });

  await test('AI recommendations return exactly four validated items or missing-key state', async () => {
    const res = await req('/api/ai/recommendations', {
      method: 'POST',
      body: JSON.stringify({ aqi: 185, pm25: 110, city: 'Delhi' })
    });
    if (geminiConfigured) {
      assert.equal(res.status, 200, `Gemini is configured but recommendations failed: ${res.text}`);
      assert.ok(Array.isArray(res.body.data));
      assert.equal(res.body.data.length, 4);
      for (const item of res.body.data) {
        for (const field of ['category', 'action', 'reason', 'urgency']) {
          assert.equal(typeof item[field], 'string');
          assert.ok(item[field].trim().length > 0);
        }
      }
    } else {
      assert.equal(res.status, 503);
      assert.equal(res.body.code, 'MISSING_API_KEY');
    }
  });

  await test('AI daily plan returns exactly five validated slots or missing-key state', async () => {
    const res = await req('/api/ai/daily-plan', {
      method: 'POST',
      body: JSON.stringify({ aqi: null, city: 'Delhi', lifestyle: 'Active' })
    });
    if (geminiConfigured) {
      assert.equal(res.status, 200, `Gemini is configured but daily plan failed: ${res.text}`);
      assert.ok(Array.isArray(res.body.dailyPlan));
      assert.equal(res.body.dailyPlan.length, 5);
      for (const item of res.body.dailyPlan) {
        for (const field of ['period', 'recommendation', 'why']) {
          assert.equal(typeof item[field], 'string');
          assert.ok(item[field].trim().length > 0);
        }
      }
    } else {
      assert.equal(res.status, 503);
      assert.equal(res.body.code, 'MISSING_API_KEY');
    }
  });

  await test('AI guidance returns four validated items or missing-key state', async () => {
    const res = await req('/api/ai/guidance', {
      method: 'POST',
      body: JSON.stringify({ focus: 'indoor', aqi: null, city: 'Delhi' })
    });
    if (geminiConfigured) {
      assert.equal(res.status, 200, `Gemini is configured but guidance failed: ${res.text}`);
      assert.equal(res.body.focus, 'indoor');
      assert.equal(res.body.guidance.length, 4);
      for (const item of res.body.guidance) {
        for (const field of ['title', 'detail', 'why']) {
          assert.equal(typeof item[field], 'string');
          assert.ok(item[field].trim().length > 0);
        }
      }
    } else {
      assert.equal(res.status, 503);
      assert.equal(res.body.code, 'MISSING_API_KEY');
    }
  });

  await test('AI chat history is readable and clearable by the owning user', async () => {
    const history = await req('/api/ai/history', { headers: authHeaders(authToken) });
    assert.equal(history.status, 200);
    assert.ok(Array.isArray(history.body.messages));
    if (geminiConfigured) {
      assert.ok(history.body.messages.length >= 2, 'persisted chat history must not be vacuous');
    }
    const cleared = await req('/api/ai/history', { method: 'DELETE', headers: authHeaders(authToken) });
    assert.equal(cleared.status, 200);
    const after = await req('/api/ai/history', { headers: authHeaders(authToken) });
    assert.equal(after.body.messages.length, 0);
  });

  // ------------------------------------------------------ security & headers
  await test('Helmet security headers block inline scripts and framing', async () => {
    const res = await req('/api/health');
    const csp = res.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src-attr 'none'/);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(res.headers.get('strict-transport-security') || '', /max-age=/);
  });

  await test('X-Powered-By is removed and X-Response-Time is real', async () => {
    const res = await req('/api/health');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.match(res.headers.get('x-response-time') || '', /^\d+(\.\d+)?ms$/);
  });

  await test('API rate-limit headers are present on rate-limited routes', async () => {
    const res = await req('/api/air-quality/search?q=London');
    assert.match(res.headers.get('ratelimit') || '', /limit=300, remaining=\d+, reset=\d+/);
    assert.equal(res.headers.get('ratelimit-policy'), '300;w=900');
  });

  await test('Authentication rate limiter exposes its own limit headers', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'attacker@airguard.local', password: 'bad' })
    });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('ratelimit') || '', /limit=60, remaining=\d+, reset=\d+/);
    assert.equal(res.headers.get('ratelimit-policy'), '60;w=900');
  });

  await test('CORS allowlist accepts the deployed and local frontend origins', async () => {
    for (const origin of [
      'https://airguard-ai-beta.vercel.app',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:5173',
      'http://127.0.0.1:5173'
    ]) {
      const allowed = await req('/api/health', { headers: { Origin: origin } });
      assert.equal(allowed.headers.get('access-control-allow-origin'), origin, `origin ${origin} was rejected`);
    }

    // Same-origin host matching permits any verified deployment URL
    const previewOrigin = 'https://airguard-ai-beta-nine-black.vercel.app';
    const sameOrigin = await req('/api/health', {
      headers: { Origin: previewOrigin, 'X-Forwarded-Host': 'airguard-ai-beta-nine-black.vercel.app' }
    });
    assert.equal(sameOrigin.headers.get('access-control-allow-origin'), previewOrigin);

    const rejected = await req('/api/health', { headers: { Origin: 'https://evil.example' } });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.body.success, false);
    assert.match(rejected.body.error, /Origin not allowed/);
    const wildcard = await req('/api/health', { headers: { Origin: '*' } });
    assert.equal(wildcard.status, 403);
  });

  await test('CORS preflight returns methods, headers and no cookie credentials', async () => {
    const res = await req('/api/air-quality/current', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://airguard-ai-beta.vercel.app',
        'Access-Control-Request-Method': 'PATCH',
        'Access-Control-Request-Headers': 'content-type,authorization'
      }
    });
    assert.equal(res.status, 204);
    const methods = res.headers.get('access-control-allow-methods') || '';
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      assert.match(methods, new RegExp(`\\b${method}\\b`));
    }
    const headers = res.headers.get('access-control-allow-headers') || '';
    assert.match(headers, /Content-Type/i);
    assert.match(headers, /Authorization/i);
    assert.equal(res.headers.get('access-control-allow-credentials'), null);
  });

  await test('Oversized JSON bodies are rejected with 413', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.co', password: 'x', padding: 'x'.repeat(300 * 1024) })
    });
    assert.equal(res.status, 413);
    assert.equal(res.body.error, 'Request payload is too large.');
  });

  await test('Malformed JSON is rejected with a safe client message', async () => {
    const response = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken":'
    });
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.error, 'Malformed JSON request body.');
  });

  await test('NoSQL operator injection is neutralised and cannot authenticate', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: { $gt: '' }, password: 'Password123' })
    });
    assert.ok([400, 401].includes(res.status));
    assert.equal(res.body.success, false);
    assertNoLeaks(res.body);
  });

  await test('Unknown API routes return JSON 404 instead of the SPA shell', async () => {
    const res = await req('/api/no-such-endpoint');
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
    assert.match(res.body.error, /API endpoint not found/);
  });

  // -------------------------------------------------------------- static SPA
  await test('Static assets and HTML revalidate so deployments are not stale', async () => {
    const css = await fetch(`${BASE_URL}/css/style.css`);
    assert.match(css.headers.get('cache-control') || '', /max-age=0/);
    const index = await fetch(`${BASE_URL}/index.html`);
    assert.match(index.headers.get('cache-control') || '', /no-cache/);
  });

  await test('Served login page contains no inline scripts or event handlers', async () => {
    const res = await fetch(`${BASE_URL}/login.html`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i);
    assert.doesNotMatch(html, /\son(click|change|load|submit|input)\s*=/i);
    assert.match(html, /<script src="\/js\/login\.js"/);
  });

  await test('Every HTML page is free of inline scripts and event handler attributes', async () => {
    const publicDir = path.join(__dirname, '..', 'public');
    const pages = fs.readdirSync(publicDir).filter((name) => name.endsWith('.html'));
    assert.ok(pages.length >= 15);
    for (const page of pages) {
      const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
      assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i, `${page} contains an inline script`);
      assert.doesNotMatch(html, /\son(click|change|load|submit|input|error)\s*=/i, `${page} contains an inline handler`);
      assert.doesNotMatch(html, /\\"/, `${page} contains escaped attribute quotes`);
      assert.doesNotMatch(html, /à®|à¯|â‰|â€|Ã/, `${page} contains mojibake`);
      for (const match of html.matchAll(/\bintegrity="([^"]+)"/gi)) {
        assert.match(match[1], /^sha384-[A-Za-z0-9+/=]+$/, `${page} has a malformed SRI value`);
      }
    }
  });

  await test('Unknown non-API path serves the application shell', async () => {
    const res = await fetch(`${BASE_URL}/some/client/route`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /<!DOCTYPE html>/);
    assert.match(html, /main-content/);
  });

  await test('Password update validates current password and invalidates the old credential', async () => {
    const email = `password_${Date.now()}@airguard.local`;
    const initialPassword = 'PasswordTest123!';
    const nextPassword = 'NewPasswordTest123!';
    const registered = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Password Tester', email, password: initialPassword })
    });
    assert.equal(registered.status, 201, JSON.stringify(registered.body));
    secondaryUserId = String(registered.body.user.id);

    const missingCurrent = await req('/api/auth/password', {
      method: 'PUT',
      headers: authHeaders(registered.body.token),
      body: JSON.stringify({ newPassword: nextPassword })
    });
    assert.equal(missingCurrent.status, 400);
    assert.match(missingCurrent.body.error, /Current password is required/);

    const shortNew = await req('/api/auth/password', {
      method: 'PUT',
      headers: authHeaders(registered.body.token),
      body: JSON.stringify({ currentPassword: initialPassword, newPassword: 'short' })
    });
    assert.equal(shortNew.status, 400);

    const wrongCurrent = await req('/api/auth/password', {
      method: 'PUT',
      headers: authHeaders(registered.body.token),
      body: JSON.stringify({ currentPassword: 'WrongPassword123!', newPassword: nextPassword })
    });
    assert.equal(wrongCurrent.status, 401);

    const updated = await req('/api/auth/password', {
      method: 'PUT',
      headers: authHeaders(registered.body.token),
      body: JSON.stringify({ currentPassword: initialPassword, newPassword: nextPassword })
    });
    assert.equal(updated.status, 200);

    const oldLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: initialPassword })
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: nextPassword })
    });
    assert.equal(newLogin.status, 200);
    secondaryToken = newLogin.body.token;

    const staleSession = await req('/api/auth/me', { headers: authHeaders(registered.body.token) });
    assert.equal(staleSession.status, 401, 'password change must revoke the previous JWT');
    const freshSession = await req('/api/auth/me', { headers: authHeaders(secondaryToken) });
    assert.equal(freshSession.status, 200);
  });

  await test('Chat history is isolated between users', async () => {
    if (geminiConfigured) {
      const chat = await req('/api/ai/chat', {
        method: 'POST',
        headers: authHeaders(authToken),
        body: JSON.stringify({ message: 'Short isolation check', language: 'en', context: {} })
      });
      assert.equal(chat.status, 200, `Chat setup failed: ${chat.text}`);
    }

    const otherHistory = await req('/api/ai/history', { headers: authHeaders(secondaryToken) });
    assert.equal(otherHistory.status, 200);
    assert.equal(otherHistory.body.messages.length, 0);

    const attemptedDelete = await req('/api/ai/history', { method: 'DELETE', headers: authHeaders(secondaryToken) });
    assert.equal(attemptedDelete.status, 200);

    const ownerHistory = await req('/api/ai/history', { headers: authHeaders(authToken) });
    assert.equal(ownerHistory.status, 200);
    if (geminiConfigured) {
      assert.ok(ownerHistory.body.messages.length > 0, 'the other user must not clear this history');
    }
  });

  await test('Logout revokes the current JWT server-side', async () => {
    const before = await req('/api/auth/me', { headers: authHeaders(secondaryToken) });
    assert.equal(before.status, 200);

    const logout = await req('/api/auth/logout', {
      method: 'POST',
      headers: authHeaders(secondaryToken)
    });
    assert.equal(logout.status, 200);
    assert.equal(logout.body.success, true);

    const after = await req('/api/auth/me', { headers: authHeaders(secondaryToken) });
    assert.equal(after.status, 401);
    assert.equal(after.body.code, 'UNAUTHORIZED');
  });

  await test('Unmatched non-GET paths return JSON 404', async () => {
    const res = await req('/not-a-real-endpoint', { method: 'POST' });
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
    assert.match(res.headers.get('content-type') || '', /application\/json/);
  });

  // ------------------------------------------------------------------ cleanup
  await test('Integration test data cleanup removes all created records', async () => {
    const userIds = [testUserId, secondaryUserId].filter(Boolean).map((id) => new mongoose.Types.ObjectId(id));
    if (!userIds.length) return;

    const isProduction = process.env.NODE_ENV === 'production';
    const candidates = [];
    const addCandidate = (uri) => {
      if (uri && !candidates.includes(uri)) candidates.push(uri);
    };

    // Match the URI the running server actually selected, as reported by health.
    addCandidate(process.env.TEST_DB_URI);
    if (databaseSource === 'development-fallback') addCandidate(process.env.DEV_DB_FALLBACK_URI);
    if (databaseSource === 'primary') addCandidate(process.env.MONGODB_URI);
    if (isProduction) {
      addCandidate(process.env.MONGODB_URI);
    } else {
      addCandidate(process.env.DEV_DB_FALLBACK_URI);
      addCandidate(process.env.MONGODB_URI);
      addCandidate('mongodb://127.0.0.1:27017/airguard');
    }
    if (!candidates.length) return;

    let connected = false;
    for (const uri of candidates) {
      try {
        await mongoose.connect(uri, {
          serverSelectionTimeoutMS: 5000,
          dbName: process.env.TEST_DB_NAME || undefined
        });
        connected = true;
        break;
      } catch (err) {
        const safeMessage = String(err.message || err).split('\n')[0];
        console.warn(`[Cleanup] Database candidate unavailable: ${safeMessage}`);
      }
    }

    if (!connected) {
      throw new Error('no configured database was reachable for cleanup');
    }

    try {
      await Promise.all([
        User.deleteMany({ _id: { $in: userIds } }),
        CommunityPost.deleteMany({ userId: { $in: userIds } }),
        EcoActivity.deleteMany({ userId: { $in: userIds } }),
        Notification.deleteMany({ userId: { $in: userIds } }),
        ChatSession.deleteMany({ userId: { $in: userIds } })
      ]);
    } finally {
      await mongoose.disconnect().catch(() => {});
    }
  });

  console.log('\n====================================================');
  console.log(`  RESULTS: ${passed} PASSED | ${failed} FAILED`);
  if (failures.length) console.log(`  Failed: ${failures.join('; ')}`);
  console.log('====================================================');

  if (serverInstance) {
    await new Promise((resolve) => serverInstance.close(resolve));
  }

  process.exit(failed > 0 ? 1 : 0);
};

runTests().catch((err) => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});

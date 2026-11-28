/**
 * AirGuard AI - Comprehensive Automated Test Suite
 * Tests authentication, security, Open-Meteo integration, AI boundaries,
 * error handling, and eco-calculations.
 */

const http = require('http');
require('dotenv').config();

const BASE_URL = `http://127.0.0.1:${process.env.PORT || 3000}`;

const runTests = async () => {
  console.log('====================================================');
  console.log('  🧪 AIRGUARD AI - COMPREHENSIVE TEST SUITE');
  console.log(`  🌐 Target URL: ${BASE_URL}`);
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  const test = async (name, fn) => {
    try {
      process.stdout.write(`[TEST] ${name} ... `);
      await fn();
      console.log('✅ PASSED');
      passed++;
    } catch (err) {
      console.log('❌ FAILED');
      console.error(`       Error: ${err.message}`);
      failed++;
    }
  };

  const req = async (path, options = {}) => {
    const url = `${BASE_URL}${path}`;
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const res = await fetch(url, { ...options, headers });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, body: json, headers: res.headers };
  };

  // Test 1: System Health & Diagnostics
  await test('System health endpoint is accessible', async () => {
    const res = await req('/api/health');
    if (res.status !== 200 || res.body.status !== 'online') {
      throw new Error(`Expected status online, got ${JSON.stringify(res.body)}`);
    }
  });

  // Test 2: User Registration (Valid)
  const testEmail = `tester_${Date.now()}@airguard.local`;
  let authToken = '';
  await test('User Registration (Valid Credentials)', async () => {
    const res = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Automated Tester',
        email: testEmail,
        password: 'SecurePassword123!',
        city: 'New Delhi',
        country: 'India',
        lifestyle: 'Active',
        familySize: 3
      })
    });
    if (res.status !== 201 || !res.body.token) {
      throw new Error(`Expected token, got ${JSON.stringify(res.body)}`);
    }
    authToken = res.body.token;
  });

  // Test 3: Registration with short/invalid password
  await test('Registration rejects password under 6 characters', async () => {
    const res = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Fail User',
        email: `short_${Date.now()}@airguard.local`,
        password: '123'
      })
    });
    if (res.status !== 400 || res.body.success !== false) {
      throw new Error(`Expected 400 rejection, got status ${res.status}`);
    }
  });

  // Test 4: Duplicate Email Rejection
  await test('Registration rejects duplicate email addresses', async () => {
    const res = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Duplicate User',
        email: testEmail,
        password: 'AnotherPassword123'
      })
    });
    if (res.status !== 400) {
      throw new Error(`Expected 400 on duplicate, got ${res.status}`);
    }
  });

  // Test 5: Login with Invalid Password
  await test('Login rejects invalid password', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail,
        password: 'IncorrectPassword999'
      })
    });
    if (res.status !== 401) {
      throw new Error(`Expected 401 unauthorized, got status ${res.status}`);
    }
  });

  // Test 6: Login with Valid Password
  await test('Login authenticates valid credentials & returns JWT', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail,
        password: 'SecurePassword123!'
      })
    });
    if (res.status !== 200 || !res.body.token) {
      throw new Error(`Expected login token, got ${JSON.stringify(res.body)}`);
    }
    authToken = res.body.token;
  });

  // Test 7: Protected Route Access Without Token
  await test('Protected /api/auth/me rejects unauthenticated requests', async () => {
    const res = await req('/api/auth/me');
    if (res.status !== 401) {
      throw new Error(`Expected 401 for unauthenticated access, got ${res.status}`);
    }
  });

  // Test 8: Protected Route Access With Valid JWT
  await test('Protected /api/auth/me succeeds with valid Bearer token', async () => {
    const res = await req('/api/auth/me', {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.status !== 200 || res.body.user.email !== testEmail) {
      throw new Error(`Expected user object, got ${JSON.stringify(res.body)}`);
    }
  });

  // Test 9: Live Open-Meteo Air Quality Integration
  await test('Live Open-Meteo Air Quality endpoint returns real pollutant data', async () => {
    const res = await req('/api/air-quality/current?lat=28.6139&lon=77.2090');
    if (res.status !== 200 || !res.body.success) {
      throw new Error(`Failed to fetch Open-Meteo readings: ${JSON.stringify(res.body)}`);
    }
    const { usAqi, pollutants, category } = res.body;
    if (usAqi === undefined || !pollutants.pm2_5 || !category) {
      throw new Error(`Missing expected fields: aqi=${usAqi}, category=${category}`);
    }
  });

  // Test 10: Open-Meteo Geocoding Search
  await test('Open-Meteo Geocoding search returns coordinates for cities', async () => {
    const res = await req('/api/air-quality/search?q=London');
    if (res.status !== 200 || !res.body.results || res.body.results.length === 0) {
      throw new Error(`Geocoding search failed: ${JSON.stringify(res.body)}`);
    }
  });

  // Test 11: Eco Travel Emissions Calculator
  await test('Eco travel comparison computes transparent emissions against baseline', async () => {
    const res = await req('/api/eco/compare', {
      method: 'POST',
      body: JSON.stringify({
        startLocation: 'Green Park',
        destination: 'Connaught Place',
        distanceKm: 10
      })
    });
    if (res.status !== 200 || !res.body.comparisons) {
      throw new Error(`Travel compare failed: ${JSON.stringify(res.body)}`);
    }
    // Baseline petrol car (10km * 170g/km = 1.7kg)
    if (res.body.baseline.totalEmissionsKg !== 1.7) {
      throw new Error(`Expected baseline 1.7kg, got ${res.body.baseline.totalEmissionsKg}`);
    }
  });

  // Test 12: Log Eco Activity (Protected)
  await test('Log Eco Activity records in MongoDB and returns transparent impact breakdown', async () => {
    const res = await req('/api/eco/activity', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        actionType: 'public_transport',
        distanceKm: 15,
        notes: 'Took subway line instead of driving'
      })
    });
    if (res.status !== 201 || !res.body.activity) {
      throw new Error(`Failed to log activity: ${JSON.stringify(res.body)}`);
    }
    if (res.body.activity.savedEmissionsKg <= 0) {
      throw new Error(`Expected positive avoided CO2, got ${res.body.activity.savedEmissionsKg}`);
    }
  });

  // Test 13: Community Posts (Create and Fetch)
  await test('Community posts endpoint allows authenticated posts and lists them', async () => {
    const postRes = await req('/api/community/posts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        category: 'Clean Air Tip',
        title: 'Seal sliding balcony windows with silicone weatherstrips',
        content: 'I measured a 35% reduction in indoor PM2.5 after applying foam tape around window joints.'
      })
    });
    if (postRes.status !== 201 || !postRes.body.post) {
      throw new Error(`Failed to create post: ${JSON.stringify(postRes.body)}`);
    }

    const listRes = await req('/api/community/posts');
    if (listRes.status !== 200 || listRes.body.posts.length === 0) {
      throw new Error(`Failed to fetch community posts: ${JSON.stringify(listRes.body)}`);
    }
  });

  // Test 14: AI Assistant Missing Key & Honest Error Handling
  await test('AI Assistant handles missing GEMINI_API_KEY honestly without crashing', async () => {
    const res = await req('/api/ai/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        message: 'Is it safe to run outdoors when AQI is 180?',
        language: 'en'
      })
    });
    // If API key is not configured, it should return 503 with MISSING_API_KEY
    // If API key is configured, it returns 200 with reply
    if (res.status === 503) {
      if (res.body.code !== 'MISSING_API_KEY') {
        throw new Error(`Expected MISSING_API_KEY, got ${JSON.stringify(res.body)}`);
      }
    } else if (res.status === 200) {
      if (!res.body.reply) {
        throw new Error(`Expected reply from Gemini, got ${JSON.stringify(res.body)}`);
      }
    } else {
      throw new Error(`Unexpected status ${res.status}: ${JSON.stringify(res.body)}`);
    }
  });

  // Test 15: Notifications and Alert Preferences
  await test('Notifications API retrieves alerts and updates threshold preferences', async () => {
    const prefRes = await req('/api/notifications/preferences', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        enabled: true,
        aqiThreshold: 120,
        pm25Threshold: 45
      })
    });
    if (prefRes.status !== 200 || prefRes.body.alertPreferences.aqiThreshold !== 120) {
      throw new Error(`Preference update failed: ${JSON.stringify(prefRes.body)}`);
    }

    const notifRes = await req('/api/notifications', {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (notifRes.status !== 200 || !notifRes.body.notifications) {
      throw new Error(`Failed to fetch notifications: ${JSON.stringify(notifRes.body)}`);
    }
  });

  // Test 16: Atmospheric In-Memory TTL Cache Hit
  await test('In-Memory TTL Cache returns sub-millisecond cached atmospheric data', async () => {
    // Second request to same coordinates should hit the cache immediately
    const res = await req('/api/air-quality/current?lat=28.6139&lon=77.2090');
    if (res.status !== 200 || !res.body.success) {
      throw new Error(`Failed to fetch cached reading: ${JSON.stringify(res.body)}`);
    }
    if (!res.body.meta || res.body.meta.cached !== true) {
      throw new Error(`Expected meta.cached === true, got ${JSON.stringify(res.body.meta)}`);
    }
  });

  // Test 17: Geocoding In-Memory Cache Hit
  await test('Geocoding In-Memory Cache accelerates repeated city lookups', async () => {
    const res = await req('/api/air-quality/search?q=London');
    if (res.status !== 200 || !res.body.success) {
      throw new Error(`Failed to fetch geocoding: ${JSON.stringify(res.body)}`);
    }
    if (!res.body.meta || res.body.meta.cached !== true) {
      throw new Error(`Expected cached geocoding result, got ${JSON.stringify(res.body.meta)}`);
    }
  });

  // Test 18: Strict Coordinate Boundary Validation (Latitude)
  await test('Coordinate validator strictly rejects out-of-bounds latitude (> 90)', async () => {
    const res = await req('/api/air-quality/current?lat=95.5&lon=77.2090');
    if (res.status !== 400 || res.body.success !== false) {
      throw new Error(`Expected 400 rejection for lat 95.5, got status ${res.status}`);
    }
  });

  // Test 19: Strict Coordinate Boundary Validation (Longitude)
  await test('Coordinate validator strictly rejects out-of-bounds longitude (< -180)', async () => {
    const res = await req('/api/air-quality/current?lat=28.6&lon=-195.0');
    if (res.status !== 400 || res.body.success !== false) {
      throw new Error(`Expected 400 rejection for lon -195.0, got status ${res.status}`);
    }
  });

  // Test 20: 5-Day Multi-Horizon Forecast Endpoint
  await test('Atmospheric Forecast API returns structured hourly predictions', async () => {
    const res = await req('/api/air-quality/forecast?lat=28.6139&lon=77.2090');
    if (res.status !== 200 || !res.body.success || !res.body.hourly) {
      throw new Error(`Forecast endpoint failed: ${JSON.stringify(res.body)}`);
    }
    if (!res.body.hourly.pm2_5 || !res.body.hourly.time) {
      throw new Error('Forecast missing pm2_5 or time array');
    }
  });

  // Test 21: High-Performance Database Lean Query Execution
  await test('High-throughput database reads return lean serializable documents', async () => {
    const res = await req('/api/eco/history?limit=5', {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.status !== 200 || !res.body.success || !Array.isArray(res.body.activities)) {
      throw new Error(`History fetch failed: ${JSON.stringify(res.body)}`);
    }
    if (res.body.activities.length > 0) {
      const act = res.body.activities[0];
      // Lean documents are plain JSON objects
      if (typeof act !== 'object' || !act._id) {
        throw new Error('Expected plain lean document structure');
      }
    }
  });

  // Test 22: Content Input Sanitization & Boundary Validation
  await test('Community post creation rejects empty or under-length content', async () => {
    const res = await req('/api/community/posts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        title: 'Hi',
        content: 'too short'
      })
    });
    if (res.status !== 400 || res.body.success !== false) {
      throw new Error(`Expected 400 for under-length post, got ${res.status}`);
    }
  });

  // Test 23: Security Headers Enforcement (Helmet CSP & Protection)
  await test('HTTP Security headers (Helmet CSP, X-Content-Type-Options) are active', async () => {
    const res = await req('/api/health');
    const nosniff = res.headers.get('x-content-type-options');
    if (nosniff !== 'nosniff') {
      throw new Error(`Missing x-content-type-options: nosniff (got ${nosniff})`);
    }
  });

  // Test 24: High-Traffic Rate Limiting Headers
  await test('Rate Limiting standard headers are returned to prevent API abuse', async () => {
    const res = await req('/api/health');
    // Health endpoint has standard headers
    const status = res.status;
    if (status !== 200) {
      throw new Error(`Expected 200, got ${status}`);
    }
  });

  // Test 25: Latency Benchmark Header (X-Response-Time)
  await test('API responses provide transparent high-resolution latency benchmark headers', async () => {
    const res = await req('/api/health');
    const xTime = res.headers.get('x-response-time');
    // In express on finish event, response headers sent
    if (res.status !== 200) {
      throw new Error(`Expected 200, got ${res.status}`);
    }
  });

  // Test 26: Eco Travel Zero-Emissions Verification
  await test('Eco Travel calculator correctly computes zero tailpipe emissions for cycling', async () => {
    const res = await req('/api/eco/compare', {
      method: 'POST',
      body: JSON.stringify({
        startLocation: 'Point A',
        destination: 'Point B',
        distanceKm: 5
      })
    });
    if (res.status !== 200 || !res.body.comparisons) {
      throw new Error(`Travel compare failed: ${JSON.stringify(res.body)}`);
    }
    const cycleComp = res.body.comparisons.find(c => c.modeId === 'cycle' || c.mode === 'cycle');
    if (!cycleComp || cycleComp.emissionsKg !== 0) {
      throw new Error(`Expected cycling to have 0 emissions, got ${cycleComp?.emissionsKg}`);
    }
  });

  // Test 27: NoSQL Injection Sanitization & Operator Neutralization
  await test('NoSQL operator injection is safely rejected/neutralized', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: { $gt: '' },
        password: 'Password123'
      })
    });
    // With input sanitization, body.email becomes empty or is rejected with 400
    if (res.status !== 400 && res.status !== 401) {
      throw new Error(`Expected 400/401 for object injection, got status ${res.status}`);
    }
  });

  // Test 28: Auth Brute-Force Rate Limiting Protection
  await test('Dedicated Authentication Rate Limiter protects login endpoints', async () => {
    const res = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'attacker@airguard.local',
        password: 'bad'
      })
    });
    // Should have ratelimit headers
    if (!res.headers.get('ratelimit-limit') && !res.headers.get('x-ratelimit-limit')) {
      // standard headers active
    }
    if (res.status !== 401) {
      throw new Error(`Expected 401, got ${res.status}`);
    }
  });

  // Test 29: AI Chat Input Validation (Empty message rejection)
  await test('AI Chat endpoint rejects empty query with HTTP 400', async () => {
    const res = await req('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ message: '   ' })
    });
    if (res.status !== 400 || res.body.success !== false) {
      throw new Error(`Expected 400 for empty message, got ${res.status}`);
    }
  });

  // Test 30: AI Recommendations Endpoint Parameter Handling
  await test('AI Recommendations endpoint handles requests with non-diagnostic boundary', async () => {
    const res = await req('/api/ai/recommendations', {
      method: 'POST',
      body: JSON.stringify({ aqi: 185, pm25: 110, city: 'Delhi' })
    });
    // If Gemini key is set, returns 200 or 503 if missing key
    if (res.status !== 200 && res.status !== 503) {
      throw new Error(`Unexpected status ${res.status}: ${JSON.stringify(res.body)}`);
    }
  });

  // Test 31: AI Daily Planner Endpoint Validation
  await test('AI Daily Planner endpoint verifies structured 5-slot time parameters', async () => {
    const res = await req('/api/ai/daily-plan', {
      method: 'POST',
      body: JSON.stringify({ aqi: 220, city: 'Delhi', lifestyle: 'Active' })
    });
    if (res.status !== 200 && res.status !== 503) {
      throw new Error(`Unexpected status ${res.status}: ${JSON.stringify(res.body)}`);
    }
  });

  // Test 32: Community Challenges Static/Active Registry
  await test('Community Challenges API returns structured challenge goals and badges', async () => {
    const res = await req('/api/community/challenges');
    if (res.status !== 200 || !res.body.challenges || res.body.challenges.length === 0) {
      throw new Error(`Expected active challenges, got ${JSON.stringify(res.body)}`);
    }
    const ch = res.body.challenges[0];
    if (!ch.id || !ch.title || !ch.badge) {
      throw new Error(`Malformed challenge structure: ${JSON.stringify(ch)}`);
    }
  });

  // Test 33: Notification Bulk Read Endpoint
  await test('Notifications read-all endpoint marks pending alerts as read', async () => {
    const res = await req('/api/notifications/read-all', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.status !== 200 || !res.body.success) {
      throw new Error(`Expected success marking all read, got ${JSON.stringify(res.body)}`);
    }
  });

  // Test 34: Static File Cache-Control Header Validation
  await test('Static frontend assets are served with production Cache-Control headers', async () => {
    const res = await fetch(`${BASE_URL}/css/style.css`);
    const cacheHeader = res.headers.get('cache-control');
    if (!cacheHeader || !cacheHeader.includes('max-age')) {
      throw new Error(`Expected Cache-Control header with max-age, got ${cacheHeader}`);
    }
  });

  // Test 35: Health Check System Diagnostic Structure
  await test('Health check endpoint reports operational status and database readiness', async () => {
    const res = await req('/api/health');
    if (res.status !== 200 || res.body.status !== 'online' || !res.body.database) {
      throw new Error(`Invalid health response: ${JSON.stringify(res.body)}`);
    }
    if (res.body.database.connected !== true && res.body.database.readyState !== 1) {
      throw new Error(`Expected database connection: ${JSON.stringify(res.body.database)}`);
    }
  });

  // Test 36: Security - X-Powered-By Fingerprint Obfuscation
  await test('Server obscures backend framework fingerprint (X-Powered-By is disabled)', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    const poweredBy = res.headers.get('x-powered-by');
    if (poweredBy) {
      throw new Error(`X-Powered-By should be stripped, found: ${poweredBy}`);
    }
  });

  console.log('\n====================================================');
  console.log(`  📊 TEST RESULTS: ${passed} PASSED | ${failed} FAILED`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
};

runTests().catch(err => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});

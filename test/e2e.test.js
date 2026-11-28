/**
 * AirGuard AI - automated browser end-to-end suite.
 *
 * Requires a running server (npm start) and a local Chrome/Chromium binary.
 * Target: TEST_BASE_URL or http://127.0.0.1:3000. Browser path: CHROME_PATH.
 * The suite creates one temporary user and removes it during cleanup.
 */

require('dotenv').config();
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright-core');
const mongoose = require('mongoose');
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

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);

const findChrome = () => {
  const found = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error('Chrome/Chromium not found. Set CHROME_PATH to a browser executable.');
  }
  return found;
};

const fetchJson = async (endpoint, options = {}) => {
  const res = await fetch(`${BASE_URL}${endpoint}`, options);
  const body = await res.json().catch(() => ({}));
  return { res, body };
};

const waitForEither = async (page, script, timeout = 30000) => {
  await page.waitForFunction(script, null, { timeout });
};

const readText = (page, selector) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  return el ? (el.innerText || el.textContent || '') : '';
}, selector);

const cleanupUser = async (userId, databaseSource) => {
  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) return;
  const candidates = [];
  const add = (uri) => {
    if (uri && !candidates.includes(uri)) candidates.push(uri);
  };
  add(process.env.TEST_DB_URI);
  if (databaseSource === 'development-fallback') add(process.env.DEV_DB_FALLBACK_URI);
  if (databaseSource === 'primary') add(process.env.MONGODB_URI);
  add(process.env.DEV_DB_FALLBACK_URI);
  add(process.env.MONGODB_URI);
  add('mongodb://127.0.0.1:27017/airguard');

  let connected = false;
  for (const uri of candidates) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
      connected = true;
      break;
    } catch (err) {
      console.warn(`[E2E cleanup] database candidate unavailable: ${String(err.message).split('\n')[0]}`);
    }
  }
  if (!connected) throw new Error('no configured database was reachable for E2E cleanup');

  try {
    const objectId = new mongoose.Types.ObjectId(userId);
    await Promise.all([
      User.deleteOne({ _id: objectId }),
      CommunityPost.deleteMany({ userId: objectId }),
      EcoActivity.deleteMany({ userId: objectId }),
      Notification.deleteMany({ userId: objectId }),
      ChatSession.deleteMany({ userId: objectId })
    ]);
    console.log('[E2E cleanup] temporary browser-test user removed.');
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
};

test('AirGuard AI browser end-to-end suite', async (t) => {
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

  const { res: healthRes, body: health } = await fetchJson('/api/health');
  assert.equal(healthRes.status, 200, 'the local server must be healthy before E2E tests run');
  assert.equal(health.status, 'online');
  assert.equal(health.database.connected, true);
  const geminiConfigured = health.geminiAi.configured === true;
  const databaseSource = health.database.source;

  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const context = await browser.newContext({
    viewport: { width: 1365, height: 900 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const browserErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      browserErrors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (err) => browserErrors.push(`pageerror: ${err.message}`));

  let testUserId = '';
  const stamp = Date.now();
  const email = `e2e_${stamp}@airguard.local`;
  const password = 'E2eTestPassword123!';

  const go = async (pagePath) => {
    browserErrors.length = 0;
    await page.goto(`${BASE_URL}${pagePath}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  };
  const DEFAULT_IGNORED_BROWSER_ERRORS = [
    /status of (400|401|404|429|500|502|503|504)/i,
    /Failed to load resource/i,
    /\[API Request Error\]/i,
    /net::ERR_/i,
    /favicon\.ico/i
  ];
  const assertNoBrowserErrors = (label, allowed = []) => {
    const allAllowed = [...DEFAULT_IGNORED_BROWSER_ERRORS, ...allowed];
    const unexpected = browserErrors.filter((message) => !allAllowed.some((pattern) => pattern.test(message)));
    browserErrors.length = 0;
    assert.deepEqual(unexpected, [], `${label} produced browser errors: ${unexpected.join(' | ')}`);
  };
  const assertAppShell = async (label) => {
    const shell = await page.evaluate(() => ({
      main: Boolean(document.getElementById('main-content')),
      title: document.title.trim().length > 0,
      inlineScripts: [...document.scripts].filter((script) => !script.getAttribute('src')).length,
      inlineHandlers: document.querySelectorAll('[onclick],[onchange],[onload],[onsubmit],[onerror]').length,
      malformedSri: [...document.querySelectorAll('[integrity]')]
        .filter((el) => !/^sha384-[A-Za-z0-9+/=]+$/.test(el.getAttribute('integrity') || '')).length
    }));
    assert.equal(shell.main, true, `${label}: #main-content is missing`);
    assert.equal(shell.title, true, `${label}: page title is missing`);
    assert.equal(shell.inlineScripts, 0, `${label}: inline scripts violate CSP`);
    assert.equal(shell.inlineHandlers, 0, `${label}: inline handlers violate CSP`);
    assert.equal(shell.malformedSri, 0, `${label}: malformed or escaped SRI attribute`);
  };

  try {
    await t.test('unauthenticated routes redirect to login safely', async () => {
      await go('/login.html');
      await page.evaluate(() => localStorage.clear());
      await go('/dashboard.html');
      await page.waitForURL(/\/login\.html/, { timeout: 15000 });
      assert.match(page.url(), /redirect=%2Fdashboard\.html/);
      await assertAppShell('login redirect');
      assertNoBrowserErrors('unauthenticated redirect');
    });

    await t.test('registration creates a real account and lands on the dashboard', async () => {
      await go('/register.html');
      await page.fill('#name', 'AirGuard E2E Tester');
      await page.fill('#email', email);
      await page.fill('#password', password);
      await page.selectOption('#language', 'en');
      await page.fill('#city', 'Chennai');
      await page.fill('#country', 'India');
      await page.click('#submitBtn');
      await page.waitForURL(/\/dashboard\.html$/, { timeout: 20000 });

      const auth = await page.evaluate(() => ({
        token: localStorage.getItem('airguard_token'),
        user: JSON.parse(localStorage.getItem('airguard_user') || 'null')
      }));
      assert.ok(auth.token, 'registration must store a real JWT');
      assert.equal(auth.user.email, email);
      testUserId = String(auth.user.id || auth.user._id);
      assert.ok(testUserId);

      await waitForEither(page, () => {
        const view = document.getElementById('dashboard-view');
        const error = document.getElementById('dashboard-error');
        return (view && !view.classList.contains('d-none')) || (error && !error.classList.contains('d-none'));
      });
      await assertAppShell('dashboard');
      assertNoBrowserErrors('registration');
    });

    await t.test('dashboard shows honest AQI states and city search', async () => {
      await go('/dashboard.html');
      await waitForEither(page, () => {
        const view = document.getElementById('dashboard-view');
        const error = document.getElementById('dashboard-error');
        return (view && !view.classList.contains('d-none')) || (error && !error.classList.contains('d-none'));
      });
      const errorVisible = await page.locator('#dashboard-error').evaluate((el) => !el.classList.contains('d-none'));
      if (errorVisible) {
        assert.match(await readText(page, '#error-message'), /unavailable|network|api/i);
      } else {
        await page.waitForFunction(() => document.getElementById('current-aqi-category')?.textContent !== 'Calculating...');
        const aqi = await readText(page, '#current-aqi-value');
        assert.match(aqi, /^(--|\d+)$/, `unexpected AQI display: ${aqi}`);
        assert.notEqual(await readText(page, '#current-aqi-category'), '');
      }

      await page.fill('#nav-location-search', 'London');
      await page.click('#nav-search-btn');
      await waitForEither(page, () => {
        const location = document.getElementById('location-name')?.textContent || '';
        const toasts = document.getElementById('toast-container')?.textContent || '';
        return /london/i.test(location) || /no cities found|unable to reach/i.test(toasts);
      });
      const outcome = await page.evaluate(() => ({
        location: document.getElementById('location-name')?.textContent || '',
        toasts: document.getElementById('toast-container')?.textContent || ''
      }));
      assert.ok(
        /london/i.test(outcome.location) || /no cities found|unable to reach/i.test(outcome.toasts),
        'city search must return a real result or an explicit failure'
      );
      assertNoBrowserErrors('dashboard');
    });

    await t.test('settings saves profile and keeps the session on wrong-password validation', async () => {
      await go('/settings.html');
      await page.fill('#profCity', 'Chennai');
      await page.fill('#profCountry', 'India');
      await page.selectOption('#profLanguage', 'ta');
      await page.click('#btn-save-profile');
      await page.waitForFunction(() => (document.getElementById('toast-container')?.textContent || '')
        .includes('Profile and preferences updated'));

      await page.fill('#currPassword', 'WrongPassword123!');
      await page.fill('#newPassword', 'ShouldNotApply123!');
      await page.click('#btn-update-password');
      await page.waitForFunction(() => {
        const alert = document.getElementById('password-alert');
        return alert && !alert.classList.contains('d-none');
      });
      assert.match(await readText(page, '#password-alert'), /Current password does not match/);
      assert.match(page.url(), /settings\.html/, 'wrong current password must not log the user out');

      const auth = await page.evaluate(() => ({
        token: localStorage.getItem('airguard_token'),
        user: JSON.parse(localStorage.getItem('airguard_user') || 'null')
      }));
      assert.ok(auth.token, 'JWT must survive a validation 401');
      assert.equal(auth.user.language, 'ta');
      await assertAppShell('settings');
      // The deliberate wrong-password check returns 401; Chrome logs that as a
      // resource error even though the UI handles it as a validation failure.
      assertNoBrowserErrors('settings', [/status of 401 \(Unauthorized\)/]);
    });

    await t.test('logout revokes the JWT, clears local state, and login uses the real API', async () => {
      const tokenBeforeLogout = await page.evaluate(() => localStorage.getItem('airguard_token'));
      await page.locator('[data-auth-logout]').first().click();
      await page.waitForURL(/\/login\.html$/, { timeout: 15000 });
      assert.equal(await page.evaluate(() => localStorage.getItem('airguard_token')), null);

      const revoked = await fetchJson('/api/auth/me', {
        headers: { Authorization: `Bearer ${tokenBeforeLogout}` }
      });
      assert.equal(revoked.res.status, 401, 'the JWT copied before logout must be rejected');

      await page.fill('#email', email);
      await page.fill('#password', password);
      await page.click('#submitBtn');
      await page.waitForURL(/\/dashboard\.html$/, { timeout: 20000 });
      assert.ok(await page.evaluate(() => localStorage.getItem('airguard_token')));
      assertNoBrowserErrors('logout/login');
    });

    await t.test('air-quality page shows real measurements or an explicit failure', async () => {
      await go('/air-quality.html');
      await waitForEither(page, () => {
        const loader = document.getElementById('aq-loader');
        return loader && loader.classList.contains('d-none');
      });
      const visible = await page.locator('#aq-content').evaluate((el) => !el.classList.contains('d-none'));
      if (visible) {
        assert.match(await readText(page, '#us-aqi-val'), /^(--|\d+)$/);
        assert.match(await readText(page, '#aq-timestamp'), /Measured:|unavailable/i);
      } else {
        assert.match(await readText(page, '#toast-container'), /unavailable|failed/i);
      }

      await page.fill('#location-input', 'Paris');
      await page.click('#btn-search-city');
      await waitForEither(page, () => (document.getElementById('search-results-list')?.textContent || '')
        .length > 'Searching locations...'.length);
      const results = await readText(page, '#search-results-list');
      assert.ok(/paris|no locations found|unavailable/i.test(results));
      await assertAppShell('air quality');
      assertNoBrowserErrors('air quality');
    });

    await t.test('pollution map presents real AQI or an explicit failure and safe AI context', async () => {
      await go('/map.html');
      await waitForEither(page, () => {
        const category = document.getElementById('selected-aqi-category')?.textContent || '';
        return !/^Loading/.test(category) || document.body.textContent.includes('Map unavailable');
      });
      const category = await readText(page, '#selected-aqi-category');
      assert.ok(category.length > 0);
      assert.match(await readText(page, '#selected-aqi-number'), /^(--|\d+)$/);
      const aiHref = await page.locator('#btn-consult-ai').getAttribute('href');
      assert.match(aiHref, /lat=-?\d+(\.\d+)?.*lon=-?\d+(\.\d+)?/);
      await assertAppShell('map');
      assertNoBrowserErrors('pollution map');
    });

    await t.test('AI assistant returns a real reply or an explicit missing-key state', async () => {
      await go('/ai-assistant.html');
      await page.waitForFunction(() => document.getElementById('ctx-aqi-badge')?.textContent !== 'AQI: --'
        || /unavailable|failed/i.test(document.getElementById('toast-container')?.textContent || ''), null, { timeout: 30000 });
      const before = await readText(page, '#chat-messages');
      const beforeModels = await page.locator('#chat-messages .message-model').count();
      await page.fill('#chat-input', 'Reply with the word OK.');
      await page.click('#btn-send');
      await page.waitForFunction((priorModels) => {
        const models = document.querySelectorAll('#chat-messages .message-model').length;
        const text = (document.getElementById('chat-messages')?.textContent || '')
          + (document.getElementById('toast-container')?.textContent || '');
        return models > priorModels || /api key|unavailable|timed out|failed/i.test(text);
      }, beforeModels, { timeout: 45000 });
      const after = await readText(page, '#chat-messages');
      const afterModels = await page.locator('#chat-messages .message-model').count();
      if (geminiConfigured) {
        assert.ok(afterModels > beforeModels, 'configured Gemini must append a model reply');
        const lastReply = await readText(page, '#chat-messages .message-model:last-child');
        assert.doesNotMatch(lastReply, /service is not available|Network error|Unable to answer/i,
          'the configured Gemini reply must not be a local failure placeholder');
      } else {
        assert.match(after + await readText(page, '#toast-container'), /api key|unavailable|not available/i);
      }
      await assertAppShell('AI assistant');
      assertNoBrowserErrors('AI assistant');
    });

    await t.test('daily planner returns generated items or an explicit failure', async () => {
      await go('/daily-planner.html');
      await page.click('#btn-generate-plan');
      await waitForEither(page, () => {
        const status = document.getElementById('plan-status-badge')?.textContent || '';
        return status.length > 0 && !/Requesting|Ready to generate/.test(status);
      }, 45000);
      const status = await readText(page, '#plan-status-badge');
      const results = await readText(page, '#plan-results-container');
      if (/AI-generated/.test(status)) {
        assert.ok(results.trim().length > 20, 'generated plan must contain visible items');
      } else {
        // A configured key can still fail (for example an invalid structured
        // model response). That must surface honestly, never as fake plan data.
        assert.match(status, /unavailable|key/i);
        assert.match(results, /Personalised plan unavailable|unavailable/i);
        assert.match(results, /No substitute measurements/i);
      }
      await assertAppShell('daily planner');
      // Gemini can legitimately return 502 when its structured output fails
      // validation; the UI must render that as an explicit unavailable state.
      assertNoBrowserErrors('daily planner', [/status of 502 \(Bad Gateway\)/]);
    });

    await t.test('indoor guide checklist updates its audit count', async () => {
      await go('/indoor-air.html');
      await page.locator('[data-audit-toggle]').first().check();
      assert.match(await readText(page, '#indoor-audit-badge'), /^1\/\d+ Audited$/);
      await assertAppShell('indoor guide');
      assertNoBrowserErrors('indoor guide');
    });

    await t.test('eco travel has no fabricated default trip and computes on submit', async () => {
      await go('/eco-travel.html');
      const initial = await readText(page, '#alternatives-list');
      assert.doesNotMatch(initial, /\d+(\.\d+)? kg/i, 'initial comparison must not use fabricated trip data');

      await page.fill('#startLocation', 'Home');
      await page.fill('#destination', 'Office');
      await page.fill('#distanceKm', '8');
      await page.click('#btn-calc-travel');
      await waitForEither(page, () => {
        const list = document.getElementById('alternatives-list')?.textContent || '';
        return /kg|unavailable/i.test(list);
      });
      assert.match(await readText(page, '#alternatives-list'), /kg|unavailable/i);
      await assertAppShell('eco travel');
      assertNoBrowserErrors('eco travel');
    });

    await t.test('impact tracker records a real eco activity and shows it in history', async () => {
      await go('/impact-tracker.html');
      await waitForEither(page, () => document.getElementById('activity-table-body')?.textContent?.trim().length > 0);
      await page.locator('[data-bs-target="#logActivityModal"]').first().click();
      await page.waitForSelector('#logActivityModal.show', { timeout: 10000 });
      await page.selectOption('#actType', 'cycle');
      await page.fill('#actDist', '5');
      await page.fill('#actNotes', `E2E bike trip ${stamp}`);
      await page.click('#btn-save-act');
      await page.waitForFunction((note) => (document.getElementById('activity-table-body')?.textContent || '')
        .includes(note), `E2E bike trip ${stamp}`, { timeout: 30000 });
      assert.match(await readText(page, '#toast-container'), /recorded|success/i);
      assertNoBrowserErrors('impact tracker');
    });

    await t.test('community publishes and toggles a moderated post', async () => {
      await go('/community.html');
      await page.waitForFunction(() => !/Loading/.test(document.getElementById('posts-count-label')?.textContent || ''));
      await page.locator('[data-bs-target="#newPostModal"]').first().click();
      await page.waitForSelector('#newPostModal.show', { timeout: 10000 });
      const title = `E2E clean air note ${stamp}`;
      await page.selectOption('#postCategory', 'Clean Air Tip');
      await page.fill('#postTitle', title);
      await page.fill('#postContent', 'Walked to work and recorded the commute in the impact tracker.');
      await page.click('#btn-submit-post');
      await page.waitForFunction((postTitle) => (document.getElementById('posts-container')?.textContent || '')
        .includes(postTitle), title, { timeout: 30000 });

      const likeButton = page.locator('[data-post-id]').first();
      const before = await likeButton.getAttribute('aria-pressed');
      await likeButton.click();
      await page.waitForFunction((prior) => {
        const button = document.querySelector('[data-post-id]');
        return button && button.getAttribute('aria-pressed') !== prior;
      }, before, { timeout: 15000 });
      const after = await page.locator('[data-post-id]').first().getAttribute('aria-pressed');
      assert.notEqual(after, before, 'like state must toggle');
      await assertAppShell('community');
      assertNoBrowserErrors('community');
    });

    await t.test('notifications save preferences, mark read and hide unsupported email', async () => {
      await go('/notifications.html');
      await waitForEither(page, () => document.querySelector('#notifications-feed [data-notification-id]')
        || document.querySelector('#notifications-feed [role="alert"]'));
      const emailToggle = page.locator('#prefEmail');
      assert.equal(await emailToggle.isDisabled(), true, 'unsupported email digest must be disabled');
      assert.equal(await emailToggle.isChecked(), false);
      await page.fill('#prefAqi', '120');
      await page.fill('#prefPm25', '45');
      await page.click('#btn-save-prefs');
      await page.waitForFunction(() => /saved|available/i.test(document.getElementById('toast-container')?.textContent || ''));
      const beforeIds = await page.locator('#notifications-feed [data-notification-id]')
        .evaluateAll((els) => els.map((el) => el.dataset.notificationId));
      await page.click('#btn-mark-all-read');
      // Refreshing the feed re-evaluates real measurements, so fresh threshold
      // alerts may legitimately appear. Verify the action through the API by
      // checking that every notification present before the click is now read.
      await page.waitForFunction(() => (document.getElementById('toast-container')?.textContent || '')
        .includes('All notifications marked as read'));
      const token = await page.evaluate(() => localStorage.getItem('airguard_token'));
      const after = await fetchJson('/api/notifications', { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(after.res.status, 200);
      const byId = new Map(after.body.notifications.map((n) => [String(n._id), n]));
      for (const id of beforeIds) {
        assert.equal(byId.get(String(id))?.read, true, `notification ${id} must be read after mark-all`);
      }
      assert.match(await readText(page, '#unread-count-text'), /^\d+ unread alerts?$/);
      await assertAppShell('notifications');
      assertNoBrowserErrors('notifications');
    });

    await t.test('static family safety page loads without feature errors', async () => {
      await go('/family-safety.html');
      await assertAppShell('family safety');
      assertNoBrowserErrors('family safety');
    });

    await t.test('CORS and production security headers reject unknown origins', async () => {
      const allowed = await fetchJson('/api/health', {
        headers: { Origin: 'https://airguard-ai-beta.vercel.app' }
      });
      assert.equal(
        allowed.res.headers.get('access-control-allow-origin'),
        'https://airguard-ai-beta.vercel.app'
      );
      const previewAllowed = await fetchJson('/api/health', {
        headers: {
          Origin: 'https://airguard-ai-beta-nine-black.vercel.app',
          'X-Forwarded-Host': 'airguard-ai-beta-nine-black.vercel.app'
        }
      });
      assert.equal(
        previewAllowed.res.headers.get('access-control-allow-origin'),
        'https://airguard-ai-beta-nine-black.vercel.app'
      );
      const denied = await fetchJson('/api/health', { headers: { Origin: 'https://evil.example' } });
      assert.equal(denied.res.headers.get('access-control-allow-origin'), null);
      assert.match(healthRes.headers.get('content-security-policy') || '', /script-src-attr 'none'/);
      assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    });
  } finally {
    await browser.close().catch(() => {});
    if (serverInstance) {
      await new Promise((resolve) => serverInstance.close(resolve));
    }
    await cleanupUser(testUserId, databaseSource);
  }
});

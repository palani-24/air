# Test Report

Date: 2026-11-28  
Environment: Windows, Node.js v22.21.0, local MongoDB `127.0.0.1:27017`, Open-Meteo APIs reachable, Gemini key configured locally.

## Summary

| Check | Command | Result |
| :--- | :--- | :--- |
| Syntax | `node --check` on all `server/`, `api/`, `test/`, `public/js/` files | All files passed |
| Dependencies | `npm audit --json` | 0 vulnerabilities (low/moderate/high/critical all 0) |
| Unit tests | `npm run test:unit` | **15 passed, 0 failed** |
| Integration/security tests | `npm test` against a freshly restarted server | **49 passed, 0 failed** |
| Combined suite | `npm run test:all` | **64 passed, 0 failed** |
| Production fail-fast | Production env without `JWT_SECRET`/`MONGODB_URI`, require `server/app.js` | Exited 1 with JWT secret error |
| Production smoke test | `NODE_ENV=production` on port 4000 with explicit env vars | `/api/health` 200 `online`; `/login.html` 200; CSP, `X-Frame-Options: DENY`, `X-Response-Time` present; 0 inline scripts; HTML `no-cache` and JS `max-age=0` |
| Browser verification | Chromium against `http://localhost:3000` | Registration/login, dashboard live AQI, city search, AI chat (English/Tamil), notifications, settings, eco travel, community, indoor checklist, planner, map context, and WFH distance flows produced no console or failed-network errors |
| Static references | All local HTML `<script src>` targets | All files exist |
| Inline code scan | All HTML pages | No inline `<script>` blocks or inline event handler attributes |

`test-results.log` contains the raw combined-suite output and is gitignored.

## Integration coverage

The current 49-test suite verifies:

- Real health status tied to MongoDB connection and real Gemini configuration state.
- Registration, duplicate rejection, password length, login, JWT protection, profile validation, and absence of password hashes.
- Real Open-Meteo current conditions and hourly forecast, with `null` accepted only as an explicit missing measurement; geocoding uses real results; unknown cities return 404 rather than a default.
- Coordinate bounds, cache-hit metadata, response-time metadata, and no upstream credential leakage.
- Travel comparisons with the exact 170 g CO2/km petrol baseline, validated distances, transparent activity breakdowns, aggregation-based eco totals, and no fabricated tree/WFH savings.
- Community moderation (including the previously fatal `BANNED_TERMS` bug and punctuated banned phrases), post listing, likes, challenge data, and short-content rejection.
- Notification thresholds, measured-reading evaluation, atomic single welcome alert, accurate unread counts, mark-read and read-all flows.
- AI validation, real-or-explicitly-unavailable responses, non-empty structured-output validation, model metadata, atomic chat history persistence, and history ownership.
- Canonical `/api/auth/me` user shape with `id`, production-safe CORS defaults, configurable proxy trust, full-precision AQI cache keys, and bounded outbound JSON reads.
- Helmet CSP without inline script attributes, CORS allow/reject and preflight behavior, rate-limit headers, body-size and malformed-JSON errors, NoSQL operator injection, JSON 404s, revalidating static cache headers, and SPA fallback.
- All HTML pages free of inline scripts/handlers.

AI tests accept a real Gemini response, `502 GEMINI_API_ERROR` for invalid provider output, or `503 MISSING_API_KEY`; they never substitute canned content. Forecast tests accept a real upstream `502 UPSTREAM_UNAVAILABLE` instead of fabricated hourly data.

## Browser verification details

Chromium checks were run with the in-app browser after the final restart, including a cache-bypass reload to confirm current controllers. Verified flows:

- New account registration redirected to a live dashboard showing real Open-Meteo values with a measurement timestamp.
- City search returned real geocoding results; selecting London loaded measured AQI and pollutants, and "Consult AI for This Area" carried `lat`, `lon`, and `city` into the assistant URL.
- Gemini chat answered in English and Tamil with no console errors.
- Settings refreshed `/me` into the canonical user shape (with `id`), and family-size limits matched the server.
- Telecommuting required an explicit avoided distance; a 15 km entry was recorded as 15 km with a 2.55 kg estimate, while an empty distance was rejected.
- Notifications showed the single welcome alert and a matching unread count; form bounds and AQI category wording matched the API.
- Eco travel, community, indoor checklist, daily planner (including Remote Worker), and all previously checked pages loaded without console or failed-network errors.

A stale static-cache issue was found during this pass: HTML and unhashed JS/CSS were previously served with `max-age=86400`, so a browser could keep old controllers after deployment. Both Express and Vercel now serve HTML as `no-cache` and other static files as `max-age=0, must-revalidate`; the cache-bypass verification above confirmed the corrected behavior.

## Prior invalid baseline

The earlier "36/36 passed" result was invalid because it ran against a stale server process started before the latest committed code. A valid pre-fix rerun produced **35 passed, 1 failed** (`ReferenceError: BANNED_TERMS is not defined`). After the fixes and a server restart, the suite passed fully as recorded above.

## Limitations

- No real Vercel deployment was executed; `vercel.json` was validated by parsing its JSON and asserting the API rewrite and static CSP. Production behavior was smoke-tested with a local Node process.
- Browser interaction checks were performed, but no automated E2E suite or formal WCAG conformance audit was run. Accessibility checks combined static review with browser snapshots (skip links, ARIA, labels, focus/reduced-motion CSS).
- The local `.env` Atlas URI rejected this machine's IP. Integration tests used the explicit development-only local MongoDB fallback; production still requires a reachable `MONGODB_URI` and never falls back.
- Live AI and Open-Meteo results depend on external availability. Tests assert honest failure states rather than assuming uptime.

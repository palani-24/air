# Test Report

Date: 2026-11-28  
Environment: Windows, Node.js v22.21.0, local MongoDB `127.0.0.1:27017` (explicit development-only fallback because Atlas rejects this machine's IP), Open-Meteo APIs reachable, Gemini key configured locally (`gemini-3.5-flash-lite`), Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe`.

Results below distinguish **automated runs** from **static inspection** and **stale deployment observations**. No result is reported unless the command was actually executed.

## Summary of automated runs

| Check | Command | Result |
| :--- | :--- | :--- |
| Syntax | `node --check` on all 44 non-`node_modules` JS files | All passed |
| Dependencies | `npm audit --json` | `total: 0` vulnerabilities |
| Unit tests | `npm run test:unit` | **19 passed, 0 failed, 0 skipped** |
| Integration/security tests | `npm run test:integration` against a freshly restarted server | **59 passed, 0 failed** |
| Browser E2E tests | `npm run test:e2e` (real Chrome, real backend, temporary account) | **17 passed, 0 failed, 0 skipped** |
| Combined suite | `npm run test:all` after a fresh server restart | **95 passed, 0 failed, 0 skipped** (19 + 59 + 17) |
| Production fail-fast | Production `NODE_ENV` with short/missing `JWT_SECRET` and missing `MONGODB_URI`, executed from a directory without `.env` | Exit 1 with explicit config errors in both cases |
| Production smoke | `NODE_ENV=production` on port 4000 with explicit env vars | **7 checks passed, 0 failed** |
| CORS preflight | `OPTIONS /api/air-quality/current` with beta `Origin` and `PATCH` | 204 with `GET,POST,PUT,PATCH,DELETE,OPTIONS`, required headers, no `Access-Control-Allow-Credentials` |
| Live beta deployment | `curl` against `https://airguard-ai-beta.vercel.app` | **STALE**: health 503, preflight 403 (corrected code not redeployed) |

`test-results.log` contains raw combined-suite output and is gitignored. `.github/workflows/ci.yml` runs syntax checks, unit, integration, and E2E suites against a MongoDB service on every push/PR.

## Production smoke details (port 4000, 7/7)

1. `/api/health` returned 200 `online` with `database.connected: true` and `source: primary`.
2. `/`, `/index.html`, `/dashboard.html`, `/login.html`, `/family-safety.html` had `main-content`, no inline scripts, no inline event handlers, no escaped attribute quotes, and `Cache-Control: no-cache`.
3. `/js/api.js` returned 200 with JavaScript content type and `max-age=0`.
4. Headers included `script-src-attr 'none'`, `default-src 'self'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, and no `X-Powered-By`.
5. Beta origin received `Access-Control-Allow-Origin: https://airguard-ai-beta.vercel.app`; `https://evil.example` received no CORS grant and a JSON error.
6. Preflight returned 204 with all methods, `Content-Type`/`Authorization`, and no credential header.
7. Unknown `/api/*` route returned a JSON 404, not the SPA.

Fail-fast was re-verified from a clean working directory (no `.env` to repopulate deleted variables): missing/short `JWT_SECRET` exited 1 with `JWT_SECRET must be set to at least 32 characters`, and missing `MONGODB_URI` exited 1 with `MONGODB_URI is required`. An earlier attempt that set `JWT_SECRET=''` in PowerShell was inconclusive because PowerShell removed the variable and `dotenv` reloaded it from `.env`; the clean-directory run supersedes it.

## Integration coverage (59 tests)

- Real health status tied to MongoDB connection and real Gemini configuration state.
- Registration, duplicate rejection, password length, login, JWT protection, profile validation, absence of password hashes, case-insensitive Bearer, `alg:none`/wrong-secret/expiry rejection.
- Server-side JWT revocation: `/api/auth/logout` increments `tokenVersion`, revoked tokens are rejected by `protect()`, password change also revokes, and `401` responses use explicit `UNAUTHORIZED`/`INVALID_CURRENT_PASSWORD` codes.
- Real Open-Meteo current conditions and hourly forecast, with `null` accepted only as an explicit missing measurement; geocoding uses real results; unknown cities return 404; AQI `>500` is reported as `Hazardous` with an explanatory note.
- Coordinate bounds and strict integer parsing (fractions rejected), full-precision cache keys, coalesced TTL loads, response-time metadata, no upstream credential leakage, bounded outbound JSON reads.
- Travel comparisons with the exact 170 g CO2/km petrol baseline, validated distances, transparent breakdowns, aggregation-based eco totals, and no fabricated tree/WFH savings.
- Community moderation (including the previously fatal `BANNED_TERMS` bug and punctuated banned phrases), post listing, likes, challenge data, and short-content rejection.
- Notification thresholds, measured-reading evaluation, atomic single welcome alert, accurate unread counts, context-aware dedupe/defaults, mark-read and read-all flows.
- AI validation, real-or-explicitly-unavailable responses, non-empty structured-output validation (bad model JSON is an error), model metadata, atomic chat history persistence, history ownership, and aligned timeouts.
- Strict preferences reject `emailAlerts: true` because delivery is unsupported; JSON 404s and `Retry-After` behavior are asserted.
- Helmet CSP without inline script attributes, CORS allow/reject and preflight behavior with no credentialed wildcards, body-size and malformed-JSON errors, NoSQL operator injection, deep sanitizer pruning, and SPA fallback.
- Static-page hygiene: real SHA-384 SRI hashes for pinned CDN assets, no literal escaped quotes, and repaired Tamil text on all HTML pages.

AI tests accept a real Gemini response, `502 GEMINI_API_ERROR` for invalid provider output, or `503 MISSING_API_KEY`; they never substitute canned content. Forecast tests accept a real upstream `502 UPSTREAM_UNAVAILABLE` instead of fabricated hourly data.

## Browser E2E details (17/17)

The automated suite (`test/e2e.test.js`, `node:test` + `playwright-core`) drives real Chrome against the real backend with one unique ephemeral account that is deleted in cleanup. It covers:

1. Unauthenticated routes redirect to login safely.
2. Registration creates a real account and lands on the dashboard.
3. Dashboard shows honest AQI states and city search.
4. Settings saves profile and keeps the session on a deliberate wrong-password validation.
5. Logout revokes the JWT server-side, clears local state, and login uses the real API.
6. Air-quality page shows real measurements or an explicit failure.
7. Pollution map presents real AQI or an explicit failure and safe AI context.
8. AI assistant returns a real reply or an explicit missing-key state.
9. Daily planner returns generated items or an explicit unavailable state.
10. Indoor guide checklist updates its audit count.
11. Eco travel has no fabricated default trip and computes on submit.
12. Impact tracker records a real eco activity and shows it in history.
13. Community publishes and toggles a moderated post.
14. Notifications save preferences, mark read (verified per-notification through the API), and hide the unsupported email toggle.
15. Static family safety page loads without feature errors.
16. CORS and production security headers reject unknown origins.

Two browser console errors are explicitly allowed because they are the expected result of deliberate negative tests: the settings suite's intentional `401` for a wrong current password, and the planner's `502` when Gemini returns invalid structured output. Both must still render explicit UI failure states; all other console/page errors fail the suite. No assertion was weakened to hide a defect: initial triage produced 11/17, and the five failures were fixed in application/test code or replaced with stronger honest assertions before the final clean 17/17 run.

## Prior invalid baselines and corrections

- The earlier "36/36 passed" integration result was invalid because it ran against a stale server process started before the latest code. A valid pre-fix rerun produced **35 passed, 1 failed** (`BANNED_TERMS is not defined`).
- An intermediate integration run gave **54 passed, 5 failed** because of warm caches and an exhausted auth rate limiter; restarting the server produced **59/59**.
- An intermediate E2E run gave **11 passed, 6 failed**; the failures were expected-401 console noise, a non-unique logout selector, invalid structured Gemini JSON, an async like-toggle wait, and a notification save/mark-read wait. All were addressed without faking data.

## Limitations

- **Stale live deployment** (observed, not a local failure): `https://airguard-ai-beta.vercel.app/api/health` returned HTTP 503 with `database.connected: false`, and the beta preflight returned HTTP 403 `Origin not allowed by CORS policy.` The corrected code has not been redeployed. `npx vercel@latest whoami` reported logged out, so environment variables and deployment could not be changed remotely. Do not treat the live site as verification of current code.
- No formal WCAG conformance or screen-reader audit was performed; accessibility checks were static review plus automated browser snapshots. Conformance is not claimed.
- The local `.env` Atlas URI rejects this machine's IP; integration/E2E used the explicit development-only local MongoDB fallback. Production never falls back and requires a reachable `MONGODB_URI`.
- Live AI and Open-Meteo results depend on external availability. Tests assert honest failure states rather than assuming uptime.
- No commit, push, review, merge, or deployment was performed.

# Modified files

All changes are in the working tree: **51 tracked files modified** and **7 new untracked files**. Nothing has been committed, pushed, reviewed, merged, or deployed. Local `.env` is gitignored and was only used to supply an explicit development fallback URI for offline tests; rotate its credentials if they were ever shared.

## Backend (tracked modifications)

- `server/app.js` — explicit CORS allowlist with complete preflight methods/headers and no credentialed wildcard, Helmet CSP without inline script attributes, request-time header via `writeHead`, body limits, configurable proxy trust, rate-limit metadata with `Retry-After`, honest health status, revalidating static handling, JSON 404s, SPA fallback that excludes paths with extensions, production config assertion.
- `server/index.js` — startup error handling, production-safe unhandled-rejection policy, graceful shutdown.
- `server/config/db.js` — production `MONGODB_URI` requirement, explicit dev-only fallback, honest connection state, serverless-safe reconnect.
- `server/config/security.js` — **new in this work**; JWT policy (`^\d+[smhd]$`), explicit CORS origin normalization/allowlist (beta Vercel origin, localhost 3000/5173, configured origins, `VERCEL_URL`) that rejects wildcards, Gemini placeholder detection and normalized key access, production fail-fast assertion.
- `server/middleware/auth.js` — case-insensitive Bearer parsing, `tokenVersion` revocation checks, explicit `UNAUTHORIZED` codes, safe user projection.
- `server/middleware/sanitize.js` — recursive operator/prototype-pollution sanitization and subtree pruning beyond `MAX_DEPTH`.
- `server/models/User.js` — latitude/longitude range validation, `tokenVersion` revocation field, strict alert preferences that reject unsupported email delivery.
- `server/models/Notification.js` — partial unique index preventing duplicate welcome/system alerts per user.
- `server/routes/authRoutes.js` — validation, password bounds, duplicate handling, canonical public user from login/register/profile/`/me`, `POST /logout` revocation, password-change revocation, `INVALID_CURRENT_PASSWORD` code.
- `server/routes/aiRoutes.js` — prompt bounds, model fallback, consistent missing-key handling, non-empty structured-output validation, real-or-explicit failure states, aligned timeout, atomic bounded chat persistence.
- `server/routes/notificationRoutes.js` — threshold defaults, real alert evaluation on request, measurement timestamps, context-aware dedupe/defaults, atomic welcome upsert before unread counting.
- `server/utils/validation.js` — **new in this work**; shared input validators including strict `integer()` that rejects fractions.
- `server/utils/ttlCache.js` — **new in this work**; bounded LRU TTL cache with explicit in-flight coalescing metadata.
- `server/utils/aqi.js` — **new in this work**; EPA category mapping including `>500` → `Hazardous`, and null-preserving pollutant builder.
- `api/index.js` — serverless entry initializes MongoDB with retryable failed connections instead of poisoning warm instances; guarded `dotenv` use.

## Frontend (tracked modifications)

- `public/css/style.css` — focus-visible styling, reduced-motion rules, small-screen adjustments.
- `public/js/api.js` — configurable API base, no-cookie Bearer requests, revocation-aware logout with recursion guard, wrong-password 401 handling without global logout, clearer CORS/network errors.
- `public/js/ai-assistant.js`, `public/js/dashboard.js`, `public/js/map.js`, `public/js/eco-travel.js`, `public/js/impact-tracker.js`, `public/js/community.js`, `public/js/daily-planner.js`, `public/js/settings.js`, `public/js/indoor-air.js` — guarded chart/map/Bootstrap controllers, explicit unavailable states, honest planner labelling, AI query validation, scope fixes, canonical user identity, validated distances, and badge/like/theme/logout fixes.
- `public/js/notifications.js` — preferences bound before the initial network wait, accurate unread text, disabled email digest, explicit load/mark-read failure states.
- `public/ai-assistant.html`, `public/air-quality.html`, `public/community.html`, `public/daily-planner.html`, `public/dashboard.html`, `public/eco-travel.html`, `public/family-safety.html`, `public/impact-tracker.html`, `public/index.html`, `public/indoor-air.html`, `public/login.html`, `public/map.html`, `public/notifications.html`, `public/register.html`, `public/settings.html` — removed all inline scripts/handlers, added real SHA-384 SRI to pinned CDN assets, repaired escaped quotes and mojibake, skip links/labels/ARIA, chart fallbacks, corrected WHO/form bounds, and honest marketing/health copy.

## New untracked files

- `test/e2e.test.js` — real-Chrome `node:test` + `playwright-core` suite: 16 subtests, ephemeral account with cleanup, explicit unavailable-state assertions, and narrowly scoped console-error allowances for deliberate negative tests.
- `public/js/family-safety.js`, `public/js/indoor-air-ai.js` — external controllers for the optional backend-only AI guidance sections.
- `public/js/theme-init.js` — external theme bootstrap replacing inline script.
- `.editorconfig` — consistent whitespace, charset, and indentation configuration.
- `.eslintrc.json` — ECMAScript 2022 linting rules and code style standard.
- `jsconfig.json` — JavaScript project and IDE type-checking configuration.
- `public/favicon.svg` — local favicon.
- `.github/workflows/ci.yml` — MongoDB service and full syntax/unit/integration/E2E sequence on push/PR.
- `.vercelignore` — excludes local artifacts/secrets from deployment uploads.

## Tests, config, and documentation (tracked modifications)

- `test/api-test.js` — 59 real integration/security assertions, including revocation, strict validators, SRI/mojibake/escaped-quote checks, JSON 404s, CORS/preflight, and static hygiene.
- `test/unit.test.js` — 19 offline utility/security/validator tests, including deep sanitizer pruning, AI structured-output validation, CI hygiene, and production config fail-fast.
- `package.json` — `private: true`, Node >=20 engine, `playwright-core` dev dependency, and `test:unit`/`test:integration`/`test:e2e`/`test:all`/`ci` scripts.
- `package-lock.json` — updated for the new dev dependency.
- `vercel.json` — static output with API rewrite, strict static CSP, `maxDuration`, revalidating HTML/CSS/JS cache headers, and extension-aware SPA fallback.
- `.env.example` — documented production requirements, optional dev fallback, and explicit proxy-trust policy.
- `README.md` — corrected setup, testing, API, deployment, honesty, and security documentation.
- `TEST_REPORT.md`, `AUDIT_REPORT.md`, `FINAL_EVALUATION_REPORT.md`, `MODIFIED_FILES.md` — final evidence reconciled with the actual 19/59/17 automated runs, 7/7 production smoke, and stale-deployment caveat.

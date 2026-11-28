# Modified files

All changes are in the working tree; nothing has been committed, pushed, reviewed, or merged. Local `.env` is gitignored and was updated only to add a development fallback URI.

## Backend

- `server/app.js` — strict CORS allowlist, Helmet CSP without inline script attributes, request-time header via `writeHead`, body limits, configurable proxy trust, rate-limit metadata, honest health status, revalidating static handling, production config assertion.
- `server/index.js` — startup error handling, production-safe unhandled-rejection policy, graceful shutdown.
- `server/config/db.js` — production `MONGODB_URI` requirement, explicit dev-only fallback, honest connection state.
- `server/config/security.js` — **new**; JWT policy (`^\\d+[smhd]$`), production CORS defaults without localhost, Gemini placeholder detection and normalized key access, production fail-fast assertion.
- `server/middleware/sanitize.js` — recursive operator/prototype-pollution sanitization.
- `server/middleware/auth.js` — consistent JWT errors and safe user projection.
- `server/middleware/errorHandler.js` — no stack/upstream leakage; safe CORS/body/JSON errors; delegates after headers are sent.
- `server/models/User.js` — latitude/longitude range validation.
- `server/models/Notification.js` — partial unique index preventing duplicate welcome/system alerts per user.
- `server/routes/authRoutes.js` — validation, password bounds, duplicate handling, canonical public user from login/register/profile/`/me`.
- `server/routes/airQualityRoutes.js` — real Open-Meteo fetches with bounded JSON reads, full-precision cache keys, coordinate validation, null-preserving pollutants, request-specific city labels, no default city, honest forecast failures, cache metadata.
- `server/routes/aiRoutes.js` — prompt bounds, model fallback, consistent missing-key handling, non-empty structured-output validation, atomic bounded chat persistence.
- `server/routes/communityRoutes.js` — fixed `BANNED_TERMS`, punctuation-resistant working moderation, like normalization, challenge data without invented counts.
- `server/routes/ecoRoutes.js` — validated distances, transparent emission factors and breakdowns, aggregation-based totals without truncation.
- `server/routes/notificationRoutes.js` — threshold defaults, real alert evaluation on request, atomic welcome upsert before unread counting.
- `server/utils/validation.js` — **new**; shared input validators.
- `server/utils/ttlCache.js` — **new**; bounded LRU TTL cache with coalesced loads.
- `server/utils/aqi.js` — **new**; EPA category mapping and null-preserving pollutant builder.
- `server/utils/eco.js` — **new**; centralized emission factors and calculations.
- `server/utils/http.js` — **new**; bounded outbound request/JSON helpers and response metadata.

## Frontend

- `public/css/style.css` — focus-visible styling, reduced-motion rules, small-screen adjustments.
- `public/js/api.js`, `air-quality.js`, `ai-assistant.js`, `daily-planner.js`, `dashboard.js`, `community.js`, `notifications.js`, `eco-travel.js`, `settings.js`, `impact-tracker.js`, `map.js` — hardened request handling, safe DOM updates, canonical user identity, explicit unavailable states, map-to-AI context, validated telecommuting distance, and fixes to badges/charts/likes/theme/logout/empty states.
- `public/js/login.js`, `public/js/register.js`, `public/js/indoor-air.js` — **new**; external controllers replacing inline scripts.
- `public/login.html`, `public/register.html` — external scripts, skip links, accessible password toggle, repaired Tamil label and 8-character password hint.
- `public/indoor-air.html` — external audit controller, honest guidance wording.
- `public/ai-assistant.html` — accessible preset buttons, chat log ARIA, repaired Tamil text, honest assistant status.
- `public/index.html` — removed fabricated hero AQI/stats/claims, honest feature copy, main landmark and nav ARIA, corrected forecast horizon.
- `public/dashboard.html`, `public/air-quality.html`, `public/map.html`, `public/eco-travel.html`, `public/impact-tracker.html`, `public/notifications.html`, `public/family-safety.html`, `public/community.html`, `public/daily-planner.html`, `public/settings.html` — skip links, labels/ARIA, chart fallbacks, corrected WHO/form bounds and unavailable/misleading content.

## Tests, config, and documentation

- `test/api-test.js` — 49 real integration/security assertions replacing weak/no-op checks.
- `test/unit.test.js` — **new**; 15 offline utility/security/validator tests.
- `package.json` — Node >=20 engine and unit/all test scripts.
- `vercel.json` — static output with API rewrite, strict static CSP, and revalidating HTML/CSS/JS cache headers.
- `api/index.js` — serverless entry initializes MongoDB with retryable failed connections instead of poisoning warm instances.
- `.env.example` — documented production requirements, optional dev fallback, and explicit proxy-trust policy.
- `.gitignore` — secrets, environment files, logs, and test artifacts excluded.
- `README.md` — corrected setup, testing, API, deployment, honesty, and security documentation.
- `AUDIT_REPORT.md`, `TEST_REPORT.md`, `FINAL_EVALUATION_REPORT.md` — final audit artifacts.
- `.env` — **local only, gitignored**; added `DEV_DB_FALLBACK_URI` for offline integration testing. Rotate its credentials if it has ever been shared.

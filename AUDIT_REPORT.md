# Audit Report

Date: 2026-11-28  
Scope: backend routes/middleware/config, frontend HTML/JS/CSS, tests, deployment configuration, browser behavior, and documentation. Two deeper read-only audits and a final E2E triage pass were performed after the first hardening pass; every concrete finding below was fixed and re-verified. Claims are separated into automated runs, static inspection, manual/smoke observation, and stale deployment observation.

## Correctness and data honesty

- Removed the fabricated hero AQI (`168`), fake marketing stats, guaranteed indoor PM2.5 claims, hardcoded baseline CO2 display, and `0`/`0.00` impact placeholders. These now show `--` until data is loaded.
- AQI/pollutant values originate from Open-Meteo responses. Missing values remain `null` and render as unavailable; unknown city lookups return 404; upstream failures return explicit errors. AQI above the EPA scale (`>500`) is reported as `Hazardous` with an explanatory note, never as `Data Unavailable`.
- AQI cache keys use full validated coordinates. Nearby locations can no longer share another caller's measurements or city label; inbound loads are coalesced.
- Eco calculations are separate operational estimates with a published 170 g CO2/km petrol-car baseline. Tree planting and WFH without a commute distance no longer claim avoided CO2; an explicit 15 km WFH entry is recorded as 15 km with a 2.55 kg estimate. No fabricated default trip is rendered.
- Eco summaries use MongoDB aggregation, so totals are never silently truncated at 5,000 activities.
- AI endpoints return `MISSING_API_KEY`, `GEMINI_API_ERROR`, or provider failure rather than generated placeholder answers. Empty/misshaped JSON from Gemini is rejected instead of being reported as a successful empty result; browser and server timeouts are aligned with Vercel `maxDuration`.
- Notification alerts are evaluated from the latest real readings on request, with measurement timestamps and context-aware deduplication/defaults. The welcome alert is created with an atomic upsert before counting, so unread counts are accurate and duplicates are prevented by a partial unique index. Preferences are bound before the initial network wait so early clicks are never dropped; mark-all is verified per-notification through the API because re-evaluation can legitimately create fresh alerts.
- Chat history uses an atomic bounded upsert, preventing concurrent chats from racing to create a session or overwrite messages.
- Email digest delivery is unsupported: the backend rejects `emailAlerts: true` and the UI disables the toggle with an explicit notice.

## Security

- Fixed `BANNED_TERMS` undefined error and made community moderation functional, including punctuated banned phrases such as `Spam.`.
- Removed hardcoded JWT fallback secret. Production fails at module load without `JWT_SECRET` >= 32 chars and `MONGODB_URI` (verified by actual exit-1 runs from a clean directory with no `.env`).
- Removed silent production-capable local MongoDB fallback; local fallback is now explicit, development-only, and configurable.
- Strict explicit CORS allowlist covering `https://airguard-ai-beta.vercel.app`, localhost 3000/5173, configured custom origins, and `VERCEL_URL` previews. Wildcard origins are rejected, cookie credentials are disabled because auth uses Bearer tokens, and `OPTIONS` preflight returns the full method/header set (including PATCH) with no credential header. `express-rate-limit`, configurable proxy trust, bounded JSON bodies, safe error responses, and no upstream detail leakage remain in place.
- Helmet CSP disallows inline script blocks and attributes; all page JavaScript is external. Vercel static headers enforce the same CSP for platform-served files. Real SHA-384 SRI hashes are applied to pinned Bootstrap, Font Awesome, Chart.js, and Leaflet assets (Google Fonts CSS is intentionally excluded because it is dynamic). Literal escaped quotes in SRI attributes were repaired across all pages.
- Gemini placeholder detection is centralized; lowercase placeholder keys no longer produce a different health status and provider error than uppercase placeholders. The key remains backend-only via environment variable.
- Recursive sanitizer neutralizes NoSQL operators, dotted keys, and prototype pollution, and prunes subtrees beyond `MAX_DEPTH`; integer validators reject fractions instead of truncating them.
- Server-side JWT revocation: logout increments `tokenVersion` and password change also revokes; `401` responses use explicit `UNAUTHORIZED`/`INVALID_CURRENT_PASSWORD` codes, and a wrong-current-password error no longer logs the user out globally.
- Global error handler delegates to Express after headers are sent, so the connection is closed correctly; unknown API paths return JSON 404s and rate-limit responses include `Retry-After`.
- Outbound JSON reads stay under one AbortController timeout through body consumption; a provider that sends headers and stalls cannot hang the request. Serverless `dotenv` usage is guarded and failed DB connections are reset so a transient Atlas error cannot poison a warm instance.
- No secrets were found in tracked files. `.env` is gitignored; its credentials should be rotated if they were ever shared.

## Performance and deployment reliability

- Bounded LRU TTL cache with explicit in-flight coalescing (`{ cached: false, coalesced: true }`) replaces the previous unbounded cache pattern.
- Compressed responses, `.lean()` reads, and compound indexes on activity/post/notification/chat collections remain in place.
- `X-Response-Time` now works with compression/Express; the previous implementation was dead code.
- Static HTML and unhashed JS/CSS are served with `no-cache`/`max-age=0, must-revalidate` on both Express and Vercel. This fixes a browser-discovered stale-controller issue after deployment while retaining ETag/304 revalidation. Vercel SPA fallback excludes paths with extensions so static assets are not rewritten to `/index.html`.
- A real SPA fallback, favicon, and theme-init script replace inline bootstrapping; `.github/workflows/ci.yml` provisions MongoDB and runs every suite on push/PR.

## Accessibility and UX

- Skip links and main landmarks exist across the HTML pages; icon-only controls have labels; charts have ARIA roles and fallback text.
- Global focus-visible styles, reduced-motion support, and small-screen layout rules were added.
- Corrected mojibake Tamil strings, stale password/model/lifestyle claims, WHO guideline references for ozone and SO2, AQI category wording, form bounds, and misleading "Live"/"Verified" labels.
- Map "Consult AI for This Area" now carries the selected coordinates and city; settings no longer overwrites the canonical user `id`; telecommuting requires an explicit avoided distance; logout is no longer double-bound. Bootstrap/Chart/Leaflet controllers are guarded so a blocked CDN cannot break unrelated features.
- Optional AI guidance sections on family-safety and indoor-air pages use the same backend-only Gemini route with explicit unavailable states.
- The final automated browser suite (16 subtests, real Chrome) covered registration, dashboard, city search, settings, logout/login, air quality, map, AI assistant, planner, indoor guide, eco travel, impact tracker, community, notifications, static pages, and CORS/CSP. Only two expected negative-test console errors are allowed (settings 401, planner 502); every other console/page error fails the suite. No formal WCAG audit was performed; conformance is not claimed.

## Verification (actual runs)

- `node --check` passed on all **44** non-`node_modules` JavaScript files.
- `npm audit --json` reported `total: 0`.
- `npm run test:all` after a fresh server restart: **19 unit + 59 integration/security + 17 browser E2E = 95 passed, 0 failed, 0 skipped**.
- Production-mode smoke on port 4000: **7/7 checks passed** — health `200/online` with primary DB, static pages `200` with no inline scripts/handlers and `no-cache`, JS `max-age=0`, strict CSP/security headers, beta origin allowed while unknown origins are rejected, full preflight with PATCH, and JSON 404 for unknown API routes.
- Production fail-fast: exit 1 for short/missing `JWT_SECRET` and missing `MONGODB_URI`, verified from a clean directory without `.env`.
- Live beta `curl` observation (stale): health HTTP 503 with `database.connected: false`; preflight HTTP 403 `Origin not allowed by CORS policy.`

## Residual risks

- Real Vercel deployment was not executed; the live beta site still serves the previous code/environment. The Vercel CLI was not authenticated in this session.
- Screen-reader testing and a formal WCAG conformance audit were not performed.
- Atlas connectivity from this machine requires an IP allowlist update; production must use a reachable database URI.
- Per-instance rate limits in serverless cold starts, public leaderboard privacy, JWTs in `localStorage`, and CDN allowlist breadth remain accepted design tradeoffs, not hidden defects.
- Geolocation and AI quality depend on browser permissions and external providers.

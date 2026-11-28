# Audit Report

Date: 2026-11-28  
Scope: backend routes/middleware/config, frontend HTML/JS/CSS, tests, deployment configuration, browser behavior, and documentation. Two deeper read-only audits were performed after the first hardening pass; every concrete finding below was fixed and re-verified.

## Correctness and data honesty

- Removed the fabricated hero AQI (`168`), fake marketing stats, guaranteed indoor PM2.5 claims, hardcoded baseline CO2 display, and `0`/`0.00` impact placeholders. These now show `--` until data is loaded.
- AQI/pollutant values originate from Open-Meteo responses. Missing values remain `null` and render as unavailable; unknown city lookups return 404; upstream failures return explicit errors.
- AQI cache keys now use full validated coordinates. Nearby locations can no longer share another caller's measurements or city label.
- Eco calculations are separate operational estimates with a published 170 g CO2/km petrol-car baseline. Tree planting and WFH without a commute distance no longer claim avoided CO2; an explicit 15 km WFH entry is recorded as 15 km with a 2.55 kg estimate.
- Eco summaries use MongoDB aggregation, so totals are never silently truncated at 5,000 activities.
- AI endpoints return `MISSING_API_KEY`, `GEMINI_API_ERROR`, or provider failure rather than generated placeholder answers. Empty/misshaped JSON from Gemini is rejected instead of being reported as a successful empty result.
- Notification alerts are evaluated from the latest real readings on request. The welcome alert is created with an atomic upsert before counting, so unread counts are accurate and duplicates are prevented by a partial unique index.
- Chat history uses an atomic bounded upsert, preventing concurrent chats from racing to create a session or overwrite messages.

## Security

- Fixed `BANNED_TERMS` undefined error and made community moderation functional, including punctuated banned phrases such as `Spam.`.
- Removed hardcoded JWT fallback secret. Production fails at module load without `JWT_SECRET` >= 32 chars and `MONGODB_URI`.
- Removed silent production-capable local MongoDB fallback; local fallback is now explicit, development-only, and configurable.
- Strict CORS allowlist with no automatic localhost origins in production, `express-rate-limit`, configurable proxy trust, bounded JSON bodies, safe error responses, and no upstream detail leakage.
- Helmet CSP disallows inline script blocks and attributes; all page JavaScript is external. Vercel static headers enforce the same CSP for platform-served files.
- Gemini placeholder detection is centralized; lowercase placeholder keys no longer produce a different health status and provider error than uppercase placeholders.
- Recursive sanitizer neutralizes NoSQL operators, dotted keys, and prototype pollution; coordinate and numeric validation is centralized.
- Global error handler delegates to Express after headers are sent, so the connection is closed correctly.
- Outbound JSON reads stay under one AbortController timeout through body consumption; a provider that sends headers and stalls cannot hang the request.
- No secrets were found in tracked files. `.env` is gitignored; its credentials should be rotated if they were ever shared.

## Performance and deployment reliability

- Bounded LRU TTL cache with request coalescing replaces the previous unbounded cache pattern.
- Compressed responses, `.lean()` reads, and compound indexes on activity/post/notification/chat collections remain in place.
- `X-Response-Time` now works with compression/Express; the previous implementation was dead code.
- Serverless database connection promises are reset after failures, so a transient Atlas error cannot poison a warm Vercel instance. Health still reports real database state instead of bypassing Express.
- Static HTML and unhashed JS/CSS are served with `no-cache`/`max-age=0, must-revalidate` on both Express and Vercel. This fixes a browser-discovered stale-controller issue after deployment while retaining ETag/304 revalidation.

## Accessibility and UX

- Skip links and main landmarks exist on 15 HTML pages; icon-only controls have labels; charts have ARIA roles and fallback text.
- Global focus-visible styles, reduced-motion support, and small-screen layout rules were added.
- Corrected mojibake Tamil strings, stale password/model/lifestyle claims, WHO guideline references for ozone and SO2, AQI category wording, form bounds, and misleading "Live"/"Verified" labels.
- Map "Consult AI for This Area" now carries the selected coordinates and city; settings no longer overwrites the canonical user `id`; telecommuting requires an explicit avoided distance; logout is no longer double-bound.
- Browser interaction checks covered registration, live dashboard, city search, AI chat (English/Tamil), notifications, settings, eco travel, community, indoor checklist, planner, map context, and telecommuting. No console or failed-network errors remained. No formal WCAG audit was performed; conformance is not claimed.

## Verification

Final verification after all fixes: `node --check` passed on 40 JavaScript files, `npm audit --json` reported 0 vulnerabilities, and `npm run test:all` passed **64/64** tests (15 unit + 49 integration/security) against a freshly restarted server. Production-mode smoke on port 4000 returned health `200/online`, static pages `200`, strict CSP and security headers, zero inline scripts, and revalidating cache headers. `vercel.json` was parsed and asserted to include the API rewrite, static CSP, and revalidating JS cache policy.

## Residual risks

- Real Vercel deployment was not executed in this environment.
- Screen-reader testing and a formal WCAG conformance audit were not performed.
- Atlas connectivity from this machine requires an IP allowlist update; production must use a reachable database URI.
- Geolocation and AI quality depend on browser permissions and external providers.

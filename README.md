# AirGuard AI — Air Quality & Smog Resilience Platform

AirGuard AI is a Node.js/Express web application that retrieves **reported Open-Meteo air-quality measurements**, presents them with honest unavailable states, and provides optional Gemini-assisted guidance. It includes a dashboard, map, air-quality browser, AI assistant, planner, eco-travel comparison, impact tracker, community feed, notifications, and account/settings pages.

The application does **not** generate or substitute AQI/pollutant values. Missing measurements stay `null` and are displayed as unavailable. CO2 figures are explicitly labelled operational estimates using published average transport factors, not verified offsets.

---

## Features

- **On-demand air quality**: current US AQI, six criteria pollutants (`PM2.5`, `PM10`, `CO`, `NO2`, `SO2`, `O3`), hourly forecast, and city search through Open-Meteo APIs.
- **Interactive map**: Leaflet/CartoDB map with user-triggered queries; no invented map markers.
- **Gemini assistant (optional)**: backend-only API key, model preference list, bounded prompts, persisted chat history, and explicit `MISSING_API_KEY` state when AI is not configured.
- **Daily planner and family guidance**: contextual, non-diagnostic advice that does not claim guaranteed indoor pollutant levels.
- **Eco tools**: transparent petrol-car baseline (170 g CO2/km), travel-mode comparison, activity logging, and separate tree-sequestration estimates.
- **Community and alerts**: authenticated posts with moderation, likes, challenges, threshold preferences, and threshold-based alerts evaluated from the latest readings on notification requests.
- **Accessibility work**: skip links, labelled icon-only controls, focus-visible outlines, reduced-motion CSS, ARIA roles for chats/charts, and small-screen layout adjustments. No formal WCAG conformance audit was performed.

---

## Technology stack

- Frontend: HTML5, CSS3, vanilla JavaScript, Bootstrap 5, Font Awesome 6, Chart.js, Leaflet.
- Backend: Node.js >= 20, Express 4, MongoDB/Mongoose, JWT, bcryptjs.
- Security/performance: Helmet, strict CSP, allowlisted CORS, `express-rate-limit`, request sanitization, bounded JSON bodies, compression, LRU TTL caches, request coalescing, `.lean()` reads, compound indexes.
- External services: Open-Meteo Air Quality and Geocoding APIs; Google Gemini via `@google/genai` (server-side only).

---

## Installation

```bash
npm install
cp .env.example .env   # Windows: copy .env.example .env
```

Configure `.env`:

```env
PORT=3000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/airguard
JWT_SECRET=<at-least-32-random-characters>
JWT_EXPIRES_IN=7d
ALLOWED_ORIGINS=https://airguard-ai-beta.vercel.app,http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173
TRUST_PROXY=
GEMINI_API_KEY=
GEMINI_MODELS=gemini-3.5-flash-lite,gemini-3.8-flash,gemini-3.1-flash-lite
```

Generate a JWT secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Notes:

- In production, startup fails immediately if `JWT_SECRET` is missing/shorter than 32 characters or `MONGODB_URI` is missing.
- Development uses an ephemeral JWT secret if none is configured; tokens do not survive restarts.
- `DEV_DB_FALLBACK_URI` is ignored in production and exists only for local/offline development where the configured cluster is unreachable.
- Gemini config is optional. Without a key, AI endpoints return `503` and `MISSING_API_KEY`; no canned answers are generated.
- MongoDB collections and indexes are created on first use. No fake accounts are seeded.
- CORS uses an explicit origin allowlist. Wildcard origins are rejected, cookie credentials are disabled, and authentication uses a `Bearer` token sent in the `Authorization` header. Preflight `OPTIONS` requests accept `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, and `OPTIONS` with `Content-Type` and `Authorization`.
- Logout and password changes advance the user's `tokenVersion`, so previously issued JWTs are rejected before their expiry. Add `POST /api/auth/logout` to clients that need explicit session revocation.
- Email digest delivery is **not implemented**. The in-app notification toggle is disabled with an explicit notice; only real Open-Meteo readings create in-app threshold alerts.
- The browser calls `/api` by default. On Vercel this is a same-origin rewrite to the serverless function; locally Express serves both the UI and API on port 3000. For a separate backend or a Vite dev server on port 5173, set `window.AIRGUARD_API_BASE` or a `<meta name="airguard-api-base" content="https://your-backend.example/api">` before `js/api.js` loads, include that browser origin in `ALLOWED_ORIGINS`, and update `connect-src` in both CSP configurations to permit the backend host. The shipped CSP intentionally allows only same-origin API calls.

Start locally:

```bash
npm start
```

Open `http://localhost:3000`.

---

## Tests

Unit tests are offline. Integration and E2E tests require the server to be running and use the configured MongoDB, network services, and an installed Chrome/Chromium binary.

```bash
npm run test:unit       # offline utility tests
npm start               # in another terminal
npm run test:integration # integration/security/API suite
npm run test:e2e         # automated Chrome browser suite
npm run test:all         # all three suites (server and Chrome must be available)
npm run ci               # same as test:all, used by .github/workflows/ci.yml
```

Last verified locally (2026-11-28, fresh server restart): **19 unit + 59 integration/security + 17 browser E2E = 95 passed, 0 failed, 0 skipped**. Production-mode smoke passed 7/7 checks. See `TEST_REPORT.md` for raw-run evidence and the stale-beta caveat.

`TEST_BASE_URL` retargets the integration and E2E suites. `TEST_DB_URI` selects the exact database used for test cleanup, and `CHROME_PATH` selects the Chrome/Chromium binary for E2E tests. The E2E suite creates one temporary account and deletes it in its cleanup phase.

The integration suite verifies registration/login/JWT revocation, real Open-Meteo responses and honest nulls, geocoding and coordinate validation, cache metadata, eco calculations and activity logging, community moderation and likes, notification preferences, AI validation/unavailable states, Helmet/CSP headers, CORS allowlisting, body-size and JSON error handling, NoSQL operator injection, and static-file behavior. The browser suite drives registration, dashboard/AQI, city search, settings, logout/login, air quality, map, AI assistant, planner, indoor guide, eco travel, impact tracker, community, notifications, static pages, CORS, and CSP basics. AI tests accept either a real response or an explicit missing-key error; AQI tests never accept fabricated values. Only two expected negative-test console errors are scoped (settings 401, planner 502); all other browser errors fail the suite.

`npm audit --json` reported `total: 0` vulnerabilities at the time of the audit. CI provisions a local MongoDB service, uses a test-only JWT secret, and never requires a committed Gemini key.

---

## REST API

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Real DB/AI configuration status (503 if DB is down) |
| `POST` | `/api/auth/register` | Public | Register account and return JWT |
| `POST` | `/api/auth/login` | Public | Authenticate and return JWT |
| `POST` | `/api/auth/logout` | Private | Revoke the current JWT |
| `GET` | `/api/auth/me` | Private | Current user profile |
| `PUT` | `/api/auth/profile`, `/api/auth/password` | Private | Update profile/password; password change revokes old JWTs |
| `GET` | `/api/air-quality/current` | Public | Current measured AQI/pollutants by coordinates or city |
| `GET` | `/api/air-quality/forecast` | Public | Hourly forecast from Open-Meteo |
| `GET` | `/api/air-quality/search` | Public | City geocoding via Open-Meteo |
| `POST` | `/api/ai/chat` | Optional | Gemini chat with bounded context |
| `GET`/`DELETE` | `/api/ai/history` | Private | Read/clear persisted chat history |
| `POST` | `/api/ai/recommendations`, `/api/ai/daily-plan`, `/api/ai/guidance` | Public | Structured AI guidance (or explicit missing-key error) |
| `POST` | `/api/eco/activity` | Private | Log an activity with transparent emission estimate |
| `GET` | `/api/eco/history`, `/api/eco/summary` | Private | Activity log and aggregates |
| `POST` | `/api/eco/compare` | Public | Travel-mode operational emission comparison |
| `GET`/`POST` | `/api/community/posts` | Public/Private | List/post moderated community content |
| `POST` | `/api/community/posts/:id/like` | Private | Toggle a like |
| `GET` | `/api/community/challenges`, `/api/community/leaderboard` | Public | Challenges and activity leaderboard |
| `GET` | `/api/notifications` | Private | Evaluate latest readings against thresholds and list alerts |
| `PUT` | `/api/notifications/preferences` | Private | Update thresholds |
| `PUT` | `/api/notifications/:id/read`, `/api/notifications/read-all` | Private | Mark alerts read |

---

## Deployment

### Node host

Set `NODE_ENV=production`, `MONGODB_URI`, a strong `JWT_SECRET`, explicit `ALLOWED_ORIGINS` for every browser origin, and optionally `GEMINI_API_KEY`/`GEMINI_MODELS`. The beta Vercel origin and local 3000/5173 origins are allowed by default, but set `ALLOWED_ORIGINS` explicitly in the host environment for clarity. Leave `TRUST_PROXY` empty for a directly exposed Node process; set it to `1` only behind exactly one trusted reverse proxy. Run `npm start` behind HTTPS. Geolocation requires a secure context in browsers.

### Vercel

`vercel.json` serves `public/` and rewrites `/api/*` to the `api/index.js` serverless function. The deployed frontend origin is `https://airguard-ai-beta.vercel.app`, and the effective backend API URL is the same-origin path `https://airguard-ai-beta.vercel.app/api`. It also applies the same strict CSP and security headers to platform-served static files. Configure the environment variables in the Vercel project. The serverless entry initializes MongoDB before handling requests and retries failed connections on later invocations; health still reports real database state. `https://airguard-ai-beta.vercel.app` is allowed by default; add preview domains to `ALLOWED_ORIGINS` or let `VERCEL_URL` add the active preview origin. `VERCEL=1` enables single-hop proxy trust automatically; otherwise set `TRUST_PROXY=1`.

---

## Honesty and security notes

- API keys are never sent to the browser; the Gemini key is read only from server environment variables.
- No inline `<script>` blocks or inline event handlers remain; the CSP disallows inline script attributes.
- Errors return stable client messages; stack traces and upstream/credential details are logged server-side only.
- The JWT secret has no safe checked-in default. If `.env` has ever been shared, rotate its credentials.
- Audit artifacts: `AUDIT_REPORT.md`, `TEST_REPORT.md`, and `MODIFIED_FILES.md`.

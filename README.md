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
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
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

Start locally:

```bash
npm start
```

Open `http://localhost:3000`.

---

## Tests

Unit tests are offline. Integration tests require the server to be running and use the configured MongoDB and network services.

```bash
npm run test:unit   # offline utility tests
npm start           # in another terminal
npm test            # integration/security suite
npm run test:all    # both suites (server must already be running)
```

The integration suite verifies registration/login/JWT, real Open-Meteo responses and honest nulls, geocoding and coordinate validation, cache metadata, eco calculations and activity logging, community moderation and likes, notification preferences, AI validation/unavailable states, Helmet/CSP headers, CORS allowlisting, body-size and JSON error handling, NoSQL operator injection, and static-file behavior. AI tests accept either a real response or an explicit missing-key error; AQI tests never accept fabricated values.

`npm audit --json` reported 0 vulnerabilities at the time of the audit.

---

## REST API

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Real DB/AI configuration status (503 if DB is down) |
| `POST` | `/api/auth/register` | Public | Register account and return JWT |
| `POST` | `/api/auth/login` | Public | Authenticate and return JWT |
| `GET` | `/api/auth/me` | Private | Current user profile |
| `PUT` | `/api/auth/profile`, `/api/auth/password` | Private | Update profile/password |
| `GET` | `/api/air-quality/current` | Public | Current measured AQI/pollutants by coordinates or city |
| `GET` | `/api/air-quality/forecast` | Public | Hourly forecast from Open-Meteo |
| `GET` | `/api/air-quality/search` | Public | City geocoding via Open-Meteo |
| `POST` | `/api/ai/chat` | Optional | Gemini chat with bounded context |
| `GET`/`DELETE` | `/api/ai/history` | Private | Read/clear persisted chat history |
| `POST` | `/api/ai/recommendations`, `/api/ai/daily-plan` | Public | Structured AI guidance (or explicit missing-key error) |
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

Set `NODE_ENV=production`, `MONGODB_URI`, a strong `JWT_SECRET`, explicit `ALLOWED_ORIGINS`, and optionally `GEMINI_API_KEY`/`GEMINI_MODELS`. Leave `TRUST_PROXY` empty for a directly exposed Node process; set it to `1` only behind exactly one trusted reverse proxy. Run `npm start` behind HTTPS. Geolocation requires a secure context in browsers.

### Vercel

`vercel.json` serves `public/` and rewrites `/api/*` to the `api/index.js` serverless function. It also applies the same strict CSP and security headers to platform-served static files. Configure the environment variables in the Vercel project. The serverless entry initializes MongoDB before handling requests and retries failed connections on later invocations; health still reports real database state. Browser origins must be listed in `ALLOWED_ORIGINS` or automatically added via `VERCEL_URL`. `VERCEL=1` enables single-hop proxy trust automatically; otherwise set `TRUST_PROXY=1`.

---

## Honesty and security notes

- API keys are never sent to the browser; the Gemini key is read only from server environment variables.
- No inline `<script>` blocks or inline event handlers remain; the CSP disallows inline script attributes.
- Errors return stable client messages; stack traces and upstream/credential details are logged server-side only.
- The JWT secret has no safe checked-in default. If `.env` has ever been shared, rotate its credentials.
- Audit artifacts: `AUDIT_REPORT.md`, `TEST_REPORT.md`, and `MODIFIED_FILES.md`.

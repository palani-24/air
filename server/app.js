const express = require('express');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const sanitizeInput = require('./middleware/sanitize');
const errorHandler = require('./middleware/errorHandler');
const { getDBStatus } = require('./config/db');
const { getAllowedOrigins, isAllowedOrigin, getModels, assertProductionSecurity, isGeminiConfigured } = require('./config/security');

// Fail fast in production rather than accepting requests with unsafe config.
assertProductionSecurity();

// Route imports
const authRoutes = require('./routes/authRoutes');
const airQualityRoutes = require('./routes/airQualityRoutes');
const aiRoutes = require('./routes/aiRoutes');
const ecoRoutes = require('./routes/ecoRoutes');
const communityRoutes = require('./routes/communityRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const app = express();

app.disable('x-powered-by');
// Trust proxy hops only when explicitly deployed behind one (Vercel sets
// VERCEL=1). Direct Node hosts must not trust client-supplied X-Forwarded-For
// headers, otherwise rate-limit buckets can be spoofed.
const trustProxy = process.env.TRUST_PROXY;
if (trustProxy === '1' || trustProxy === 'true' || (!trustProxy && process.env.VERCEL)) {
  app.set('trust proxy', 1);
} else if (trustProxy && /^\d+$/.test(trustProxy)) {
  app.set('trust proxy', Number(trustProxy));
}

// Response-time header added just before Node flushes response headers.
// Patching writeHead (rather than res.end) works with compression and Express.
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  const originalWriteHead = res.writeHead;
  res.writeHead = function patchedWriteHead(...args) {
    if (!res.headersSent) {
      const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
      res.setHeader('X-Response-Time', `${elapsedMs.toFixed(2)}ms`);
    }
    return originalWriteHead.apply(this, args);
  };
  next();
});

// gzip/deflate for responses larger than 1KB
app.use(compression({
  threshold: 1024,
  filter: (req, res) => (req.headers['x-no-compression'] ? false : compression.filter(req, res))
}));

// Security headers. Inline script attributes and inline <script> blocks are not
// permitted: all application JavaScript lives in versioned external files.
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      scriptSrc: [
        "'self'",
        'https://cdn.jsdelivr.net',
        'https://unpkg.com'
      ],
      scriptSrcAttr: ["'none'"],
      styleSrc: [
        "'self'",
        "'unsafe-inline'",
        'https://cdn.jsdelivr.net',
        'https://cdnjs.cloudflare.com',
        'https://fonts.googleapis.com',
        'https://unpkg.com'
      ],
      fontSrc: [
        "'self'",
        'https://fonts.gstatic.com',
        'https://cdnjs.cloudflare.com',
        'https://cdn.jsdelivr.net'
      ],
      imgSrc: [
        "'self'",
        'data:',
        'blob:',
        'https://tile.openstreetmap.org',
        'https://*.tile.openstreetmap.org',
        'https://basemaps.cartocdn.com',
        'https://*.basemaps.cartocdn.com',
        'https://unpkg.com',
        'https://images.unsplash.com'
      ],
      connectSrc: [
        "'self'",
        'https://air-quality-api.open-meteo.com',
        'https://geocoding-api.open-meteo.com',
        // A local Vite dev server on :5173 calls this Express API on :3000.
        ...(process.env.NODE_ENV === 'production'
          ? []
          : ['http://localhost:3000', 'http://127.0.0.1:3000'])
      ]
    }
  },
  crossOriginEmbedderPolicy: false,
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));

// Strict origin allowlist with support for production Vercel domains, preview branch URLs,
// and local development. Same-origin requests may omit Origin; every browser request must
// pass policy validation. Authentication uses a Bearer token in localStorage, not cookies,
// so credentialed browser requests are deliberately disabled to prevent CSRF.
app.use(cors((req, callback) => {
  const origin = req.header('Origin');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (isAllowedOrigin(origin, host)) {
    return callback(null, {
      origin: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With', 'X-No-Compression'],
      exposedHeaders: ['X-Response-Time', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
      credentials: false,
      maxAge: 86400,
      preflightContinue: false,
      optionsSuccessStatus: 204
    });
  }
  const err = new Error('Origin not allowed by CORS policy.');
  err.status = 403;
  return callback(err);
}));

app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));
app.use(sanitizeInput);

const rateLimitMessage = (text) => ({ success: false, error: text });

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: rateLimitMessage('Too many authentication attempts from this IP. Please try again after 15 minutes.'),
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: rateLimitMessage('Too many requests from this IP. Please try again after 15 minutes.'),
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: rateLimitMessage('AI request limit reached. Please wait a moment before sending another query.'),
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

// Filenames are not content-hashed, so every static response must revalidate.
// ETags still allow cheap 304 responses without serving stale controllers,
// styles, or HTML after a deployment.
const publicPath = path.join(__dirname, '..', 'public');
app.use(express.static(publicPath, {
  maxAge: 0,
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    if (/\.html?$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    }
  }
}));

// Honest diagnostics: no database credentials/hosts, no unverified "active"
// claims, and the status reflects the actual database connection state.
app.get('/api/health', (req, res) => {
  const db = getDBStatus();
  const geminiConfigured = isGeminiConfigured();
  res.status(db.connected ? 200 : 503).json({
    status: db.connected ? 'online' : 'degraded',
    appName: 'AirGuard AI',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database: {
      connected: db.connected,
      error: db.error,
      lastErrorAt: db.lastErrorAt,
      source: db.source
    },
    geminiAi: {
      configured: geminiConfigured,
      status: geminiConfigured ? 'configured' : 'missing_api_key',
      modelPreference: geminiConfigured ? getModels()[0] : null
    },
    openMeteo: {
      service: 'Open-Meteo Air Quality & Geocoding Global APIs',
      status: 'external-service',
      note: 'Availability depends on the upstream provider.'
    }
  });
});

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/air-quality', apiLimiter, airQualityRoutes);
app.use('/api/ai', aiLimiter, aiRoutes);
app.use('/api/eco', apiLimiter, ecoRoutes);
app.use('/api/community', apiLimiter, communityRoutes);
app.use('/api/notifications', apiLimiter, notificationRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found.' });
});

// Unknown non-API paths return the application shell for client-side routing.
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(path.join(publicPath, 'index.html'));
  }
  next();
});

// Non-GET browser requests are never client-side routes; keep JSON consistent.
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Endpoint not found.' });
});

app.use(errorHandler);

module.exports = app;

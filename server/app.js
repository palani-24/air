const express = require('express');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const sanitizeInput = require('./middleware/sanitize');
const errorHandler = require('./middleware/errorHandler');
const { getDBStatus } = require('./config/db');

// Route imports
const authRoutes = require('./routes/authRoutes');
const airQualityRoutes = require('./routes/airQualityRoutes');
const aiRoutes = require('./routes/aiRoutes');
const ecoRoutes = require('./routes/ecoRoutes');
const communityRoutes = require('./routes/communityRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const app = express();

// Disable X-Powered-By header to obscure backend stack
app.disable('x-powered-by');

// High-performance response time tracking header
app.use((req, res, next) => {
  const startTime = process.hrtime();
  res.on('finish', () => {
    const diff = process.hrtime(startTime);
    const timeMs = (diff[0] * 1e3 + diff[1] * 1e-6).toFixed(2);
    if (!res.headersSent) {
      res.setHeader('X-Response-Time', `${timeMs}ms`);
    }
  });
  next();
});

// Gzip / Brotli payload compression for maximal efficiency
app.use(compression({
  threshold: 1024, // Only compress responses larger than 1KB
  filter: (req, res) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  }
}));

// Security HTTP headers with content security policy configured for Chart.js, Leaflet, FontAwesome, Bootstrap
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: [
        "'self'",
        "'unsafe-inline'",
        "https://cdn.jsdelivr.net",
        "https://cdnjs.cloudflare.com",
        "https://unpkg.com"
      ],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: [
        "'self'",
        "'unsafe-inline'",
        "https://cdn.jsdelivr.net",
        "https://cdnjs.cloudflare.com",
        "https://fonts.googleapis.com",
        "https://unpkg.com"
      ],
      fontSrc: [
        "'self'",
        "https://fonts.gstatic.com",
        "https://cdnjs.cloudflare.com",
        "https://cdn.jsdelivr.net"
      ],
      imgSrc: [
        "'self'",
        "data:",
        "https://tile.openstreetmap.org",
        "https://*.tile.openstreetmap.org",
        "https://basemaps.cartocdn.com",
        "https://*.basemaps.cartocdn.com",
        "https://unpkg.com",
        "https://images.unsplash.com"
      ],
      connectSrc: [
        "'self'",
        "https://air-quality-api.open-meteo.com",
        "https://geocoding-api.open-meteo.com"
      ]
    }
  },
  crossOriginEmbedderPolicy: false
}));

// Enable CORS
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Body parser
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Input sanitization against NoSQL injection and parameter tampering
app.use(sanitizeInput);

// Dedicated Rate limiter for authentication to prevent credential stuffing and brute-force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 60, // allow up to 60 auth requests per IP window
  message: {
    success: false,
    error: 'Too many authentication attempts from this IP. Please try again after 15 minutes.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// General Rate limiter for public APIs
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300, // limit each IP to 300 requests per 15 mins
  message: {
    success: false,
    error: 'Too many requests from this IP. Please try again after 15 minutes.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Stricter rate limiter for AI queries
const aiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 30, // 30 requests per minute
  message: {
    success: false,
    error: 'AI request limit reached. Please wait a moment before sending another query.'
  }
});

// Static files from public folder with Cache-Control and ETag for optimal asset delivery
const publicPath = path.join(__dirname, '..', 'public');
app.use(express.static(publicPath, {
  maxAge: '1d',
  etag: true,
  lastModified: true
}));

// System Health & Diagnostics endpoint
app.get('/api/health', (req, res) => {
  const dbStatus = getDBStatus();
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);

  res.json({
    status: 'online',
    appName: 'AirGuard AI',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database: dbStatus,
    geminiAi: {
      configured: geminiConfigured,
      model: 'gemini-3.8-flash',
      status: geminiConfigured ? 'ready' : 'missing_api_key'
    },
    openMeteo: {
      service: 'Open-Meteo Air Quality & Geocoding Global APIs',
      status: 'active'
    }
  });
});

// API Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/air-quality', apiLimiter, airQualityRoutes);
app.use('/api/ai', aiLimiter, aiRoutes);
app.use('/api/eco', apiLimiter, ecoRoutes);
app.use('/api/community', apiLimiter, communityRoutes);
app.use('/api/notifications', apiLimiter, notificationRoutes);

// Catch API 404s
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    error: `API endpoint '${req.originalUrl}' not found.`
  });
});

// Serve frontend HTML fallback for client-side navigation
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(path.join(publicPath, 'index.html'));
  }
  next();
});

// Global Error Handler
app.use(errorHandler);

module.exports = app;

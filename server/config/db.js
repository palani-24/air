const mongoose = require('mongoose');

let connectionError = null;
let lastErrorAt = null;
let activeSource = null;

/**
 * Normalizes MongoDB URI, stripping accidental angle brackets around credentials
 * (often copied from Atlas connection templates such as :<password>@).
 */
const normalizeMongoUri = (uri) => {
  if (typeof uri !== 'string') return '';
  let clean = uri.trim();
  if (!clean) return '';
  clean = clean.replace(/:\s*<([^>]+)>\s*@/, (match, pass) => `:${pass.trim()}@`);
  clean = clean.replace(/\/\/\s*<([^>]+)>\s*:/, (match, user) => `//${user.trim()}:`);
  if (clean.includes('.mongodb.net/?')) {
    clean = clean.replace('.mongodb.net/?', '.mongodb.net/airguard?');
  } else if (/\.mongodb\.net\/?$/.test(clean)) {
    clean = clean.replace(/\.mongodb\.net\/?$/, '.mongodb.net/airguard');
  }
  return clean;
};

/**
 * Connects to MongoDB. Production requires an explicit MONGODB_URI and never
 * falls back. Development may optionally use DEV_DB_FALLBACK_URI when the
 * configured cluster is unreachable (for local/offline test environments).
 */
const connectDB = async () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const rawUri = typeof process.env.MONGODB_URI === 'string' ? process.env.MONGODB_URI.trim() : '';
  const configuredUri = normalizeMongoUri(rawUri);
  const usingDefault = !configuredUri;
  const uri = configuredUri || (isProduction ? null : 'mongodb://127.0.0.1:27017/airguard');

  if (!uri) {
    throw new Error('Production configuration error: MONGODB_URI is required.');
  }

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 10,
      socketTimeoutMS: 45000
    });
    connectionError = null;
    lastErrorAt = null;
    activeSource = usingDefault ? 'default-local' : 'primary';
    console.log(`[Database] MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    connectionError = err.message;
    lastErrorAt = new Date().toISOString();
    console.error(`[Database] Connection failed: ${err.message}`);

    const fallbackUri = isProduction ? null : normalizeMongoUri(process.env.DEV_DB_FALLBACK_URI);
    if (fallbackUri) {
      console.warn('[Database] Using explicit development fallback database (never used in production).');
      try {
        const fallback = await mongoose.connect(fallbackUri, {
          serverSelectionTimeoutMS: 5000,
          maxPoolSize: 10
        });
        connectionError = null;
        lastErrorAt = null;
        activeSource = 'development-fallback';
        console.log(`[Database] Development fallback connected: ${fallback.connection.host}/${fallback.connection.name}`);
        return fallback;
      } catch (fallbackErr) {
        connectionError = fallbackErr.message;
        lastErrorAt = new Date().toISOString();
        console.error(`[Database] Development fallback failed: ${fallbackErr.message}`);
      }
    }

    if (isProduction) throw err;
    return null;
  }
};

mongoose.connection.on('disconnected', () => {
  connectionError = 'Connection lost';
  lastErrorAt = new Date().toISOString();
  console.warn('[Database] MongoDB disconnected.');
});

mongoose.connection.on('reconnected', () => {
  connectionError = null;
  lastErrorAt = null;
  console.log('[Database] MongoDB reconnected.');
});

mongoose.connection.on('error', (err) => {
  connectionError = err.message;
  lastErrorAt = new Date().toISOString();
  console.error('[Database] Runtime error:', err.message);
});

/** Exposes only non-sensitive status: never hosts, URIs, credentials or stacks. */
const getDBStatus = () => ({
  connected: mongoose.connection.readyState === 1,
  readyState: mongoose.connection.readyState,
  error: connectionError ? 'Database connection unavailable.' : null,
  lastErrorAt,
  source: activeSource
});

module.exports = { connectDB, getDBStatus, normalizeMongoUri };

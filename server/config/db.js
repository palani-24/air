const mongoose = require('mongoose');

let connectionError = null;

/**
 * Connects to MongoDB. Production requires an explicit MONGODB_URI and never
 * falls back. Development may optionally use DEV_DB_FALLBACK_URI when the
 * configured cluster is unreachable (for local/offline test environments).
 */
const connectDB = async () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const uri = process.env.MONGODB_URI || (isProduction ? null : 'mongodb://127.0.0.1:27017/airguard');

  if (!uri) {
    throw new Error('Production configuration error: MONGODB_URI is required.');
  }

  try {
    const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    connectionError = null;
    console.log(`[Database] MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    connectionError = err.message;
    console.error(`[Database] Connection failed: ${err.message}`);

    const fallbackUri = isProduction ? null : process.env.DEV_DB_FALLBACK_URI;
    if (fallbackUri) {
      console.warn('[Database] Using explicit development fallback database (never used in production).');
      try {
        const fallback = await mongoose.connect(fallbackUri, { serverSelectionTimeoutMS: 5000 });
        connectionError = null;
        console.log(`[Database] Development fallback connected: ${fallback.connection.host}/${fallback.connection.name}`);
        return fallback;
      } catch (fallbackErr) {
        connectionError = fallbackErr.message;
        console.error(`[Database] Development fallback failed: ${fallbackErr.message}`);
      }
    }

    if (isProduction) throw err;
    return null;
  }
};

mongoose.connection.on('disconnected', () => {
  connectionError = 'Connection lost';
  console.warn('[Database] MongoDB disconnected.');
});

mongoose.connection.on('reconnected', () => {
  connectionError = null;
  console.log('[Database] MongoDB reconnected.');
});

mongoose.connection.on('error', (err) => {
  connectionError = err.message;
  console.error('[Database] Runtime error:', err.message);
});

const getDBStatus = () => ({
  connected: mongoose.connection.readyState === 1,
  readyState: mongoose.connection.readyState
});

module.exports = { connectDB, getDBStatus };

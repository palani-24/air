// Vercel Serverless Function entry point.
// Never load a local .env file in production; Vercel injects env vars directly.
if (process.env.NODE_ENV !== 'production') require('dotenv').config();

const app = require('../server/app');
const mongoose = require('mongoose');
const { connectDB } = require('../server/config/db');

let connectionPromise = null;

/**
 * Cache an in-flight connection, but never cache a rejected connection forever.
 * A transient database failure must not poison every later request on this
 * warm serverless instance. We intentionally let the request reach Express so
 * /api/health can return the documented JSON 503 with real status details.
 */
const ensureDatabase = async () => {
  if (mongoose.connection.readyState === 1) return;
  // A previously successful connection may drop on a warm instance. Reconnect
  // rather than leaving every later invocation degraded until recycling.
  if (connectionPromise && mongoose.connection.readyState === 0) connectionPromise = null;
  if (!connectionPromise) {
    connectionPromise = connectDB().catch((err) => {
      connectionPromise = null;
      console.error('[Serverless DB] Connection attempt failed:', err.message);
      throw err;
    });
  }
  try {
    await connectionPromise;
  } catch (_err) {
    // Managed by getDBStatus() in the application health endpoint.
  }
};

module.exports = async (req, res) => {
  await ensureDatabase();
  return app(req, res);
};

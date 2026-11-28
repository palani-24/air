/**
 * Central security configuration.
 * There is deliberately no shipping JWT secret: production refuses to start
 * without a strong server-side secret, and development uses an ephemeral
 * per-process secret so tokens cannot be forged with a value from the repo.
 */

const crypto = require('crypto');

let ephemeralDevelopmentSecret = null;

const getJwtSecret = () => {
  const configured = typeof process.env.JWT_SECRET === 'string' ? process.env.JWT_SECRET.trim() : '';
  if (configured.length >= 32) return configured;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('Security configuration error: JWT_SECRET must be set to at least 32 characters in production.');
  }

  if (!ephemeralDevelopmentSecret) {
    ephemeralDevelopmentSecret = crypto.randomBytes(48).toString('hex');
    console.warn('[Security] JWT_SECRET missing or short in development; using an ephemeral per-process secret.');
  }
  return ephemeralDevelopmentSecret;
};

const getJwtExpiresIn = () => {
  const value = typeof process.env.JWT_EXPIRES_IN === 'string' ? process.env.JWT_EXPIRES_IN.trim() : '';
  // jsonwebtoken accepts number+unit only; reversed forms such as d7 cause a 500.
  return /^\d+[smhd]$/.test(value) ? value : '7d';
};

/** Comma-separated allowlist; Vercel preview/production hosts are added automatically. */
const getAllowedOrigins = () => {
  const origins = process.env.NODE_ENV === 'production'
    ? []
    : ['http://localhost:3000', 'http://127.0.0.1:3000'];
  if (process.env.ALLOWED_ORIGINS) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      const origin = entry.trim();
      if (origin) origins.push(origin);
    }
  }
  if (process.env.VERCEL_URL) origins.push(`https://${process.env.VERCEL_URL}`);
  return [...new Set(origins)];
};

const DEFAULT_GEMINI_MODELS = Object.freeze([
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite'
]);

const getModels = () => {
  const configured = (process.env.GEMINI_MODELS || '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
  return configured.length ? configured : DEFAULT_GEMINI_MODELS;
};

const isProduction = () => process.env.NODE_ENV === 'production';

/** One normalized key reader used by health checks, logs and the Gemini client. */
const getGeminiApiKey = () => {
  const key = typeof process.env.GEMINI_API_KEY === 'string' ? process.env.GEMINI_API_KEY.trim() : '';
  if (!key) return '';
  if (/^your[_\s-]*gemini[_\s-]*api[_\s-]*key[_\s-]*here$/i.test(key)) return '';
  return key;
};

/** Treat placeholder values as unconfigured everywhere (logs, health, AI). */
const isGeminiConfigured = () => Boolean(getGeminiApiKey());

/** Fail at startup, not on the first login, when production config is unsafe. */
const assertProductionSecurity = () => {
  if (!isProduction()) return;
  getJwtSecret();
  const uri = typeof process.env.MONGODB_URI === 'string' ? process.env.MONGODB_URI.trim() : '';
  if (!uri) throw new Error('Production configuration error: MONGODB_URI is required.');
};

module.exports = {
  getJwtSecret,
  getJwtExpiresIn,
  getAllowedOrigins,
  getModels,
  DEFAULT_GEMINI_MODELS,
  assertProductionSecurity,
  getGeminiApiKey,
  isGeminiConfigured,
  isProduction
};

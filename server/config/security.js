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

/**
 * Explicit browser origins. Wildcards are rejected so credentialed or
 * token-bearing browser requests can never be opened to arbitrary sites.
 * The deployed beta origin is always allowed because the frontend and the
 * `/api` serverless function share that origin in Vercel.
 */
const DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  'https://airguard-ai-beta.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
]);

/** Return a canonical scheme+host, or null for wildcard/invalid entries. */
const normalizeOrigin = (value) => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed === '*') return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) return null;
  try {
    const isLocal = /^(localhost|127\.0\.0\.1)(:|$)/i.test(trimmed);
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `${isLocal ? 'http' : 'https'}://${trimmed}`;
    const parsed = new URL(withScheme);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch (_err) {
    return null;
  }
};

/** Comma-separated allowlist plus Vercel preview/production hosts. */
const getAllowedOrigins = () => {
  const configured = [...DEFAULT_ALLOWED_ORIGINS];
  if (process.env.ALLOWED_ORIGINS) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      const origin = normalizeOrigin(entry);
      if (origin) configured.push(origin);
    }
  }
  if (process.env.VERCEL_URL) {
    const vercelOrigin = normalizeOrigin(process.env.VERCEL_URL);
    if (vercelOrigin) configured.push(vercelOrigin);
  }
  return [...new Set(configured)];
};

/**
 * Validates whether an incoming browser origin is permitted by policy:
 * 1. Missing origin (same-origin requests, curl, server-to-server) is allowed.
 * 2. Explicitly configured origins (localhost, default domains, ALLOWED_ORIGINS) are allowed.
 * 3. Any HTTPS deployment origin on *.vercel.app (production, git branch preview, team aliases) is allowed.
 * 4. Localhost or 127.0.0.1 on any port is allowed for development/testing.
 * 5. Wildcards (*), untrusted external domains (evil.example), non-HTTP protocols, and origins with credentials are strictly rejected.
 */
const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  const canonical = normalizeOrigin(origin);
  if (!canonical) return false;

  const explicit = getAllowedOrigins();
  if (explicit.includes(canonical)) return true;

  try {
    const parsed = new URL(canonical);
    // Allow any verified HTTPS Vercel deployment domain
    if (parsed.protocol === 'https:' && (parsed.hostname === 'vercel.app' || parsed.hostname.endsWith('.vercel.app'))) {
      return true;
    }
    // Allow local development server origins
    if (['http:', 'https:'].includes(parsed.protocol) && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true;
    }
  } catch (_err) {
    return false;
  }

  return false;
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
  isAllowedOrigin,
  normalizeOrigin,
  getModels,
  DEFAULT_GEMINI_MODELS,
  assertProductionSecurity,
  getGeminiApiKey,
  isGeminiConfigured,
  isProduction
};

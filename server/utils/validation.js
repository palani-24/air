/**
 * Shared input validation helpers.
 * All public endpoints should validate untrusted values here before use.
 */

const MAX_TEXT_LENGTH = 2000;
const LIFESTYLES = ['Sedentary', 'Active', 'Outdoor Worker', 'Student', 'Remote Worker'];
const THEMES = ['light', 'dark', 'eco-navy'];
const LANGUAGES = ['en', 'ta'];

const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Returns a trimmed string, or null when the input is not a usable string.
 */
const cleanString = (value, maxLength = MAX_TEXT_LENGTH) => {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength) return null;
  return cleaned;
};

/** Returns a finite number in range, or null. */
const finiteNumber = (value, min = -Infinity, max = Infinity) => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
};

/** Strict integer parser returning null for fractions instead of truncating them. */
const integer = (value, min = -Infinity, max = Infinity) => {
  const num = finiteNumber(value, min, max);
  return num === null || !Number.isInteger(num) ? null : num;
};

const latitude = (value) => finiteNumber(value, -90, 90);
const longitude = (value) => finiteNumber(value, -180, 180);

const email = (value) => {
  const text = cleanString(value, 254);
  if (!text) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) ? text.toLowerCase() : null;
};

/** Removes newlines and control characters before untrusted text enters a prompt. */
const promptSafe = (value, fallback = 'Not reported', maxLength = 160) => {
  if (value === null || value === undefined || value === '') return fallback;
  const text = typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : cleanString(value, maxLength);
  if (!text) return fallback;
  return text.replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLength);
};

/** True for a 24-hour style time string; used only to keep prompts tidy. */
const safeTime = (value, fallback = 'Not specified') => {
  const text = cleanString(value, 32);
  return text && /^[\d]{1,2}:[\d]{2}\s*(AM|PM)?$/i.test(text) ? text : fallback;
};

const oneOf = (value, allowed, fallback = null) =>
  typeof value === 'string' && allowed.includes(value) ? value : fallback;

/** Boolean parser that does not turn the string "false" into true. */
const boolean = (value, fallback = null) => {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
};

module.exports = {
  MAX_TEXT_LENGTH,
  LIFESTYLES,
  THEMES,
  LANGUAGES,
  isPlainObject,
  cleanString,
  finiteNumber,
  integer,
  latitude,
  longitude,
  email,
  promptSafe,
  safeTime,
  oneOf,
  boolean
};

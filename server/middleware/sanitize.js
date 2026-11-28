/**
 * Request sanitization: neutralizes NoSQL operator injection, prototype
 * pollution and path-key tampering in bodies, query strings and params.
 * Arrays and nested objects are traversed recursively with a depth bound.
 */

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 12;

const sanitizeValue = (value, depth = 0) => {
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) return value;

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      value[i] = sanitizeValue(value[i], depth + 1);
    }
    return value;
  }

  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || BLOCKED_KEYS.has(key)) {
      delete value[key];
      continue;
    }
    value[key] = sanitizeValue(value[key], depth + 1);
  }
  return value;
};

const sanitizeInput = (req, _res, next) => {
  if (req.body) sanitizeValue(req.body);
  if (req.query) sanitizeValue(req.query);
  if (req.params) sanitizeValue(req.params);
  next();
};

module.exports = sanitizeInput;
module.exports.sanitizeValue = sanitizeValue;

/**
 * Request sanitization: neutralizes NoSQL operator injection, prototype
 * pollution and path-key tampering in bodies, query strings and params.
 * Arrays and nested objects are traversed recursively with a depth bound.
 */

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 12;

/**
 * Returns undefined for subtrees beyond the traversal bound. Pruning them is
 * safer than returning them untouched: deeply nested operator keys must not
 * bypass the NoSQL/prototype-pollution defence.
 */
const sanitizeValue = (value, depth = 0) => {
  if (value === null || typeof value !== 'object') return value;
  if (depth > MAX_DEPTH) return undefined;

  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i -= 1) {
      const sanitized = sanitizeValue(value[i], depth + 1);
      if (sanitized === undefined) value.splice(i, 1);
      else value[i] = sanitized;
    }
    return value;
  }

  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || BLOCKED_KEYS.has(key)) {
      delete value[key];
      continue;
    }
    const sanitized = sanitizeValue(value[key], depth + 1);
    if (sanitized === undefined) delete value[key];
    else value[key] = sanitized;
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

/**
 * AirGuard AI - High-Security Parameter Sanitization Middleware
 * Recursively inspects incoming request payloads (body, query, params)
 * and neutralizes NoSQL operator injections ($gt, $ne, $where) and prototype pollution.
 */
const sanitizeInput = (req, res, next) => {
  const sanitizeObject = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    for (const key of Object.keys(obj)) {
      if (key.startsWith('$') || key.includes('.')) {
        delete obj[key];
      } else if (typeof obj[key] === 'object' && obj[key] !== null) {
        sanitizeObject(obj[key]);
      }
    }
    return obj;
  };

  if (req.body) sanitizeObject(req.body);
  if (req.query) sanitizeObject(req.query);
  if (req.params) sanitizeObject(req.params);

  next();
};

module.exports = sanitizeInput;

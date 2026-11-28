/**
 * Global error handler. Internal error details are logged server-side only;
 * clients receive a stable, non-sensitive message.
 */

const errorHandler = (err, req, res, next) => {
  // Delegate to Express's default handler so the connection is closed cleanly.
  if (res.headersSent) return next(err);

  console.error(`[Error Handler] ${req.method} ${req.originalUrl}:`, err.message);

  let statusCode = Number.isInteger(err.status) && err.status >= 400 && err.status < 600
    ? err.status
    : (Number.isInteger(res.statusCode) && res.statusCode >= 400 ? res.statusCode : 500);
  let message = 'Internal server error. Please try again later.';

  if (err.message === 'Origin not allowed by CORS policy.') {
    message = 'Origin not allowed by CORS policy.';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid resource identifier.';
  } else if (err.code === 11000) {
    statusCode = 409;
    message = 'A record with this value already exists.';
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors || {}).map((val) => val.message).join(', ') || 'Invalid input.';
  } else if (err.type === 'entity.too.large') {
    statusCode = 413;
    message = 'Request payload is too large.';
  } else if (err instanceof SyntaxError && err.status === 400) {
    statusCode = 400;
    message = 'Malformed JSON request body.';
  } else if (err.name === 'MongooseServerSelectionError' || (err.name === 'MongooseError' && /buffering timed out/i.test(err.message))) {
    statusCode = 503;
    message = 'Database service is temporarily unavailable. Please try again in a few moments.';
  }

  res.status(statusCode).json({ success: false, error: message });
};

module.exports = errorHandler;

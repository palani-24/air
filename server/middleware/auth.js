const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getJwtSecret } = require('../config/security');

const VERIFY_OPTIONS = { algorithms: ['HS256'] };
const MAX_TOKEN_LENGTH = 2048;

const extractToken = (req) => {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 && token.length <= MAX_TOKEN_LENGTH ? token : null;
};

/** Middleware: enforces JWT Bearer authentication for private routes. */
const protect = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Not authorized to access this resource. Please log in.'
    });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret(), VERIFY_OPTIONS);
    if (!decoded.id || typeof decoded.id !== 'string') {
      return res.status(401).json({ success: false, error: 'Invalid authentication token.' });
    }

    const user = await User.findById(decoded.id).select('-password').lean();
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'User account belonging to this token no longer exists.'
      });
    }

    req.user = { ...user, _id: user._id };
    next();
  } catch (_err) {
    return res.status(401).json({
      success: false,
      error: 'Session expired or invalid token. Please log in again.'
    });
  }
};

/** Optional authentication: invalid tokens are ignored for public AI chat. */
const optionalAuth = async (req, _res, next) => {
  const token = extractToken(req);
  if (token) {
    try {
      const decoded = jwt.verify(token, getJwtSecret(), VERIFY_OPTIONS);
      req.user = decoded.id && typeof decoded.id === 'string'
        ? await User.findById(decoded.id).select('-password').lean()
        : null;
    } catch (_err) {
      req.user = null;
    }
  } else {
    req.user = null;
  }
  next();
};

module.exports = { protect, optionalAuth };

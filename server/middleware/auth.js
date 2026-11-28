const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Middleware: Enforces JWT Bearer Token Authentication
 * Validates presence, verifies cryptographic signature, and attaches authenticated user document.
 */
const protect = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Not authorized to access this resource. Please log in.'
    });
  }

  try {
    const secret = process.env.JWT_SECRET || 'airguard_jwt_super_secret_production_key_2026_change_me';
    const decoded = jwt.verify(token, secret);
    
    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'User account belonging to this token no longer exists.'
      });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      error: 'Session expired or invalid token. Please log in again.'
    });
  }
};

/**
 * Middleware: Optional Authentication
 * Gracefully parses Bearer token if supplied without rejecting unauthenticated requests.
 */
const optionalAuth = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (token) {
    try {
      const secret = process.env.JWT_SECRET || 'airguard_jwt_super_secret_production_key_2026_change_me';
      const decoded = jwt.verify(token, secret);
      req.user = await User.findById(decoded.id).select('-password');
    } catch (err) {
      req.user = null;
    }
  } else {
    req.user = null;
  }
  next();
};

module.exports = { protect, optionalAuth };

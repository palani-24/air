const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { protect } = require('../middleware/auth');

/**
 * Signs a cryptographically secure JSON Web Token for authenticated user sessions.
 * @param {string|mongoose.Types.ObjectId} id - User unique document identifier
 * @returns {string} Signed JWT authentication bearer token
 */
const signToken = (id) => {
  const secret = process.env.JWT_SECRET || 'airguard_jwt_super_secret_production_key_2026_change_me';
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';
  return jwt.sign({ id }, secret, { expiresIn });
};

/**
 * @route   POST /api/auth/register
 * @desc    Register a new user account with bcrypt salted hash & return JWT
 * @access  Public
 */
router.post('/register', async (req, res, next) => {
  try {
    const { name, email, password, city, country, language, lifestyle, familySize } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please provide full name, email and a password'
      });
    }

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Invalid input data format'
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({
        success: false,
        error: 'Please provide a valid email address'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 6 characters long'
      });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: 'An account with this email address already exists. Please log in.'
      });
    }

    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      city: city ? city.trim() : 'New Delhi',
      country: country ? country.trim() : 'India',
      language: language === 'ta' ? 'ta' : 'en',
      lifestyle: lifestyle || 'Active',
      familySize: familySize ? parseInt(familySize, 10) : 4
    });

    const token = signToken(user._id);

    res.status(201).json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        city: user.city,
        country: user.country,
        language: user.language,
        lifestyle: user.lifestyle,
        familySize: user.familySize,
        theme: user.theme,
        alertPreferences: user.alertPreferences
      }
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @route   POST /api/auth/login
 * @desc    Authenticate user credentials against bcrypt hash & issue JWT
 * @access  Public
 */
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please provide both email and password'
      });
    }

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Invalid email or password format'
      });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password');
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid email or password'
      });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Invalid email or password'
      });
    }

    const token = signToken(user._id);

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        city: user.city,
        country: user.country,
        language: user.language,
        lifestyle: user.lifestyle,
        familySize: user.familySize,
        theme: user.theme,
        alertPreferences: user.alertPreferences
      }
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @route   GET /api/auth/me
 * @desc    Get current authenticated user profile
 * @access  Private
 */
router.get('/me', protect, async (req, res) => {
  res.json({
    success: true,
    user: req.user
  });
});

/**
 * @route   PUT /api/auth/profile
 * @desc    Update user profile & environmental alert preferences
 * @access  Private
 */
router.put('/profile', protect, async (req, res, next) => {
  try {
    const { name, city, country, language, lifestyle, familySize, theme, alertPreferences, latitude, longitude } = req.body;

    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    if (name && typeof name === 'string') user.name = name.trim();
    if (city && typeof city === 'string') user.city = city.trim();
    if (country && typeof country === 'string') user.country = country.trim();
    if (language) user.language = language === 'ta' ? 'ta' : 'en';
    if (lifestyle && typeof lifestyle === 'string') user.lifestyle = lifestyle;
    if (familySize) user.familySize = parseInt(familySize, 10);
    if (theme && typeof theme === 'string') user.theme = theme;
    if (latitude !== undefined && !isNaN(parseFloat(latitude))) user.latitude = parseFloat(latitude);
    if (longitude !== undefined && !isNaN(parseFloat(longitude))) user.longitude = parseFloat(longitude);
    if (alertPreferences && typeof alertPreferences === 'object') {
      user.alertPreferences = {
        ...user.alertPreferences,
        ...alertPreferences
      };
    }

    await user.save();

    res.json({
      success: true,
      message: 'Profile updated successfully',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        city: user.city,
        country: user.country,
        latitude: user.latitude,
        longitude: user.longitude,
        language: user.language,
        lifestyle: user.lifestyle,
        familySize: user.familySize,
        theme: user.theme,
        alertPreferences: user.alertPreferences
      }
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @route   PUT /api/auth/password
 * @desc    Securely update user account password with verification
 * @access  Private
 */
router.put('/password', protect, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        error: 'Please provide both your current and new password'
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'New password must be at least 6 characters long'
      });
    }

    const user = await User.findById(req.user._id).select('+password');
    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Current password does not match'
      });
    }

    user.password = newPassword;
    await user.save();

    res.json({
      success: true,
      message: 'Password updated successfully'
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

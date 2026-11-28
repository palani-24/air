const express = require('express');
const router = express.Router();
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { getJwtSecret, getJwtExpiresIn } = require('../config/security');
const {
  cleanString,
  email: normalizeEmail,
  finiteNumber,
  integer,
  latitude,
  longitude,
  LIFESTYLES,
  THEMES,
  LANGUAGES,
  oneOf,
  boolean
} = require('../utils/validation');

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const signToken = (id) => require('jsonwebtoken').sign({ id }, getJwtSecret(), {
  expiresIn: getJwtExpiresIn(),
  algorithm: 'HS256'
});

const badRequest = (res, error) => res.status(400).json({ success: false, error });

/** Keep one canonical public-user shape for every auth response. */
const publicUser = (user) => ({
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
});

const validPassword = (value) =>
  typeof value === 'string' && value.length >= MIN_PASSWORD_LENGTH && value.length <= MAX_PASSWORD_LENGTH;

const validatePreferences = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const prefs = {};
  const enabled = boolean(value.enabled);
  if (enabled !== null) prefs.enabled = enabled;
  const emailAlerts = boolean(value.emailAlerts);
  if (emailAlerts !== null) prefs.emailAlerts = emailAlerts;
  const aqiThreshold = integer(value.aqiThreshold, 0, 500);
  if (aqiThreshold !== null) prefs.aqiThreshold = aqiThreshold;
  const pm25Threshold = integer(value.pm25Threshold, 0, 500);
  if (pm25Threshold !== null) prefs.pm25Threshold = pm25Threshold;
  return Object.keys(prefs).length ? prefs : null;
};

// @route POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = cleanString(body.name, 60);
    const email = normalizeEmail(body.email);
    const city = cleanString(body.city, 80) || 'New Delhi';
    const country = cleanString(body.country, 80) || 'India';
    const language = oneOf(body.language, LANGUAGES, 'en');
    const lifestyle = oneOf(body.lifestyle, LIFESTYLES, 'Active');
    const familySize = body.familySize === undefined ? 4 : integer(body.familySize, 1, 30);

    if (!name) return badRequest(res, 'Please provide a full name (1-60 characters).');
    if (!email) return badRequest(res, 'Please provide a valid email address.');
    if (!validPassword(body.password)) {
      return badRequest(res, `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`);
    }
    if (familySize === null) return badRequest(res, 'Family size must be a whole number between 1 and 30.');

    if (await User.exists({ email })) {
      return res.status(409).json({
        success: false,
        error: 'An account with this email address already exists. Please log in.'
      });
    }

    const user = await User.create({
      name,
      email,
      password: body.password,
      city,
      country,
      language,
      lifestyle,
      familySize
    });

    return res.status(201).json({ success: true, token: signToken(user._id), user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

// @route POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const body = req.body || {};
    const email = normalizeEmail(body.email);

    if (!email || typeof body.password !== 'string' || !body.password || body.password.length > MAX_PASSWORD_LENGTH) {
      return badRequest(res, 'Please provide a valid email and password.');
    }

    const user = await User.findOne({ email }).select('+password').lean();
    if (!user || !(await require('bcryptjs').compare(body.password, user.password))) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }

    delete user.password;
    return res.json({ success: true, token: signToken(user._id), user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

// @route GET /api/auth/me
router.get('/me', protect, (req, res) => res.json({ success: true, user: publicUser(req.user) }));

// @route PUT /api/auth/profile
router.put('/profile', protect, async (req, res, next) => {
  try {
    const body = req.body || {};
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

    const name = cleanString(body.name, 60);
    const city = body.city === undefined ? null : cleanString(body.city, 80);
    const country = body.country === undefined ? null : cleanString(body.country, 80);
    const lat = body.latitude === undefined ? undefined : latitude(body.latitude);
    const lon = body.longitude === undefined ? undefined : longitude(body.longitude);

    if (body.name !== undefined && !name) return badRequest(res, 'Name must be a non-empty string up to 60 characters.');
    if (body.city !== undefined && !city) return badRequest(res, 'City must be a non-empty string up to 80 characters.');
    if (body.country !== undefined && !country) return badRequest(res, 'Country must be a non-empty string up to 80 characters.');
    if (body.latitude !== undefined && lat === null) return badRequest(res, 'Latitude must be between -90 and 90.');
    if (body.longitude !== undefined && lon === null) return badRequest(res, 'Longitude must be between -180 and 180.');
    if (body.familySize !== undefined && integer(body.familySize, 1, 30) === null) {
      return badRequest(res, 'Family size must be a whole number between 1 and 30.');
    }
    if (body.language !== undefined && !LANGUAGES.includes(body.language)) {
      return badRequest(res, 'Language must be en or ta.');
    }
    if (body.lifestyle !== undefined && !LIFESTYLES.includes(body.lifestyle)) {
      return badRequest(res, 'Invalid lifestyle value.');
    }
    if (body.theme !== undefined && !THEMES.includes(body.theme)) {
      return badRequest(res, 'Invalid theme value.');
    }

    if (name) user.name = name;
    if (city) user.city = city;
    if (country) user.country = country;
    if (body.language !== undefined) user.language = body.language;
    if (body.lifestyle !== undefined) user.lifestyle = body.lifestyle;
    if (body.theme !== undefined) user.theme = body.theme;
    if (body.familySize !== undefined) user.familySize = integer(body.familySize, 1, 30);
    if (lat !== undefined) user.latitude = lat;
    if (lon !== undefined) user.longitude = lon;

    const preferences = validatePreferences(body.alertPreferences);
    if (preferences) Object.assign(user.alertPreferences, preferences);

    await user.save();
    return res.json({ success: true, message: 'Profile updated successfully.', user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

// @route PUT /api/auth/password
router.put('/password', protect, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (typeof body.currentPassword !== 'string' || !body.currentPassword || !validPassword(body.newPassword)) {
      return badRequest(res, `New password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`);
    }

    const user = await User.findById(req.user._id).select('+password');
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
    if (!(await user.matchPassword(body.currentPassword))) {
      return res.status(401).json({ success: false, error: 'Current password does not match.' });
    }

    user.password = body.newPassword;
    await user.save();
    return res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.MIN_PASSWORD_LENGTH = MIN_PASSWORD_LENGTH;

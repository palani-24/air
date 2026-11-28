const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { integer, boolean, latitude, longitude } = require('../utils/validation');
const { fetchJsonWithTimeout } = require('../utils/http');

const badRequest = (res, error) => res.status(400).json({ success: false, error });
const WELCOME_TITLE = 'Welcome to AirGuard AI';
const DEFAULT_ALERT_PREFERENCES = Object.freeze({
  enabled: true,
  aqiThreshold: 150,
  pm25Threshold: 55
});

/**
 * Evaluates real Open-Meteo readings against the stored user thresholds.
 * Alerts are created only from real measurements and are deduplicated for 24h.
 */
const evaluateThresholdAlerts = async (user, fetcher = fetchJsonWithTimeout) => {
  // .lean() does not apply schema defaults to legacy documents, so supply them.
  const prefs = { ...DEFAULT_ALERT_PREFERENCES, ...(user.alertPreferences || {}) };
  if (!prefs.enabled) return;
  if (!Number.isFinite(user.latitude) || !Number.isFinite(user.longitude)) return;
  const locationKey = `${user.latitude.toFixed(4)},${user.longitude.toFixed(4)}`;

  const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${user.latitude}&longitude=${user.longitude}&current=us_aqi,pm2_5&timezone=auto`;
  const response = await fetcher(url);
  if (!response.ok) return;

  const current = response.data?.current || {};
  const measuredAt = typeof current.time === 'string' ? current.time : null;
  const readings = [
    {
      type: 'aqi_alert',
      pollutant: 'US AQI',
      value: typeof current.us_aqi === 'number' ? current.us_aqi : null,
      threshold: prefs.aqiThreshold
    },
    {
      type: 'pm25_alert',
      pollutant: 'PM2.5',
      value: typeof current.pm2_5 === 'number' ? current.pm2_5 : null,
      threshold: prefs.pm25Threshold
    }
  ];

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  for (const reading of readings) {
    if (reading.value === null || !Number.isFinite(reading.threshold) || reading.value <= reading.threshold) continue;
    const exists = await Notification.exists({
      userId: user._id,
      type: reading.type,
      locationKey,
      threshold: reading.threshold,
      createdAt: { $gte: since }
    });
    if (exists) continue;

    const unit = reading.pollutant === 'PM2.5' ? 'µg/m³' : 'US AQI';
    const timeNote = measuredAt ? ` Measured at ${measuredAt}.` : ' Measurement time was not reported.';
    await Notification.create({
      userId: user._id,
      type: reading.type,
      title: `${reading.pollutant} above your threshold`,
      message: `Latest measurement: ${reading.value} ${unit}; your alert threshold is ${reading.threshold}.${timeNote} Follow local health guidance and limit exposure.`,
      severity: reading.value > reading.threshold * 1.5 ? 'critical' : 'warning',
      aqiValue: reading.type === 'aqi_alert' ? reading.value : undefined,
      pollutant: reading.pollutant,
      threshold: reading.threshold,
      readingValue: reading.value,
      locationKey,
      measuredAt,
      read: false
    });
  }
};

/** Atomic upsert avoids duplicate welcome alerts and keeps the unread count accurate. */
const ensureWelcomeNotification = (userId) => Notification.findOneAndUpdate(
  { userId, type: 'system', title: WELCOME_TITLE },
  {
    $setOnInsert: {
      userId,
      type: 'system',
      title: WELCOME_TITLE,
      message: 'Your environmental protection assistant is ready. Set alert thresholds in Settings to receive real-time smog advisories based on measured air quality.',
      severity: 'info',
      read: false
    }
  },
  { new: true, upsert: true, setDefaultsOnInsert: true }
);

// @route GET /api/notifications
router.get('/', protect, async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).lean();
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

    try {
      await evaluateThresholdAlerts(user);
    } catch (err) {
      console.warn('[Notification threshold check skipped]', err.message);
    }

    // Create/refresh the welcome alert before counting so a new user never sees
    // an unread alert with unreadCount: 0.
    await ensureWelcomeNotification(req.user._id);

    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(30).lean(),
      Notification.countDocuments({ userId: req.user._id, read: false })
    ]);

    return res.json({
      success: true,
      unreadCount,
      notifications,
      userAlertPreferences: user.alertPreferences
    });
  } catch (err) {
    next(err);
  }
});

// @route PUT /api/notifications/:id/read
router.put('/:id/read', protect, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return badRequest(res, 'Invalid notification identifier.');
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { read: true },
      { new: true }
    ).lean();
    if (!notification) return res.status(404).json({ success: false, error: 'Notification not found.' });
    return res.json({ success: true, notification });
  } catch (err) {
    next(err);
  }
});

// @route PUT /api/notifications/read-all
router.put('/read-all', protect, async (req, res, next) => {
  try {
    await Notification.updateMany({ userId: req.user._id, read: false }, { read: true });
    return res.json({ success: true, message: 'All notifications marked as read.' });
  } catch (err) {
    next(err);
  }
});

// @route PUT /api/notifications/preferences
router.put('/preferences', protect, async (req, res, next) => {
  try {
    const body = req.body || {};
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

    if (body.enabled !== undefined) {
      const enabled = boolean(body.enabled);
      if (enabled === null) return badRequest(res, 'enabled must be a boolean.');
      user.alertPreferences.enabled = enabled;
    }
    if (body.emailAlerts !== undefined) {
      const emailAlerts = boolean(body.emailAlerts);
      if (emailAlerts === null) return badRequest(res, 'emailAlerts must be a boolean.');
      if (emailAlerts) return badRequest(res, 'Email digest delivery is not available; use in-app alerts instead.');
      user.alertPreferences.emailAlerts = false;
    }
    for (const field of ['aqiThreshold', 'pm25Threshold']) {
      if (body[field] === undefined) continue;
      const value = integer(body[field], 0, 500);
      if (value === null) return badRequest(res, `${field} must be a whole number between 0 and 500.`);
      user.alertPreferences[field] = value;
    }
    if (body.latitude !== undefined || body.longitude !== undefined) {
      const lat = body.latitude === undefined ? user.latitude : latitude(body.latitude);
      const lon = body.longitude === undefined ? user.longitude : longitude(body.longitude);
      if (lat === null || lon === null) return badRequest(res, 'Invalid latitude or longitude.');
      user.latitude = lat;
      user.longitude = lon;
    }

    await user.save();
    return res.json({ success: true, message: 'Alert preferences updated.', alertPreferences: user.alertPreferences });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.evaluateThresholdAlerts = evaluateThresholdAlerts;

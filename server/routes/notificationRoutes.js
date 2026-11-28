const express = require('express');
const router = express.Router();
const Notification = require('../models/Notification');
const User = require('../models/User');
const { protect } = require('../middleware/auth');

// @route   GET /api/notifications
// @desc    Get notifications for logged in user and generate threshold checks
// @access  Private
router.get('/', protect, async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);

    // Fetch user notifications with lean query optimization
    let notifications = await Notification.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    // If user has zero notifications, seed initial welcome / protection guidance alert
    if (notifications.length === 0) {
      const welcomeAlert = await Notification.create({
        userId: req.user._id,
        type: 'system',
        title: 'Welcome to AirGuard AI',
        message: 'Your personal environmental protection assistant is ready. Set your alert thresholds in Settings to receive real-time smog advisories.',
        severity: 'info',
        read: false
      });
      notifications = [welcomeAlert];
    }

    const unreadCount = notifications.filter(n => !n.read).length;

    res.json({
      success: true,
      unreadCount,
      notifications,
      userAlertPreferences: user.alertPreferences
    });
  } catch (err) {
    next(err);
  }
});

// @route   PUT /api/notifications/:id/read
// @desc    Mark a notification as read
// @access  Private
router.put('/:id/read', protect, async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { read: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ success: false, error: 'Notification not found' });
    }

    res.json({
      success: true,
      notification
    });
  } catch (err) {
    next(err);
  }
});

// @route   PUT /api/notifications/read-all
// @desc    Mark all user notifications as read
// @access  Private
router.put('/read-all', protect, async (req, res, next) => {
  try {
    await Notification.updateMany({ userId: req.user._id, read: false }, { read: true });
    res.json({
      success: true,
      message: 'All notifications marked as read'
    });
  } catch (err) {
    next(err);
  }
});

// @route   PUT /api/notifications/preferences
// @desc    Update alert threshold configuration
// @access  Private
router.put('/preferences', protect, async (req, res, next) => {
  try {
    const { enabled, aqiThreshold, pm25Threshold, emailAlerts } = req.body;

    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    if (enabled !== undefined) user.alertPreferences.enabled = Boolean(enabled);
    if (aqiThreshold !== undefined) user.alertPreferences.aqiThreshold = Math.min(500, Math.max(0, parseInt(aqiThreshold, 10)));
    if (pm25Threshold !== undefined) user.alertPreferences.pm25Threshold = Math.min(500, Math.max(0, parseInt(pm25Threshold, 10)));
    if (emailAlerts !== undefined) user.alertPreferences.emailAlerts = Boolean(emailAlerts);

    await user.save();

    res.json({
      success: true,
      message: 'Notification alert thresholds updated successfully',
      alertPreferences: user.alertPreferences
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

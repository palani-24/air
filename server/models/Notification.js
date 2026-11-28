const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  type: {
    type: String,
    enum: ['aqi_alert', 'pm25_alert', 'daily_summary', 'eco_milestone', 'system'],
    default: 'aqi_alert'
  },
  title: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  severity: {
    type: String,
    enum: ['info', 'warning', 'danger', 'critical'],
    default: 'warning'
  },
  aqiValue: {
    type: Number
  },
  pollutant: {
    type: String
  },
  // Measurement context used for honest 24h deduplication. Alerts are only
  // created from real Open-Meteo readings, never from estimates.
  threshold: {
    type: Number
  },
  readingValue: {
    type: Number
  },
  locationKey: {
    type: String,
    index: true
  },
  measuredAt: {
    type: String
  },
  read: {
    type: Boolean,
    default: false
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  }
});

// High-performance compound index for unread alerts and chronological notification sorting
notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

// One welcome/system alert per title per user. The partial index does not
// constrain measurement alerts, which may have repeated titles over time.
notificationSchema.index(
  { userId: 1, type: 1, title: 1 },
  { unique: true, partialFilterExpression: { type: 'system' } }
);

module.exports = mongoose.model('Notification', notificationSchema);

const mongoose = require('mongoose');

const ecoActivitySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  actionType: {
    type: String,
    required: true,
    enum: [
      'walk',
      'cycle',
      'public_transport',
      'carpool',
      'electric_vehicle',
      'tree_planted',
      'work_from_home',
      'air_filter_maintained'
    ]
  },
  distanceKm: {
    type: Number,
    default: 0,
    min: 0
  },
  baselineEmissionsGrams: {
    type: Number,
    required: true,
    default: 0
  },
  actualEmissionsGrams: {
    type: Number,
    required: true,
    default: 0
  },
  savedEmissionsKg: {
    type: Number,
    required: true,
    default: 0
  },
  ecoScorePoints: {
    type: Number,
    default: 10
  },
  notes: {
    type: String,
    trim: true,
    maxlength: 300
  },
  date: {
    type: Date,
    default: Date.now,
    index: true
  }
}, {
  timestamps: true
});

// High-performance compound index for user timeline and aggregate impact lookups
ecoActivitySchema.index({ userId: 1, date: -1 });

module.exports = mongoose.model('EcoActivity', ecoActivitySchema);

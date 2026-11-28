const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide your full name'],
    trim: true,
    maxlength: [60, 'Name cannot exceed 60 characters']
  },
  email: {
    type: String,
    required: [true, 'Please provide your email address'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [
      /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,10})+$/,
      'Please provide a valid email address'
    ]
  },
  password: {
    type: String,
    required: [true, 'Please provide a password'],
    minlength: [8, 'Password must be at least 8 characters long'],
    maxlength: [128, 'Password cannot exceed 128 characters'],
    select: false
  },
  city: {
    type: String,
    default: 'New Delhi',
    trim: true
  },
  country: {
    type: String,
    default: 'India',
    trim: true
  },
  latitude: {
    type: Number,
    default: 28.6139,
    min: [-90, 'Latitude must be between -90 and 90'],
    max: [90, 'Latitude must be between -90 and 90']
  },
  longitude: {
    type: Number,
    default: 77.2090,
    min: [-180, 'Longitude must be between -180 and 180'],
    max: [180, 'Longitude must be between -180 and 180']
  },
  language: {
    type: String,
    enum: ['en', 'ta'],
    default: 'en'
  },
  lifestyle: {
    type: String,
    enum: ['Sedentary', 'Active', 'Outdoor Worker', 'Student', 'Remote Worker'],
    default: 'Active'
  },
  familySize: {
    type: Number,
    default: 4,
    min: [1, 'Family size must be at least 1'],
    max: [30, 'Family size cannot exceed 30']
  },
  theme: {
    type: String,
    enum: ['light', 'dark', 'eco-navy'],
    default: 'light'
  },
  // Incremented on logout and password change so previously issued JWTs stop
  // being accepted even before their natural expiry.
  tokenVersion: {
    type: Number,
    default: 0,
    min: 0
  },
  alertPreferences: {
    enabled: {
      type: Boolean,
      default: true
    },
    aqiThreshold: {
      type: Number,
      default: 150,
      min: 0,
      max: 500
    },
    pm25Threshold: {
      type: Number,
      default: 55,
      min: 0,
      max: 500
    },
    emailAlerts: {
      type: Boolean,
      default: false
    }
  }
}, {
  timestamps: true
});

// Encrypt password before saving
userSchema.pre('save', async function() {
  if (!this.isModified('password')) {
    return;
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare user entered password with hashed password in database
userSchema.methods.matchPassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);

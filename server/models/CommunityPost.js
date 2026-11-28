const mongoose = require('mongoose');

const communityPostSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  authorName: {
    type: String,
    required: true,
    trim: true
  },
  authorCity: {
    type: String,
    default: 'Global'
  },
  category: {
    type: String,
    enum: ['Clean Air Tip', 'Smog Alert', 'Transit Habit', 'Indoor Care', 'Community Action'],
    default: 'Clean Air Tip'
  },
  title: {
    type: String,
    required: [true, 'Please provide a post title'],
    trim: true,
    maxlength: [120, 'Title cannot exceed 120 characters']
  },
  content: {
    type: String,
    required: [true, 'Please provide post content'],
    trim: true,
    maxlength: [1200, 'Content cannot exceed 1200 characters']
  },
  likes: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  likesCount: {
    type: Number,
    default: 0
  },
  isModerated: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

// High-performance compound indexes for rapid feed queries and category filters
communityPostSchema.index({ isModerated: 1, createdAt: -1 });
communityPostSchema.index({ category: 1, createdAt: -1 });

module.exports = mongoose.model('CommunityPost', communityPostSchema);

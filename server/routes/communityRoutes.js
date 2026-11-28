const express = require('express');
const router = express.Router();
const CommunityPost = require('../models/CommunityPost');
const EcoActivity = require('../models/EcoActivity');
const User = require('../models/User');
const { protect } = require('../middleware/auth');

/**
 * Content moderation filter for community peer posts.
 * Rejects spam, hate speech, and commercial advertisements.
 * @param {string} text - User submitted content
 * @returns {boolean} True if content satisfies community guidelines
 */
const passesModeration = (text) => {
  if (!text) return false;
  const lower = text.toLowerCase();
  for (const term of BANNED_TERMS) {
    if (lower.includes(term)) return false;
  }
  return true;
};

// Seedable predefined active community challenges
const COMMUNITY_CHALLENGES = [
  {
    id: 'car_free_week',
    title: '7-Day Car-Free Commute Challenge',
    category: 'Mobility',
    description: 'Commit to walking, cycling, or public transit for 7 consecutive commute trips.',
    goal: '7 trips logged',
    targetKgSaved: 12.0,
    participantsCount: 342,
    badge: 'Transit Champion'
  },
  {
    id: 'indoor_smog_shield',
    title: 'Indoor Smog Shield Challenge',
    category: 'Home Health',
    description: 'Inspect window seals, run HEPA filtration on high during evening inversion, and avoid burning incense.',
    goal: '5 home checklists verified',
    targetKgSaved: 3.5,
    participantsCount: 518,
    badge: 'Clean Hearth'
  },
  {
    id: 'neighborhood_tree_care',
    title: 'Urban Canopy & Green Buffer',
    category: 'Nature',
    description: 'Plant or adopt a dust-trapping urban plant (e.g. Ficus, Snake Plant, Neem, Peepal).',
    goal: '1 tree or 3 indoor air purifying plants',
    targetKgSaved: 21.7,
    participantsCount: 189,
    badge: 'Green Guardian'
  }
];

// @route   GET /api/community/posts
// @desc    Get recent community posts
// @access  Public
router.get('/posts', async (req, res, next) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const posts = await CommunityPost.find({ isModerated: true })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const total = await CommunityPost.countDocuments({ isModerated: true });

    res.json({
      success: true,
      total,
      page,
      pages: Math.ceil(total / limit),
      posts
    });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/community/posts
// @desc    Create a new community post
// @access  Private
router.post('/posts', protect, async (req, res, next) => {
  try {
    const { title, content, category } = req.body;

    if (!title || title.trim().length < 3) {
      return res.status(400).json({
        success: false,
        error: 'Post title must be at least 3 characters long'
      });
    }

    if (!content || content.trim().length < 10) {
      return res.status(400).json({
        success: false,
        error: 'Post content must be at least 10 characters long'
      });
    }

    if (!passesModeration(title) || !passesModeration(content)) {
      return res.status(400).json({
        success: false,
        error: 'Your submission contains language that violates community safety guidelines.'
      });
    }

    const post = await CommunityPost.create({
      userId: req.user._id,
      authorName: req.user.name,
      authorCity: req.user.city || 'Global',
      category: category || 'Clean Air Tip',
      title: title.trim(),
      content: content.trim(),
      isModerated: true
    });

    res.status(201).json({
      success: true,
      message: 'Community post published successfully!',
      post
    });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/community/posts/:id/like
// @desc    Toggle like on a post
// @access  Private
router.post('/posts/:id/like', protect, async (req, res, next) => {
  try {
    const post = await CommunityPost.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ success: false, error: 'Post not found' });
    }

    const userIdStr = req.user._id.toString();
    const alreadyLikedIndex = post.likes.findIndex(id => id.toString() === userIdStr);

    let liked = false;
    if (alreadyLikedIndex !== -1) {
      post.likes.splice(alreadyLikedIndex, 1);
      liked = false;
    } else {
      post.likes.push(req.user._id);
      liked = true;
    }

    post.likesCount = post.likes.length;
    await post.save();

    res.json({
      success: true,
      liked,
      likesCount: post.likesCount
    });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/community/challenges
// @desc    Get active environmental challenges
// @access  Public
router.get('/challenges', (req, res) => {
  res.json({
    success: true,
    challenges: COMMUNITY_CHALLENGES
  });
});

// @route   GET /api/community/leaderboard
// @desc    Get top users by eco score and CO2 avoided
// @access  Public
router.get('/leaderboard', async (req, res, next) => {
  try {
    const topAgg = await EcoActivity.aggregate([
      {
        $group: {
          _id: '$userId',
          totalSavedKg: { $sum: '$savedEmissionsKg' },
          totalPoints: { $sum: '$ecoScorePoints' },
          actionsCount: { $sum: 1 }
        }
      },
      { $sort: { totalPoints: -1 } },
      { $limit: 10 }
    ]);

    const userIds = topAgg.map(a => a._id);
    const users = await User.find({ _id: { $in: userIds } }).select('name city country').lean();
    const userMap = {};
    users.forEach(u => {
      userMap[u._id.toString()] = u;
    });

    const leaderboard = topAgg.map((item, index) => {
      const u = userMap[item._id.toString()] || { name: 'Anonymous Champion', city: 'Global' };
      return {
        rank: index + 1,
        name: u.name,
        city: u.city || 'Global',
        totalPoints: item.totalPoints,
        totalSavedCo2Kg: parseFloat(item.totalSavedKg.toFixed(2)),
        actionsCount: item.actionsCount
      };
    });

    res.json({
      success: true,
      leaderboard
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

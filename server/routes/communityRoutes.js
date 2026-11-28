const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const CommunityPost = require('../models/CommunityPost');
const EcoActivity = require('../models/EcoActivity');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { cleanString, integer } = require('../utils/validation');

// Short, high-signal moderation list. Word boundaries avoid blocking innocent words.
const BANNED_TERMS = Object.freeze([
  'spam', 'scam', 'buy now', 'click here', 'hate speech', 'kill yourself', 'terrorist'
]);

const CATEGORIES = Object.freeze([
  'Clean Air Tip', 'Smog Alert', 'Transit Habit', 'Indoor Care', 'Community Action'
]);

const MODERATION_PATTERNS = BANNED_TERMS.map((term) => {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
});

const passesModeration = (text) => {
  if (typeof text !== 'string') return false;
  return !MODERATION_PATTERNS.some((pattern) => pattern.test(text));
};

// Educational challenges. No participant counts are invented: engagement is
// intentionally reported as zero until participation tracking is implemented.
const COMMUNITY_CHALLENGES = Object.freeze([
  {
    id: 'car_free_week',
    title: '7-Day Car-Free Commute Challenge',
    category: 'Mobility',
    description: 'Walk, cycle or use public transit for seven consecutive commute trips.',
    goal: '7 trips logged',
    targetKgSaved: 12.0,
    participantsCount: 0,
    badge: 'Transit Champion'
  },
  {
    id: 'indoor_smog_shield',
    title: 'Indoor Smog Shield Challenge',
    category: 'Home Health',
    description: 'Check window seals, run HEPA filtration during evening inversion, and avoid indoor combustion.',
    goal: '5 home checklists verified',
    targetKgSaved: 3.5,
    participantsCount: 0,
    badge: 'Clean Hearth'
  },
  {
    id: 'neighborhood_tree_care',
    title: 'Urban Canopy & Green Buffer',
    category: 'Nature',
    description: 'Plant or adopt a dust-trapping urban plant and record its ongoing care.',
    goal: '1 tree or 3 indoor plants',
    targetKgSaved: 21.7,
    participantsCount: 0,
    badge: 'Green Guardian'
  }
]);

const badRequest = (res, error) => res.status(400).json({ success: false, error });

// @route GET /api/community/posts
router.get('/posts', async (req, res, next) => {
  try {
    const page = integer(req.query.page, 1, 10000) ?? 1;
    const limit = integer(req.query.limit, 1, 50) ?? 20;
    const skip = (page - 1) * limit;

    const [posts, total] = await Promise.all([
      CommunityPost.find({ isModerated: true })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CommunityPost.countDocuments({ isModerated: true })
    ]);

    return res.json({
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

// @route POST /api/community/posts
router.post('/posts', protect, async (req, res, next) => {
  try {
    const body = req.body || {};
    const title = cleanString(body.title, 120);
    const content = cleanString(body.content, 1200);

    if (!title || title.length < 3) return badRequest(res, 'Post title must be at least 3 characters long.');
    if (!content || content.length < 10) return badRequest(res, 'Post content must be at least 10 characters long.');
    if (!passesModeration(title) || !passesModeration(content)) {
      return badRequest(res, 'Your submission contains language that violates community safety guidelines.');
    }

    const category = CATEGORIES.includes(body.category) ? body.category : 'Clean Air Tip';
    const post = await CommunityPost.create({
      userId: req.user._id,
      authorName: req.user.name,
      authorCity: req.user.city || 'Global',
      category,
      title,
      content,
      isModerated: true
    });

    return res.status(201).json({ success: true, message: 'Community post published successfully.', post });
  } catch (err) {
    next(err);
  }
});

// @route POST /api/community/posts/:id/like
router.post('/posts/:id/like', protect, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return badRequest(res, 'Invalid post identifier.');

    const userId = req.user._id;
    const post = await CommunityPost.findByIdAndUpdate(req.params.id, [
      {
        $set: {
          likes: {
            $cond: [
              { $in: [userId, { $ifNull: ['$likes', []] }] },
              { $filter: { input: { $ifNull: ['$likes', []] }, as: 'id', cond: { $ne: ['$$id', userId] } } },
              { $concatArrays: [{ $ifNull: ['$likes', []] }, [userId]] }
            ]
          }
        }
      },
      { $set: { likesCount: { $size: '$likes' } } }
    ], { new: true }).lean();

    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });
    const liked = post.likes.some((id) => id.toString() === userId.toString());
    return res.json({ success: true, liked, likesCount: post.likesCount });
  } catch (err) {
    next(err);
  }
});

// @route GET /api/community/challenges
router.get('/challenges', (_req, res) => res.json({ success: true, challenges: COMMUNITY_CHALLENGES }));

// @route GET /api/community/leaderboard
router.get('/leaderboard', async (_req, res, next) => {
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
      { $sort: { totalPoints: -1, actionsCount: -1 } },
      { $limit: 10 }
    ]);

    const users = await User.find({ _id: { $in: topAgg.map((a) => a._id) } })
      .select('name city country')
      .lean();
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const leaderboard = topAgg.map((item, index) => {
      const user = userMap.get(item._id.toString()) || { name: 'Anonymous Champion', city: 'Global' };
      return {
        rank: index + 1,
        name: user.name,
        city: user.city || 'Global',
        totalPoints: item.totalPoints,
        totalSavedCo2Kg: Number((item.totalSavedKg || 0).toFixed(2)),
        actionsCount: item.actionsCount
      };
    });

    return res.json({ success: true, leaderboard });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.passesModeration = passesModeration;
module.exports.BANNED_TERMS = BANNED_TERMS;

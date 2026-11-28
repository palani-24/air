const express = require('express');
const router = express.Router();
const EcoActivity = require('../models/EcoActivity');
const { protect } = require('../middleware/auth');
const { cleanString, finiteNumber, integer } = require('../utils/validation');
const {
  EMISSION_FACTORS,
  VALID_ACTIONS,
  calculateEcoImpact,
  compareTravel
} = require('../utils/eco');

const badRequest = (res, error) => res.status(400).json({ success: false, error });

const DISCLAIMER = 'Operational CO2e estimates use published average passenger-transport factors (DEFRA/IPCC). Values are estimates, not verified carbon offsets.';

// @route POST /api/eco/activity
router.post('/activity', protect, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!VALID_ACTIONS.includes(body.actionType)) {
      return badRequest(res, `Action type must be one of: ${VALID_ACTIONS.join(', ')}.`);
    }

    const distanceKm = body.distanceKm === undefined ? 0 : finiteNumber(body.distanceKm, 0, 50000);
    if (distanceKm === null) return badRequest(res, 'Distance must be a number between 0 and 50,000 km.');
    if (body.notes !== undefined && (typeof body.notes !== 'string' || body.notes.length > 300)) {
      return badRequest(res, 'Notes must be a string of at most 300 characters.');
    }

    const impact = calculateEcoImpact(body.actionType, distanceKm);
    const activity = await EcoActivity.create({
      userId: req.user._id,
      actionType: body.actionType,
      distanceKm: impact.distanceKm,
      baselineEmissionsGrams: impact.baselineEmissionsGrams,
      actualEmissionsGrams: impact.actualEmissionsGrams,
      savedEmissionsKg: impact.savedEmissionsKg,
      ecoScorePoints: impact.points,
      notes: body.notes ? body.notes.trim() : impact.description,
      date: new Date()
    });

    return res.status(201).json({
      success: true,
      message: 'Eco activity recorded successfully.',
      activity,
      impactBreakdown: {
        baselineVehicleFactor: `${EMISSION_FACTORS.baseline_petrol_car} g CO2/km (single-occupancy petrol car)`,
        modeFactor: `${EMISSION_FACTORS[body.actionType]} g CO2/km`,
        savedKg: impact.savedEmissionsKg,
        pointsAwarded: impact.points,
        estimateNote: impact.estimateNote,
        disclaimer: DISCLAIMER
      }
    });
  } catch (err) {
    next(err);
  }
});

// @route GET /api/eco/history
router.get('/history', protect, async (req, res, next) => {
  try {
    const limit = integer(req.query.limit, 1, 100) ?? 50;
    const activities = await EcoActivity.find({ userId: req.user._id })
      .select('actionType distanceKm savedEmissionsKg ecoScorePoints notes date')
      .sort({ date: -1 })
      .limit(limit)
      .lean();

    return res.json({ success: true, count: activities.length, activities });
  } catch (err) {
    next(err);
  }
});

// @route GET /api/eco/summary
router.get('/summary', protect, async (req, res, next) => {
  try {
    const now = new Date();
    const last7Days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(now);
      date.setUTCDate(date.getUTCDate() - (6 - index));
      return date.toISOString().slice(0, 10);
    });
    const weekStart = new Date(`${last7Days[0]}T00:00:00.000Z`);
    const dailyBreakdown = Object.fromEntries(last7Days.map((day) => [day, { savedKg: 0, points: 0, count: 0 }]));

    // Aggregate every activity so totals are never silently truncated.
    const [totals, modeRows, dailyRows] = await Promise.all([
      EcoActivity.aggregate([
        { $match: { userId: req.user._id } },
        {
          $group: {
            _id: null,
            totalSavedKg: { $sum: { $ifNull: ['$savedEmissionsKg', 0] } },
            totalScore: { $sum: { $ifNull: ['$ecoScorePoints', 0] } },
            totalDistanceKm: { $sum: { $ifNull: ['$distanceKm', 0] } },
            totalActivities: { $sum: 1 }
          }
        }
      ]),
      EcoActivity.aggregate([
        { $match: { userId: req.user._id } },
        { $group: { _id: '$actionType', count: { $sum: 1 } } }
      ]),
      EcoActivity.aggregate([
        { $match: { userId: req.user._id, date: { $gte: weekStart } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: 'UTC' } },
            savedKg: { $sum: { $ifNull: ['$savedEmissionsKg', 0] } },
            points: { $sum: { $ifNull: ['$ecoScorePoints', 0] } },
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    const total = totals[0] || {};
    const totalSavedKg = Number(total.totalSavedKg) || 0;
    const totalScore = Number(total.totalScore) || 0;
    const totalDistanceKm = Number(total.totalDistanceKm) || 0;
    const modeCounts = Object.fromEntries(modeRows.map((row) => [row._id || 'unknown', row.count]));

    for (const row of dailyRows) {
      if (!dailyBreakdown[row._id]) continue;
      dailyBreakdown[row._id].savedKg = Number(row.savedKg) || 0;
      dailyBreakdown[row._id].points = Number(row.points) || 0;
      dailyBreakdown[row._id].count = Number(row.count) || 0;
    }

    return res.json({
      success: true,
      summary: {
        totalSavedCo2Kg: Number(totalSavedKg.toFixed(2)),
        totalEcoScore: totalScore,
        totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
        totalActivitiesLogged: Number(total.totalActivities) || 0,
        modeCounts,
        weeklyChart: {
          labels: last7Days.map((dateStr) => dateStr.slice(5).replace('-', '/')),
          dates: last7Days,
          savingsKg: last7Days.map((day) => Number(dailyBreakdown[day].savedKg.toFixed(2))),
          points: last7Days.map((day) => dailyBreakdown[day].points)
        },
        assumptions: {
          baselinePetrolCarGramsPerKm: EMISSION_FACTORS.baseline_petrol_car,
          publicTransitGramsPerKm: EMISSION_FACTORS.public_transport,
          carpoolGramsPerKm: EMISSION_FACTORS.carpool,
          evGramsPerKm: EMISSION_FACTORS.electric_vehicle,
          transparencyStatement: DISCLAIMER
        }
      }
    });
  } catch (err) {
    next(err);
  }
});

// @route POST /api/eco/compare (public calculator, no personal data stored)
router.post('/compare', (req, res) => {
  const body = req.body || {};
  const distanceKm = body.distanceKm === undefined ? 10 : finiteNumber(body.distanceKm, 0, 50000);
  if (distanceKm === null) return badRequest(res, 'Distance must be a number between 0 and 50,000 km.');

  const from = cleanString(body.startLocation, 80) || 'Origin';
  const to = cleanString(body.destination, 80) || 'Destination';
  const result = compareTravel(distanceKm);

  return res.json({
    success: true,
    trip: { from, to, distanceKm: result.distanceKm },
    baseline: {
      name: 'Single-Occupancy Petrol Car',
      factor: `${EMISSION_FACTORS.baseline_petrol_car} g CO2/km`,
      totalEmissionsKg: result.baselineEmissionsKg
    },
    comparisons: result.comparisons,
    disclaimer: DISCLAIMER
  });
});

module.exports = router;

const express = require('express');
const router = express.Router();
const EcoActivity = require('../models/EcoActivity');
const { protect } = require('../middleware/auth');

// Emission factor benchmarks (DEFRA / IPCC / EPA standards in grams CO2 equivalent per passenger-km)
const EMISSION_FACTORS = {
  baseline_petrol_car: 170, // Average single-occupancy ICE vehicle: 170g CO2/km
  walk: 0,
  cycle: 0,
  public_transport: 35, // Average passenger-km (bus / electric subway blend)
  carpool: 57,          // 3-person carpooling average
  electric_vehicle: 45, // Grid-average EV lifecycle emissions
  tree_planted: 0,      // Point credit: 21.77 kg/year
  work_from_home: 0,    // Standard avoided 15km round-trip = 2.55 kg
  air_filter_maintained: 0
};

/**
 * Calculates operational carbon emissions, avoided tailpipe CO2, and eco reward points.
 * Benchmarked strictly against standard DEFRA / IPCC 170g CO2/km baseline ICE vehicle.
 * @param {string} actionType - Sustainable transit or environmental mitigation habit
 * @param {number|string} distanceKm - Travel distance in kilometers
 * @returns {object} Quantified emissions metrics and points
 */
const calculateEcoImpact = (actionType, distanceKm) => {
  const dist = Math.max(0, parseFloat(distanceKm) || 0);
  const baselineGramsPerKm = EMISSION_FACTORS.baseline_petrol_car;

  if (actionType === 'tree_planted') {
    return {
      distanceKm: 0,
      baselineEmissionsGrams: 0,
      actualEmissionsGrams: 0,
      savedEmissionsKg: 21.77, // Annual sequestration estimation
      points: 50,
      description: 'Planted a sapling (~21.77 kg CO2 annual absorption capacity)'
    };
  }

  if (actionType === 'work_from_home') {
    const avoidedDist = 15; // Benchmark standard urban round-trip commute
    const savedKg = (avoidedDist * baselineGramsPerKm) / 1000;
    return {
      distanceKm: avoidedDist,
      baselineEmissionsGrams: avoidedDist * baselineGramsPerKm,
      actualEmissionsGrams: 0,
      savedEmissionsKg: parseFloat(savedKg.toFixed(2)),
      points: 30,
      description: 'Telecommuting (avoided estimated 15 km vehicle commute)'
    };
  }

  if (actionType === 'air_filter_maintained') {
    return {
      distanceKm: 0,
      baselineEmissionsGrams: 0,
      actualEmissionsGrams: 0,
      savedEmissionsKg: 0.5,
      points: 15,
      description: 'Maintained and cleaned HEPA filter for energy-efficient airflow'
    };
  }

  const factor = EMISSION_FACTORS[actionType] !== undefined ? EMISSION_FACTORS[actionType] : baselineGramsPerKm;
  const baselineGrams = dist * baselineGramsPerKm;
  const actualGrams = dist * factor;
  const savedGrams = Math.max(0, baselineGrams - actualGrams);
  const savedKg = parseFloat((savedGrams / 1000).toFixed(3));

  let points = Math.round(savedKg * 10) + 5;
  if (actionType === 'walk' || actionType === 'cycle') {
    points += 5; // Bonus for active zero-emission mobility
  }

  return {
    distanceKm: dist,
    baselineEmissionsGrams: Math.round(baselineGrams),
    actualEmissionsGrams: Math.round(actualGrams),
    savedEmissionsKg: savedKg,
    points,
    description: `${actionType.replace('_', ' ')} for ${dist} km`
  };
};

// @route   POST /api/eco/activity
// @desc    Log a sustainable transit or environmental action
// @access  Private
router.post('/activity', protect, async (req, res, next) => {
  try {
    const { actionType, distanceKm, notes } = req.body;

    if (!actionType) {
      return res.status(400).json({
        success: false,
        error: 'Please specify an action type (walk, cycle, public_transport, carpool, electric_vehicle, tree_planted, work_from_home)'
      });
    }

    const impact = calculateEcoImpact(actionType, distanceKm);

    const activity = await EcoActivity.create({
      userId: req.user._id,
      actionType,
      distanceKm: impact.distanceKm,
      baselineEmissionsGrams: impact.baselineEmissionsGrams,
      actualEmissionsGrams: impact.actualEmissionsGrams,
      savedEmissionsKg: impact.savedEmissionsKg,
      ecoScorePoints: impact.points,
      notes: notes ? notes.trim() : impact.description,
      date: new Date()
    });

    res.status(201).json({
      success: true,
      message: 'Eco activity recorded successfully!',
      activity,
      impactBreakdown: {
        baselineVehicleFactor: `${EMISSION_FACTORS.baseline_petrol_car} g CO2/km (Single-occupant petrol car)`,
        modeFactor: `${EMISSION_FACTORS[actionType] || 0} g CO2/km`,
        savedKg: impact.savedEmissionsKg,
        pointsAwarded: impact.points,
        disclaimer: 'Calculated using standard IPCC/DEFRA mobility emission factors. Figures represent estimated avoided operational tailpipe emissions against a standard ICE passenger vehicle.'
      }
    });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/eco/history
// @desc    Retrieve logged activity history for current user
// @access  Private
router.get('/history', protect, async (req, res, next) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 50;
    const activities = await EcoActivity.find({ userId: req.user._id })
      .sort({ date: -1 })
      .limit(limit)
      .lean();

    res.json({
      success: true,
      count: activities.length,
      activities
    });
  } catch (err) {
    next(err);
  }
});

// @route   GET /api/eco/summary
// @desc    Get aggregate eco score, CO2 avoided, weekly/monthly progress
// @access  Private
router.get('/summary', protect, async (req, res, next) => {
  try {
    const activities = await EcoActivity.find({ userId: req.user._id }).lean();

    let totalSavedKg = 0;
    let totalScore = 0;
    let totalDistanceKm = 0;
    const modeCounts = {};

    // Grouping by date for trends
    const now = new Date();
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      last7Days.push(d.toISOString().slice(0, 10));
    }

    const dailyBreakdown = {};
    last7Days.forEach(day => {
      dailyBreakdown[day] = { savedKg: 0, points: 0, count: 0 };
    });

    activities.forEach(act => {
      totalSavedKg += act.savedEmissionsKg || 0;
      totalScore += act.ecoScorePoints || 0;
      totalDistanceKm += act.distanceKm || 0;

      modeCounts[act.actionType] = (modeCounts[act.actionType] || 0) + 1;

      const actDate = act.date ? new Date(act.date).toISOString().slice(0, 10) : null;
      if (actDate && dailyBreakdown[actDate]) {
        dailyBreakdown[actDate].savedKg += act.savedEmissionsKg || 0;
        dailyBreakdown[actDate].points += act.ecoScorePoints || 0;
        dailyBreakdown[actDate].count += 1;
      }
    });

    // Format weekly chart arrays
    const weeklyLabels = last7Days.map(dateStr => {
      const parts = dateStr.split('-');
      return `${parts[1]}/${parts[2]}`;
    });
    const weeklySavings = last7Days.map(d => parseFloat(dailyBreakdown[d].savedKg.toFixed(2)));
    const weeklyPoints = last7Days.map(d => dailyBreakdown[d].points);

    res.json({
      success: true,
      summary: {
        totalSavedCo2Kg: parseFloat(totalSavedKg.toFixed(2)),
        totalEcoScore: totalScore,
        totalDistanceKm: parseFloat(totalDistanceKm.toFixed(1)),
        totalActivitiesLogged: activities.length,
        modeCounts,
        weeklyChart: {
          labels: weeklyLabels,
          dates: last7Days,
          savingsKg: weeklySavings,
          points: weeklyPoints
        },
        assumptions: {
          baselinePetrolCarGramsPerKm: EMISSION_FACTORS.baseline_petrol_car,
          publicTransitGramsPerKm: EMISSION_FACTORS.public_transport,
          carpoolGramsPerKm: EMISSION_FACTORS.carpool,
          evGramsPerKm: EMISSION_FACTORS.electric_vehicle,
          transparencyStatement: 'All CO2 calculations rely on established lifecycle/tailpipe emission benchmarks (IPCC/DEFRA). AirGuard AI does not claim verified legal carbon offset credits.'
        }
      }
    });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/eco/compare
// @desc    Public endpoint to calculate travel emissions comparison without requiring login
// @access  Public
router.post('/compare', (req, res) => {
  const { startLocation, destination, distanceKm = 10, mode = 'public_transport' } = req.body;
  const dist = parseFloat(distanceKm) || 10;

  const modes = [
    { id: 'baseline_petrol_car', name: 'Standard Petrol Car (Single Driver)', factor: 170, color: '#ef4444' },
    { id: 'carpool', name: 'Carpooling (3 People)', factor: 57, color: '#f59e0b' },
    { id: 'electric_vehicle', name: 'Electric Vehicle (Grid avg)', factor: 45, color: '#3b82f6' },
    { id: 'public_transport', name: 'Metro / City Bus', factor: 35, color: '#10b981' },
    { id: 'cycle', name: 'Bicycle / E-bike', factor: 0, color: '#059669' },
    { id: 'walk', name: 'Walking', factor: 0, color: '#047857' }
  ];

  const baselineEmissionsKg = parseFloat(((dist * 170) / 1000).toFixed(2));

  const comparisons = modes.map(m => {
    const emissionsKg = parseFloat(((dist * m.factor) / 1000).toFixed(2));
    const savedVsBaselineKg = parseFloat(Math.max(0, baselineEmissionsKg - emissionsKg).toFixed(2));
    const percentReduction = Math.round(((170 - m.factor) / 170) * 100);

    return {
      modeId: m.id,
      name: m.name,
      factorGramsPerKm: m.factor,
      emissionsKg,
      savedVsBaselineKg,
      percentReduction,
      color: m.color
    };
  });

  res.json({
    success: true,
    trip: {
      from: startLocation || 'Origin',
      to: destination || 'Destination',
      distanceKm: dist
    },
    baseline: {
      name: 'Single-Occupancy Petrol Car',
      factor: '170 g CO2/km',
      totalEmissionsKg: baselineEmissionsKg
    },
    comparisons,
    disclaimer: 'Calculated using standard DEFRA passenger transport emission factors. Actual emissions vary based on vehicle efficiency, traffic congestion, and local electrical grid carbon intensity.'
  });
});

module.exports = router;

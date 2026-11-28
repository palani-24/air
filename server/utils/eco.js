/**
 * Transparent emission-factor calculations.
 *
 * Method: operational CO2e per passenger-kilometre, benchmarked against a
 * single-occupancy petrol car (170 g CO2/km, DEFRA passenger transport factors).
 * Non-travel actions never claim measured CO2 savings; where an estimate is
 * displayed it is reported in a separate, explicitly-labelled field.
 */

const EMISSION_FACTORS = Object.freeze({
  baseline_petrol_car: 170,
  walk: 0,
  cycle: 0,
  public_transport: 35,
  carpool: 57,
  electric_vehicle: 45,
  tree_planted: 0,
  work_from_home: 0,
  air_filter_maintained: 0
});

const VALID_ACTIONS = Object.keys(EMISSION_FACTORS).filter((key) => key !== 'baseline_petrol_car');

const TRAVEL_MODES = Object.freeze([
  { id: 'baseline_petrol_car', name: 'Standard Petrol Car (Single Driver)', factor: EMISSION_FACTORS.baseline_petrol_car, color: '#ef4444' },
  { id: 'carpool', name: 'Carpooling (3 People)', factor: EMISSION_FACTORS.carpool, color: '#f59e0b' },
  { id: 'electric_vehicle', name: 'Electric Vehicle (Grid average)', factor: EMISSION_FACTORS.electric_vehicle, color: '#3b82f6' },
  { id: 'public_transport', name: 'Metro / City Bus', factor: EMISSION_FACTORS.public_transport, color: '#10b981' },
  { id: 'cycle', name: 'Bicycle / E-bike', factor: EMISSION_FACTORS.cycle, color: '#059669' },
  { id: 'walk', name: 'Walking', factor: EMISSION_FACTORS.walk, color: '#047857' }
]);

const ANNUAL_TREE_SEQUESTRATION_ESTIMATE_KG = 21.77;

const describeAction = (actionType) => actionType.replaceAll('_', ' ');

const calculateEcoImpact = (actionType, distanceKm) => {
  if (!VALID_ACTIONS.includes(actionType)) return null;

  const distance = Math.max(0, Number(distanceKm) || 0);
  const baselineFactor = EMISSION_FACTORS.baseline_petrol_car;

  if (actionType === 'tree_planted') {
    return {
      distanceKm: 0,
      baselineEmissionsGrams: 0,
      actualEmissionsGrams: 0,
      savedEmissionsKg: 0,
      annualSequestrationEstimateKg: ANNUAL_TREE_SEQUESTRATION_ESTIMATE_KG,
      points: 50,
      description: 'Tree planted or adopted (annual sequestration estimate shown separately, not an avoided-emission measurement)',
      estimateNote: 'Tree sequestration varies by species, age, climate and survival. No CO2 saving is credited at planting time.'
    };
  }

  if (actionType === 'work_from_home') {
    // No commute distance means no defensible saving can be claimed.
    const avoidedDistance = distance > 0 ? distance : 0;
    const savedKg = (avoidedDistance * baselineFactor) / 1000;
    return {
      distanceKm: avoidedDistance,
      baselineEmissionsGrams: Math.round(avoidedDistance * baselineFactor),
      actualEmissionsGrams: 0,
      savedEmissionsKg: Number(savedKg.toFixed(3)),
      points: avoidedDistance > 0 ? 30 : 10,
      description: avoidedDistance > 0
        ? `Work from home (avoided ${avoidedDistance} km commute)`
        : 'Work from home (commute distance not supplied; no CO2 saving claimed)',
      estimateNote: 'Saving assumes the stated distance would otherwise have been driven alone in a petrol car.'
    };
  }

  if (actionType === 'air_filter_maintained') {
    return {
      distanceKm: 0,
      baselineEmissionsGrams: 0,
      actualEmissionsGrams: 0,
      savedEmissionsKg: 0,
      points: 15,
      description: 'HEPA filter inspected and maintained',
      estimateNote: 'Filter maintenance improves indoor air quality; energy effects are not quantified here.'
    };
  }

  const factor = EMISSION_FACTORS[actionType];
  const baselineGrams = distance * baselineFactor;
  const actualGrams = distance * factor;
  const savedKg = Math.max(0, baselineGrams - actualGrams) / 1000;
  const points = Math.round(savedKg * 10) + 5 + (actionType === 'walk' || actionType === 'cycle' ? 5 : 0);

  return {
    distanceKm: distance,
    baselineEmissionsGrams: Math.round(baselineGrams),
    actualEmissionsGrams: Math.round(actualGrams),
    savedEmissionsKg: Number(savedKg.toFixed(3)),
    points,
    description: `${describeAction(actionType)} for ${distance} km`,
    estimateNote: 'Operational CO2e estimate using average passenger transport factors; actual emissions vary.'
  };
};

const compareTravel = (distanceKm) => {
  const distance = Math.max(0, Number(distanceKm) || 0);
  const baselineEmissionsKg = (distance * EMISSION_FACTORS.baseline_petrol_car) / 1000;
  const comparisons = TRAVEL_MODES.map((mode) => {
    const emissionsKg = (distance * mode.factor) / 1000;
    return {
      modeId: mode.id,
      name: mode.name,
      factorGramsPerKm: mode.factor,
      emissionsKg: Number(emissionsKg.toFixed(2)),
      savedVsBaselineKg: Number(Math.max(0, baselineEmissionsKg - emissionsKg).toFixed(2)),
      percentReduction: Math.round(((EMISSION_FACTORS.baseline_petrol_car - mode.factor) / EMISSION_FACTORS.baseline_petrol_car) * 100),
      color: mode.color
    };
  });

  return {
    distanceKm: distance,
    baselineEmissionsKg: Number(baselineEmissionsKg.toFixed(2)),
    comparisons
  };
};

module.exports = {
  EMISSION_FACTORS,
  VALID_ACTIONS,
  TRAVEL_MODES,
  ANNUAL_TREE_SEQUESTRATION_ESTIMATE_KG,
  calculateEcoImpact,
  compareTravel
};

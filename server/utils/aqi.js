/**
 * US EPA AQI category mapping and pollutant reference metadata.
 * Values are derived from published EPA/WHO guidance; no measured values live here.
 */

const getAqiCategory = (aqi) => {
  const num = typeof aqi === 'number' && Number.isFinite(aqi) ? Math.round(aqi) : null;

  if (num === null || num < 0) {
    return {
      category: 'Data Unavailable',
      color: '#94a3b8',
      level: 'unknown',
      badgeClass: 'badge-secondary',
      healthImplications: 'No validated US AQI reading is available for this location.',
      cautionaryStatement: 'Check individual pollutant concentrations or retry with another location.'
    };
  }
  if (num > 500) {
    return {
      category: 'Hazardous',
      color: '#7f1d1d',
      level: 'hazardous',
      badgeClass: 'badge-hazardous',
      healthImplications: 'The reported US AQI exceeds the standard 0-500 scale; conditions are hazardous.',
      cautionaryStatement: 'Avoid all outdoor exertion and remain in a sealed, filtered indoor environment. Follow local emergency guidance.'
    };
  }
  if (num <= 50) {
    return {
      category: 'Good',
      color: '#10b981',
      level: 'good',
      badgeClass: 'badge-good',
      healthImplications: 'Air quality is satisfactory and air pollution poses little or no risk.',
      cautionaryStatement: 'A suitable day for outdoor activity and ventilation.'
    };
  }
  if (num <= 100) {
    return {
      category: 'Moderate',
      color: '#eab308',
      level: 'moderate',
      badgeClass: 'badge-moderate',
      healthImplications: 'Air quality is acceptable; unusually sensitive people may have minor concerns.',
      cautionaryStatement: 'Unusually sensitive people should reduce prolonged heavy outdoor exertion.'
    };
  }
  if (num <= 150) {
    return {
      category: 'Unhealthy for Sensitive Groups',
      color: '#f97316',
      level: 'sensitive',
      badgeClass: 'badge-sensitive',
      healthImplications: 'Children, older adults and people with heart or lung disease may be affected.',
      cautionaryStatement: 'Sensitive groups should reduce prolonged or heavy outdoor exertion.'
    };
  }
  if (num <= 200) {
    return {
      category: 'Unhealthy',
      color: '#ef4444',
      level: 'unhealthy',
      badgeClass: 'badge-unhealthy',
      healthImplications: 'Everyone may begin to experience health effects.',
      cautionaryStatement: 'Reduce outdoor activity, keep windows closed and use filtered indoor air.'
    };
  }
  if (num <= 300) {
    return {
      category: 'Very Unhealthy',
      color: '#8b5cf6',
      level: 'very-unhealthy',
      badgeClass: 'badge-very-unhealthy',
      healthImplications: 'Health alert: the risk of health effects is increased for everyone.',
      cautionaryStatement: 'Avoid prolonged outdoor exertion; sensitive groups should remain indoors.'
    };
  }
  return {
    category: 'Hazardous',
    color: '#7f1d1d',
    level: 'hazardous',
    badgeClass: 'badge-hazardous',
    healthImplications: 'Emergency conditions: everyone is more likely to be affected.',
    cautionaryStatement: 'Avoid all outdoor exertion and remain in a sealed, filtered indoor environment.'
  };
};

const pollutantMetadata = {
  pm2_5: {
    name: 'PM2.5 (Fine Particulate Matter)',
    unit: 'µg/m³',
    description: 'Particles ≤ 2.5 µm that penetrate deep into the lungs and enter the bloodstream.',
    whoGuideline: '15 µg/m³ 24-hour average (WHO 2021; 5 µg/m³ annual target)'
  },
  pm10: {
    name: 'PM10 (Coarse Particulate Matter)',
    unit: 'µg/m³',
    description: 'Inhalable particles ≤ 10 µm such as dust, pollen and construction debris.',
    whoGuideline: '45 µg/m³ 24-hour average'
  },
  carbon_monoxide: {
    name: 'Carbon Monoxide (CO)',
    unit: 'µg/m³',
    description: 'Odourless gas from incomplete combustion that reduces oxygen delivery.',
    whoGuideline: '4,000 µg/m³ 24-hour average'
  },
  nitrogen_dioxide: {
    name: 'Nitrogen Dioxide (NO2)',
    unit: 'µg/m³',
    description: 'Vehicle and power-plant exhaust gas that can inflame airways.',
    whoGuideline: '25 µg/m³ 24-hour average'
  },
  ozone: {
    name: 'Ground-level Ozone (O3)',
    unit: 'µg/m³',
    description: 'Secondary pollutant formed when sunlight reacts with NOx and VOCs.',
    whoGuideline: '100 µg/m³ 8-hour average'
  },
  sulphur_dioxide: {
    name: 'Sulphur Dioxide (SO2)',
    unit: 'µg/m³',
    description: 'Gas from burning sulphur-rich fuels that can worsen asthma.',
    whoGuideline: '40 µg/m³ 24-hour average'
  }
};

/** Build pollutant objects using the units reported by Open-Meteo. Null stays null. */
const buildPollutants = (current, units = {}) => {
  const pollutants = {};
  for (const [key, metadata] of Object.entries(pollutantMetadata)) {
    const value = current[key];
    pollutants[key] = {
      value: typeof value === 'number' && Number.isFinite(value) ? value : null,
      unit: units[key] || metadata.unit,
      metadata
    };
  }
  return pollutants;
};

module.exports = { getAqiCategory, pollutantMetadata, buildPollutants };

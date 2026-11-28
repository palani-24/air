const express = require('express');
const router = express.Router();

/**
 * Lightweight, high-throughput in-memory TTL Cache
 * Provides sub-millisecond retrieval for frequently queried coordinates and locations,
 * eliminating redundant network round-trips to upstream weather providers.
 */
class SimpleTtlCache {
  constructor(defaultTtlMs = 10 * 60 * 1000, maxItems = 500) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxItems = maxItems;
    this.cache = new Map();
  }

  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiry) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, customTtlMs) {
    if (this.cache.size >= this.maxItems) {
      const oldestKey = this.cache.keys().next().value;
      this.cache.delete(oldestKey);
    }
    const ttl = customTtlMs || this.defaultTtlMs;
    this.cache.set(key, { value, expiry: Date.now() + ttl });
  }

  clear() {
    this.cache.clear();
  }
}

// 10-minute cache for atmospheric readings, 15-minute for geocoding
const aqiCache = new SimpleTtlCache(10 * 60 * 1000, 500);
const geoCache = new SimpleTtlCache(15 * 60 * 1000, 300);

/**
 * Maps raw numerical US AQI to EPA standard tier, color coding, and verified medical advice.
 * @param {number|null} aqi - US EPA AQI index (0-500)
 * @returns {object} Standardized health implications, category, and visual badges
 */
const getAqiCategory = (aqi) => {
  if (aqi === null || aqi === undefined || isNaN(aqi)) {
    return {
      category: 'Data Unavailable',
      color: '#94a3b8',
      level: 'unknown',
      badgeClass: 'badge-secondary',
      healthImplications: 'Real-time AQI reading is not reported for this coordinate.',
      cautionaryStatement: 'Check individual pollutant concentrations or retry with nearby coordinates.'
    };
  }

  const num = Math.round(aqi);

  if (num <= 50) {
    return {
      category: 'Good',
      color: '#10b981',
      level: 'good',
      badgeClass: 'badge-good',
      healthImplications: 'Air quality is considered satisfactory, and air pollution poses little or no risk.',
      cautionaryStatement: 'Great day to enjoy outdoor activities and ventilate indoor spaces.'
    };
  } else if (num <= 100) {
    return {
      category: 'Moderate',
      color: '#eab308',
      level: 'moderate',
      badgeClass: 'badge-moderate',
      healthImplications: 'Air quality is acceptable; however, some pollutants may cause moderate concern for a very small number of unusually sensitive people.',
      cautionaryStatement: 'Unusually sensitive people should consider reducing prolonged or heavy outdoor exertion.'
    };
  } else if (num <= 150) {
    return {
      category: 'Unhealthy for Sensitive Groups',
      color: '#f97316',
      level: 'sensitive',
      badgeClass: 'badge-sensitive',
      healthImplications: 'Members of sensitive groups (children, elderly, people with asthma or heart conditions) may experience health effects.',
      cautionaryStatement: 'Sensitive groups should reduce prolonged or heavy outdoor exertion. Wear N95 masks if outdoors for extended periods.'
    };
  } else if (num <= 200) {
    return {
      category: 'Unhealthy',
      color: '#ef4444',
      level: 'unhealthy',
      badgeClass: 'badge-unhealthy',
      healthImplications: 'Everyone may begin to experience health effects; members of sensitive groups may experience more serious health effects.',
      cautionaryStatement: 'Everyone should reduce outdoor activities. Keep windows closed and operate indoor HEPA purifiers.'
    };
  } else if (num <= 300) {
    return {
      category: 'Very Unhealthy',
      color: '#8b5cf6',
      level: 'very-unhealthy',
      badgeClass: 'badge-very-unhealthy',
      healthImplications: 'Health alert: The risk of health effects is increased for everyone in the population.',
      cautionaryStatement: 'Avoid prolonged outdoor exertion. Sensitive groups should remain indoors. N95/FFP2 masks required if outside.'
    };
  } else {
    return {
      category: 'Hazardous',
      color: '#7f1d1d',
      level: 'hazardous',
      badgeClass: 'badge-hazardous',
      healthImplications: 'Health warning of emergency conditions: Everyone is more likely to be affected by serious adverse symptoms.',
      cautionaryStatement: 'Emergency conditions. Everyone should avoid all physical outdoor exertion and remain in sealed indoor filtered environments.'
    };
  }
};

// Pollutant standard descriptions and EPA/WHO reference benchmarks
const pollutantMetadata = {
  pm2_5: {
    name: 'PM2.5 (Fine Particulate Matter)',
    unit: 'µg/m³',
    description: 'Microscopic particles ≤ 2.5 micrometers that penetrate deep into lung alveoli and enter the bloodstream.',
    whoGuideline: '15 µg/m³ 24-hr average (WHO 2021 target: 5 µg/m³ annual)'
  },
  pm10: {
    name: 'PM10 (Coarse Particulate Matter)',
    unit: 'µg/m³',
    description: 'Inhalable particles ≤ 10 micrometers (dust, pollen, mold, construction debris) causing respiratory irritation.',
    whoGuideline: '45 µg/m³ 24-hr average'
  },
  carbon_monoxide: {
    name: 'Carbon Monoxide (CO)',
    unit: 'µg/m³',
    description: 'Colorless, odorless gas emitted by incomplete combustion; reduces oxygen delivery to organs.',
    whoGuideline: '4,000 µg/m³ 24-hr average (~4 mg/m³)'
  },
  nitrogen_dioxide: {
    name: 'Nitrogen Dioxide (NO2)',
    unit: 'µg/m³',
    description: 'Toxic red-brown gas primarily from vehicle exhaust and thermal power plants, triggering airway inflammation.',
    whoGuideline: '25 µg/m³ 24-hr average'
  },
  ozone: {
    name: 'Ground-level Ozone (O3)',
    unit: 'µg/m³',
    description: 'Secondary pollutant formed by sunlight reacting with NOx and VOCs; strong lung irritant during hot afternoons.',
    whoGuideline: '100 µg/m³ 8-hr average'
  },
  sulphur_dioxide: {
    name: 'Sulphur Dioxide (SO2)',
    unit: 'µg/m³',
    description: 'Pungent gas produced by burning sulfur-rich fossil fuels (coal, diesel); exacerbates asthma and forms acid rain.',
    whoGuideline: '40 µg/m³ 24-hr average'
  }
};

// @route   GET /api/air-quality/search
// @desc    Geocode location query via Open-Meteo Geocoding with in-memory TTL caching
// @access  Public
router.get('/search', async (req, res) => {
  const startTime = Date.now();
  const query = req.query.q;
  if (!query || query.trim().length < 2) {
    return res.status(400).json({
      success: false,
      error: 'Please enter at least 2 characters for city/location search'
    });
  }

  const normalizedKey = query.trim().toLowerCase();
  const cached = geoCache.get(normalizedKey);
  if (cached) {
    return res.json({
      ...cached,
      meta: {
        cached: true,
        latencyMs: (Date.now() - startTime),
        ttlSeconds: 900
      }
    });
  }

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=6&language=en&format=json`;
    const response = await fetch(url, { headers: { 'User-Agent': 'AirGuard-AI-App/1.0' } });
    
    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: `Geocoding service returned status ${response.status}`
      });
    }

    const data = await response.json();
    const results = (data.results || []).map(item => ({
      id: item.id,
      name: item.name,
      admin1: item.admin1 || '',
      country: item.country || '',
      latitude: item.latitude,
      longitude: item.longitude,
      timezone: item.timezone || 'UTC',
      displayName: [item.name, item.admin1, item.country].filter(Boolean).join(', ')
    }));

    const payload = {
      success: true,
      count: results.length,
      results
    };

    geoCache.set(normalizedKey, payload);

    res.json({
      ...payload,
      meta: {
        cached: false,
        latencyMs: (Date.now() - startTime),
        ttlSeconds: 900
      }
    });
  } catch (err) {
    console.error('[Geocoding API Error]', err.message);
    res.status(502).json({
      success: false,
      error: 'Unable to reach location search service at this time.',
      details: err.message
    });
  }
});

// @route   GET /api/air-quality/current
// @desc    Get real-time air quality & pollutants with high-speed in-memory TTL caching
// @access  Public
router.get('/current', async (req, res) => {
  const startTime = Date.now();
  let lat = parseFloat(req.query.lat);
  let lon = parseFloat(req.query.lon);
  const cityName = req.query.city;

  // Default to New Delhi (global air quality benchmark) if no coordinates provided
  if (isNaN(lat) || isNaN(lon)) {
    if (cityName) {
      try {
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=1&language=en&format=json`;
        const geoRes = await fetch(geoUrl);
        const geoData = await geoRes.json();
        if (geoData.results && geoData.results.length > 0) {
          lat = geoData.results[0].latitude;
          lon = geoData.results[0].longitude;
        } else {
          lat = 28.6139;
          lon = 77.2090;
        }
      } catch (e) {
        lat = 28.6139;
        lon = 77.2090;
      }
    } else {
      lat = 28.6139;
      lon = 77.2090;
    }
  }

  // Validate coordinate boundaries strictly
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return res.status(400).json({
      success: false,
      error: 'Invalid coordinates. Latitude must be between -90 and 90, Longitude between -180 and 180.'
    });
  }

  // Cache key with 2 decimal precision (~1.1 km clustering radius)
  const cacheKey = `${lat.toFixed(2)}_${lon.toFixed(2)}`;
  const cached = aqiCache.get(cacheKey);
  if (cached) {
    return res.json({
      ...cached,
      meta: {
        cached: true,
        latencyMs: (Date.now() - startTime),
        ttlSeconds: 600
      }
    });
  }

  try {
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone,sulphur_dioxide&hourly=us_aqi,european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone&forecast_days=3&timezone=auto`;
    
    const response = await fetch(url, { headers: { 'User-Agent': 'AirGuard-AI-App/1.0' } });

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: `Open-Meteo Air Quality API error: HTTP ${response.status}`,
        details: await response.text()
      });
    }

    const data = await response.json();

    if (!data.current) {
      return res.status(502).json({
        success: false,
        error: 'Open-Meteo responded without current air quality readings.'
      });
    }

    const current = data.current;
    const units = data.current_units || {};
    const categoryInfo = getAqiCategory(current.us_aqi);

    // Build structured real pollutant data (never fabricate missing readings)
    const pollutants = {
      pm2_5: {
        value: current.pm2_5 !== undefined ? current.pm2_5 : null,
        unit: units.pm2_5 || 'µg/m³',
        metadata: pollutantMetadata.pm2_5
      },
      pm10: {
        value: current.pm10 !== undefined ? current.pm10 : null,
        unit: units.pm10 || 'µg/m³',
        metadata: pollutantMetadata.pm10
      },
      carbon_monoxide: {
        value: current.carbon_monoxide !== undefined ? current.carbon_monoxide : null,
        unit: units.carbon_monoxide || 'µg/m³',
        metadata: pollutantMetadata.carbon_monoxide
      },
      nitrogen_dioxide: {
        value: current.nitrogen_dioxide !== undefined ? current.nitrogen_dioxide : null,
        unit: units.nitrogen_dioxide || 'µg/m³',
        metadata: pollutantMetadata.nitrogen_dioxide
      },
      ozone: {
        value: current.ozone !== undefined ? current.ozone : null,
        unit: units.ozone || 'µg/m³',
        metadata: pollutantMetadata.ozone
      },
      sulphur_dioxide: {
        value: current.sulphur_dioxide !== undefined ? current.sulphur_dioxide : null,
        unit: units.sulphur_dioxide || 'µg/m³',
        metadata: pollutantMetadata.sulphur_dioxide
      }
    };

    // Extract next 24-48 hours for immediate charting
    const hourlyTimes = data.hourly?.time || [];
    const hourlyUsAqi = data.hourly?.us_aqi || [];
    const hourlyPm25 = data.hourly?.pm2_5 || [];
    const hourlyPm10 = data.hourly?.pm10 || [];

    // Slice up to 36 hours from current time index
    const currentTimeStr = current.time ? current.time.slice(0, 13) : '';
    let startIndex = hourlyTimes.findIndex(t => t.startsWith(currentTimeStr));
    if (startIndex < 0) startIndex = 0;
    const endIndex = Math.min(startIndex + 36, hourlyTimes.length);

    const hourlyChartData = {
      labels: hourlyTimes.slice(startIndex, endIndex).map(t => {
        const d = new Date(t);
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      }),
      dates: hourlyTimes.slice(startIndex, endIndex),
      aqi: hourlyUsAqi.slice(startIndex, endIndex),
      pm2_5: hourlyPm25.slice(startIndex, endIndex),
      pm10: hourlyPm10.slice(startIndex, endIndex)
    };

    const payload = {
      success: true,
      coordinates: {
        latitude: data.latitude,
        longitude: data.longitude,
        elevation: data.elevation,
        timezone: data.timezone
      },
      timestamp: current.time,
      scale: 'US EPA Air Quality Index (0 - 500)',
      europeanScale: 'European Air Quality Index (EAQI)',
      usAqi: current.us_aqi !== undefined ? current.us_aqi : null,
      europeanAqi: current.european_aqi !== undefined ? current.european_aqi : null,
      category: categoryInfo.category,
      categoryLevel: categoryInfo.level,
      color: categoryInfo.color,
      badgeClass: categoryInfo.badgeClass,
      healthImplications: categoryInfo.healthImplications,
      cautionaryStatement: categoryInfo.cautionaryStatement,
      pollutants,
      hourlyChart: hourlyChartData,
      source: 'Open-Meteo Air Quality Global API'
    };

    aqiCache.set(cacheKey, payload);

    res.json({
      ...payload,
      meta: {
        cached: false,
        latencyMs: (Date.now() - startTime),
        ttlSeconds: 600
      }
    });
  } catch (err) {
    console.error('[Open-Meteo API Error]', err.message);
    res.status(502).json({
      success: false,
      error: 'Unable to connect to Open-Meteo Air Quality service.',
      details: err.message
    });
  }
});

// @route   GET /api/air-quality/forecast
// @desc    Get detailed multi-day hourly forecast with caching
// @access  Public
router.get('/forecast', async (req, res) => {
  const startTime = Date.now();
  let lat = parseFloat(req.query.lat) || 28.6139;
  let lon = parseFloat(req.query.lon) || 77.2090;

  const cacheKey = `forecast_${lat.toFixed(2)}_${lon.toFixed(2)}`;
  const cached = aqiCache.get(cacheKey);
  if (cached) {
    return res.json({
      ...cached,
      meta: {
        cached: true,
        latencyMs: (Date.now() - startTime),
        ttlSeconds: 600
      }
    });
  }

  try {
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&hourly=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone,sulphur_dioxide&forecast_days=5&timezone=auto`;
    const response = await fetch(url, { headers: { 'User-Agent': 'AirGuard-AI-App/1.0' } });

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: `Open-Meteo Forecast error: HTTP ${response.status}`
      });
    }

    const data = await response.json();
    const payload = {
      success: true,
      coordinates: { latitude: data.latitude, longitude: data.longitude },
      timezone: data.timezone,
      hourlyUnits: data.hourly_units,
      hourly: data.hourly
    };

    aqiCache.set(cacheKey, payload);

    res.json({
      ...payload,
      meta: {
        cached: false,
        latencyMs: (Date.now() - startTime),
        ttlSeconds: 600
      }
    });
  } catch (err) {
    res.status(502).json({
      success: false,
      error: 'Forecast service temporarily unavailable',
      details: err.message
    });
  }
});

module.exports = router;

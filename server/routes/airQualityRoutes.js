const express = require('express');
const router = express.Router();
const TtlCache = require('../utils/ttlCache');
const { getAqiCategory, buildPollutants } = require('../utils/aqi');
const { cleanString, latitude, longitude } = require('../utils/validation');
const { fetchJsonWithTimeout, withMeta, upstreamFailure } = require('../utils/http');

const AQI_TTL_MS = 10 * 60 * 1000;
const GEO_TTL_MS = 15 * 60 * 1000;
const aqiCache = new TtlCache(AQI_TTL_MS, 500);
const geoCache = new TtlCache(GEO_TTL_MS, 300);

const elapsed = (startTime) => Date.now() - startTime;
const badRequest = (res, error) => res.status(400).json({ success: false, error });

/** Resolve a requested city to real coordinates; never silently substitutes a default city. */
const geocodeCity = async (city) => {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
  const response = await fetchJsonWithTimeout(url);
  if (!response.ok) return { error: response.status };

  const data = response.data || {};
  const result = Array.isArray(data.results) ? data.results[0] : null;
  if (!result || !Number.isFinite(result.latitude) || !Number.isFinite(result.longitude)) {
    return { notFound: true };
  }
  return { latitude: result.latitude, longitude: result.longitude };
};

// @route GET /api/air-quality/search
router.get('/search', async (req, res) => {
  const startTime = Date.now();
  const query = cleanString(req.query.q, 80);
  if (!query || query.length < 2) {
    return badRequest(res, 'Please enter at least 2 characters for city/location search.');
  }

  try {
    const normalizedKey = query.toLowerCase();
    const { value, cached } = await geoCache.getOrLoad(normalizedKey, async () => {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
      const response = await fetchJsonWithTimeout(url);
      if (!response.ok) return null;

      const data = response.data || {};
      const results = (Array.isArray(data.results) ? data.results : []).map((item) => ({
        id: item.id,
        name: String(item.name || ''),
        admin1: String(item.admin1 || ''),
        country: String(item.country || ''),
        latitude: item.latitude,
        longitude: item.longitude,
        timezone: String(item.timezone || 'UTC'),
        displayName: [item.name, item.admin1, item.country].filter(Boolean).join(', ')
      }));

      return { success: true, count: results.length, results };
    }, GEO_TTL_MS);

    if (!value) return res.status(502).json(upstreamFailure('Location search service'));
    return res.json(withMeta(value, { cached, latencyMs: elapsed(startTime), ttlSeconds: GEO_TTL_MS / 1000 }));
  } catch (err) {
    console.error('[Geocoding API Error]', err.message);
    return res.status(502).json(upstreamFailure('Location search service'));
  }
});

// @route GET /api/air-quality/current
router.get('/current', async (req, res) => {
  const startTime = Date.now();
  let lat = latitude(req.query.lat);
  let lon = longitude(req.query.lon);
  const requestedCity = cleanString(req.query.city, 80);

  if ((lat === null || lon === null) && !requestedCity) {
    return badRequest(res, 'Provide latitude and longitude, or a city name, to retrieve real air quality data.');
  }
  if ((lat === null) !== (lon === null)) {
    return badRequest(res, 'Both latitude and longitude are required together.');
  }

  try {
    let resolvedCity = null;
    if (lat === null) {
      const geo = await geocodeCity(requestedCity);
      if (geo.error) return res.status(502).json(upstreamFailure('Location search service', geo.error));
      if (geo.notFound) {
        return res.status(404).json({ success: false, error: `No coordinates found for "${requestedCity}". Try a nearby city.` });
      }
      lat = geo.latitude;
      lon = geo.longitude;
      resolvedCity = requestedCity;
    }

    // Cache by exact validated coordinates. Rounding keys would let nearby
    // locations silently receive another caller's measurements.
    const cacheKey = `${lat}_${lon}`;
    const { value: payload, cached } = await aqiCache.getOrLoad(cacheKey, async () => {
      const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone,sulphur_dioxide&hourly=us_aqi,pm2_5,pm10&forecast_days=3&timezone=auto`;
      let response = await fetchJsonWithTimeout(url);
      if (!response.ok && [429, 500, 502, 503, 504].includes(response.status)) {
        await new Promise((r) => setTimeout(r, 1200));
        response = await fetchJsonWithTimeout(url);
      }
      if (!response.ok) return null;

      const data = response.data || {};
      if (!data.current) return null;

      const current = data.current;
      const usAqi = typeof current.us_aqi === 'number' && Number.isFinite(current.us_aqi) ? current.us_aqi : null;
      const categoryInfo = getAqiCategory(usAqi);

      const hourlyTimes = Array.isArray(data.hourly?.time) ? data.hourly.time : [];
      const startIndex = current.time
        ? Math.max(0, hourlyTimes.findIndex((t) => t.startsWith(String(current.time).slice(0, 13))))
        : 0;
      const endIndex = Math.min(startIndex + 36, hourlyTimes.length);
      const slice = (arr) => (Array.isArray(arr) ? arr.slice(startIndex, endIndex) : []);

      return {
        success: true,
        coordinates: {
          latitude: data.latitude,
          longitude: data.longitude,
          elevation: data.elevation,
          timezone: data.timezone
        },
        resolvedCity,
        timestamp: current.time || null,
        scale: 'US EPA Air Quality Index (0 - 500)',
        europeanScale: 'European Air Quality Index (EAQI)',
        usAqi,
        europeanAqi: typeof current.european_aqi === 'number' ? current.european_aqi : null,
        category: categoryInfo.category,
        categoryLevel: categoryInfo.level,
        color: categoryInfo.color,
        badgeClass: categoryInfo.badgeClass,
        healthImplications: categoryInfo.healthImplications,
        cautionaryStatement: categoryInfo.cautionaryStatement,
        pollutants: buildPollutants(current, data.current_units || {}),
        hourlyChart: {
          labels: slice(hourlyTimes).map((time) => {
            const date = new Date(time);
            return Number.isNaN(date.getTime())
              ? String(time)
              : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
          }),
          dates: slice(hourlyTimes),
          aqi: slice(data.hourly?.us_aqi),
          pm2_5: slice(data.hourly?.pm2_5),
          pm10: slice(data.hourly?.pm10)
        },
        source: 'Open-Meteo Air Quality Global API'
      };
    }, AQI_TTL_MS);

    if (!payload) return res.status(502).json(upstreamFailure('Open-Meteo Air Quality service'));
    // resolvedCity is request-specific; never reuse the first caller's label.
    return res.json(withMeta(
      { ...payload, resolvedCity },
      { cached, latencyMs: elapsed(startTime), ttlSeconds: AQI_TTL_MS / 1000 }
    ));
  } catch (err) {
    console.error('[Open-Meteo API Error]', err.message);
    return res.status(502).json(upstreamFailure('Open-Meteo Air Quality service'));
  }
});

// @route GET /api/air-quality/forecast
router.get('/forecast', async (req, res) => {
  const startTime = Date.now();
  const lat = latitude(req.query.lat);
  const lon = longitude(req.query.lon);
  if (lat === null || lon === null) {
    return badRequest(res, 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required.');
  }

  try {
    const cacheKey = `forecast_${lat}_${lon}`;
    const { value: payload, cached } = await aqiCache.getOrLoad(cacheKey, async () => {
      const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&hourly=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone,sulphur_dioxide&forecast_days=5&timezone=auto`;
      let response = await fetchJsonWithTimeout(url);
      if (!response.ok && [429, 500, 502, 503, 504].includes(response.status)) {
        await new Promise((r) => setTimeout(r, 1200));
        response = await fetchJsonWithTimeout(url);
      }
      if (!response.ok) return null;

      const data = response.data || {};
      if (!data.hourly || !Array.isArray(data.hourly.time)) return null;
      return {
        success: true,
        coordinates: { latitude: data.latitude, longitude: data.longitude },
        timezone: data.timezone,
        hourlyUnits: data.hourly_units,
        hourly: data.hourly
      };
    }, AQI_TTL_MS);

    if (!payload) return res.status(502).json(upstreamFailure('Open-Meteo Forecast service'));
    return res.json(withMeta(payload, { cached, latencyMs: elapsed(startTime), ttlSeconds: AQI_TTL_MS / 1000 }));
  } catch (err) {
    console.error('[Open-Meteo Forecast Error]', err.message);
    return res.status(502).json(upstreamFailure('Open-Meteo Forecast service'));
  }
});

module.exports = router;

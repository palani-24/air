/**
 * AirGuard AI - Air Quality Deep Monitoring Page
 */

let forecastChart = null;
let currentCoords = { ...getProfileLocation(Auth.getUser()) };

document.addEventListener('DOMContentLoaded', async () => {
  // Bind controls
  document.getElementById('btn-refresh').addEventListener('click', () => loadAirQuality());
  document.getElementById('btn-geolocation').addEventListener('click', handleGeolocation);

  const searchInput = document.getElementById('location-input');
  const searchBtn = document.getElementById('btn-search-city');

  searchBtn.addEventListener('click', () => doSearch(searchInput.value));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch(searchInput.value);
  });

  await loadAirQuality();
});

async function loadAirQuality() {
  const loader = document.getElementById('aq-loader');
  const content = document.getElementById('aq-content');

  loader.classList.remove('d-none');
  content.classList.add('d-none');

  try {
    const data = await AirGuardAPI.getCurrentAQI(currentCoords.lat, currentCoords.lon);
    if (data.success) {
      renderAirQualityDetails(data);
      loader.classList.add('d-none');
      content.classList.remove('d-none');
    } else {
      showToast(data.error || 'Live air quality data is unavailable.', 'error');
      loader.classList.add('d-none');
    }
  } catch (_err) {
    showToast('Failed to connect to the air quality service.', 'error');
    loader.classList.add('d-none');
  }
}

function renderAirQualityDetails(data) {
  document.getElementById('aq-location-name').textContent = currentCoords.name;

  const coords = data.coordinates || {};
  const elevation = Number.isFinite(coords.elevation) ? `${Math.round(coords.elevation)} m` : 'N/A';
  const timezone = coords.timezone || 'N/A';
  document.getElementById('aq-coords-display').textContent =
    `${formatCoordinate(coords.latitude, 'N', 'S')}, ${formatCoordinate(coords.longitude, 'E', 'W')} | Elevation: ${elevation} | Timezone: ${timezone}`;

  // Show the provider's measurement time; never substitute "now" for missing data.
  const stamp = document.getElementById('aq-timestamp');
  stamp.textContent = data.timestamp
    ? `Measured: ${new Date(data.timestamp).toLocaleString()}`
    : 'Measurement time unavailable';

  const aqiText = formatMeasurement(data.usAqi, 0);
  document.getElementById('us-aqi-val').textContent = aqiText;

  const usBadge = document.getElementById('us-category-badge');
  usBadge.className = `badge aqi-hero-badge ${data.badgeClass || ''}`;
  usBadge.textContent = data.category || 'Data Unavailable';
  document.getElementById('us-health-impact').textContent =
    data.healthImplications || 'No validated measurement is available.';

  const euNumber = Number(data.europeanAqi);
  const euAvailable = Number.isFinite(euNumber);
  const euText = euAvailable ? formatMeasurement(euNumber, 0) : 'N/A';
  document.getElementById('eu-aqi-val').textContent = euText;
  const euBadge = document.getElementById('eu-category-badge');
  euBadge.className = 'badge bg-secondary';
  euBadge.textContent = euAvailable ? `EAQI score: ${euText}` : 'EAQI unavailable';
  if (!euAvailable) {
    document.getElementById('eu-explanation').textContent =
      'No European AQI value was returned for this location. The US EPA AQI scale above remains available.';
  }

  renderDeepPollutants(data.pollutants || {});
  renderDeepForecastChart(data.hourlyChart);
}

function renderDeepPollutants(pollutants) {
  const container = document.getElementById('pollutants-deep-container');
  if (!container) return;

  const items = Object.entries(pollutants).map(([key, item]) => {
    const info = item.metadata || {};
    const raw = item.value;
    const val = raw === null || raw === undefined || !Number.isFinite(raw)
      ? 'N/A'
      : (raw > 100 ? Math.round(raw) : raw.toFixed(1));
    const unit = escapeHtml(item.unit || 'µg/m³');

    return `
      <div class="col-md-6 col-lg-4">
        <div class="card-custom p-4 h-100">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <h6 class="fw-bold mb-0">${escapeHtml(info.name || key)}</h6>
            <span class="badge bg-light text-dark border">${unit}</span>
          </div>
          <div class="display-6 fw-bold my-2">${escapeHtml(val)} <small class="fs-6 text-muted">${unit}</small></div>
          <p class="small text-muted mb-2">${escapeHtml(info.description || '')}</p>
          <div class="p-2 rounded bg-light border-start border-3 border-success small">
            <span class="fw-bold d-block">WHO Reference Guideline:</span>
            <span class="text-muted">${escapeHtml(info.whoGuideline || 'Not established')}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = items || '<p class="text-muted">No pollutant measurements were returned.</p>';
}

function renderDeepForecastChart(hourly) {
  const ctx = document.getElementById('deepForecastChart');
  if (!ctx || !hourly || !hourly.labels) return;

  if (forecastChart) forecastChart.destroy();

  forecastChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: hourly.labels,
      datasets: [
        {
          label: 'US AQI',
          data: hourly.aqi,
          borderColor: '#059669',
          backgroundColor: 'rgba(5, 150, 105, 0.1)',
          fill: true,
          tension: 0.3,
          borderWidth: 2.5,
          spanGaps: false
        },
        {
          label: 'PM2.5 (µg/m³)',
          data: hourly.pm2_5,
          borderColor: '#f97316',
          borderWidth: 2,
          tension: 0.3,
          pointRadius: 2,
          spanGaps: false
        },
        {
          label: 'PM10 (µg/m³)',
          data: hourly.pm10,
          borderColor: '#3b82f6',
          borderWidth: 2,
          tension: 0.3,
          pointRadius: 2,
          spanGaps: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top' },
        tooltip: { mode: 'index', intersect: false }
      },
      scales: {
        x: { ticks: { maxTicksLimit: 12 } },
        y: { beginAtZero: true, grid: { color: 'rgba(0,0,0,0.05)' } }
      }
    }
  });
}

async function doSearch(query) {
  if (!query || query.trim().length < 2) {
    showToast('Please type at least 2 characters for location search.', 'warning');
    return;
  }

  const list = document.getElementById('search-results-list');
  list.replaceChildren();
  const loading = document.createElement('div');
  loading.className = 'p-3 text-muted small';
  loading.textContent = 'Searching locations...';
  list.appendChild(loading);
  list.classList.remove('d-none');

  try {
    const res = await AirGuardAPI.searchLocation(query.trim());
    list.replaceChildren();
    if (res.success && Array.isArray(res.results) && res.results.length > 0) {
      for (const result of res.results) {
        const number = Number(result.latitude);
        const number2 = Number(result.longitude);
        if (!Number.isFinite(number) || !Number.isFinite(number2)) continue;
        list.appendChild(createSearchResultButton(result, selectSearchResult, (r) => `
          <i class="fa-solid fa-location-dot text-danger me-2" aria-hidden="true"></i>
          <strong>${escapeHtml(r.name)}</strong>,
          <span class="text-muted small">${escapeHtml(r.admin1)} ${escapeHtml(r.country)}</span>
          <span class="badge bg-light text-dark float-end small">${number.toFixed(2)}°, ${number2.toFixed(2)}°</span>
        `));
      }
    } else {
      const empty = document.createElement('div');
      empty.className = 'p-3 text-muted small';
      empty.textContent = `No locations found matching "${query}"`;
      list.appendChild(empty);
    }
  } catch (_err) {
    const error = document.createElement('div');
    error.className = 'p-3 text-danger small';
    error.textContent = 'Location search is temporarily unavailable.';
    list.replaceChildren(error);
  }
}

function selectSearchResult(result) {
  currentCoords = {
    lat: Number(result.latitude),
    lon: Number(result.longitude),
    name: result.displayName || result.name
  };
  document.getElementById('search-results-list').classList.add('d-none');
  document.getElementById('location-input').value = currentCoords.name;
  showToast(`Monitoring target updated to ${currentCoords.name}`, 'success');
  loadAirQuality();
}

async function handleGeolocation() {
  const btn = document.getElementById('btn-geolocation');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span> Requesting GPS...';

  try {
    const pos = await requestUserCoordinates();
    currentCoords = {
      lat: pos.latitude,
      lon: pos.longitude,
      name: `GPS Location (${pos.latitude.toFixed(3)}°, ${pos.longitude.toFixed(3)}°)`
    };
    showToast('GPS position received with permission.', 'success');
    await loadAirQuality();
  } catch (err) {
    showToast(err.message, 'warning');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-location-crosshairs text-primary me-1" aria-hidden="true"></i> Detect My GPS';
  }
}

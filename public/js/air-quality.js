/**
 * AirGuard AI - Air Quality Deep Monitoring Page
 */

let forecastChart = null;
let currentCoords = { lat: 28.6139, lon: 77.2090, name: 'New Delhi, India' };

document.addEventListener('DOMContentLoaded', async () => {
  const user = Auth.getUser();
  if (user && user.latitude && user.longitude) {
    currentCoords.lat = user.latitude;
    currentCoords.lon = user.longitude;
    currentCoords.name = `${user.city || 'User City'}, ${user.country || ''}`.trim();
  }

  // Bind Buttons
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

// Load Air Quality from API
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
      showToast(data.error || 'Failed to load air quality data.', 'error');
      loader.classList.add('d-none');
    }
  } catch (err) {
    showToast('Failed to connect to air quality endpoint.', 'error');
    loader.classList.add('d-none');
  }
}

// Render Deep Details
function renderAirQualityDetails(data) {
  document.getElementById('aq-location-name').textContent = currentCoords.name;
  document.getElementById('aq-coords-display').textContent = 
    `Coordinates: ${data.coordinates.latitude.toFixed(4)}° N, ${data.coordinates.longitude.toFixed(4)}° E | Elev: ${data.coordinates.elevation || 0}m | Timezone: ${data.coordinates.timezone}`;
  
  const d = data.timestamp ? new Date(data.timestamp) : new Date();
  document.getElementById('aq-timestamp').textContent = d.toLocaleString();

  // US AQI
  const usAqi = data.usAqi !== null ? Math.round(data.usAqi) : 'N/A';
  document.getElementById('us-aqi-val').textContent = usAqi;
  
  const usBadge = document.getElementById('us-category-badge');
  usBadge.className = `badge aqi-hero-badge ${data.badgeClass}`;
  usBadge.textContent = data.category;
  document.getElementById('us-health-impact').textContent = data.healthImplications;

  // European AQI
  const euAqi = data.europeanAqi !== null ? Math.round(data.europeanAqi) : 'N/A';
  document.getElementById('eu-aqi-val').textContent = euAqi;
  
  const euBadge = document.getElementById('eu-category-badge');
  if (data.europeanAqi === null) {
    euBadge.textContent = 'Non-European Region';
    document.getElementById('eu-explanation').textContent = 'European EAQI scale is calibrated specifically for European monitoring stations. Refer to US EPA AQI for global coordinates.';
  } else {
    euBadge.textContent = `EAQI Score: ${euAqi}`;
  }

  // Deep Pollutants Container
  renderDeepPollutants(data.pollutants);

  // Forecast Chart
  renderDeepForecastChart(data.hourlyChart);
}

// Render Deep Pollutant Cards with WHO Guideline Benchmarks
function renderDeepPollutants(pollutants) {
  const container = document.getElementById('pollutants-deep-container');
  if (!container) return;

  const items = Object.entries(pollutants).map(([key, item]) => {
    const val = item.value !== null && item.value !== undefined ? 
      (item.value > 100 ? Math.round(item.value) : item.value.toFixed(1)) : 'N/A';
    
    return `
      <div class="col-md-6 col-lg-4">
        <div class="card-custom p-4 h-100">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <h6 class="fw-bold mb-0 text-dark">${escapeHtml(item.metadata.name)}</h6>
            <span class="badge bg-light text-dark border">${item.unit}</span>
          </div>

          <div class="display-6 fw-bold text-success my-2">${val} <small class="fs-6 text-muted font-normal">${item.unit}</small></div>

          <p class="small text-muted mb-2">${escapeHtml(item.metadata.description)}</p>

          <div class="p-2 rounded bg-light border-start border-3 border-success small">
            <span class="fw-bold d-block text-dark">WHO Reference Guideline:</span>
            <span class="text-muted">${escapeHtml(item.metadata.whoGuideline)}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = items;
}

// Render 48-Hour Chart
function renderDeepForecastChart(hourly) {
  const ctx = document.getElementById('deepForecastChart');
  if (!ctx || !hourly || !hourly.labels) return;

  if (forecastChart) {
    forecastChart.destroy();
  }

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
          borderWidth: 2.5
        },
        {
          label: 'PM2.5 (µg/m³)',
          data: hourly.pm2_5,
          borderColor: '#f97316',
          borderWidth: 2,
          tension: 0.3,
          pointRadius: 2
        },
        {
          label: 'PM10 (µg/m³)',
          data: hourly.pm10,
          borderColor: '#3b82f6',
          borderWidth: 2,
          tension: 0.3,
          pointRadius: 2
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

// Search locations with Open-Meteo Geocoding
async function doSearch(query) {
  if (!query || query.trim().length < 2) {
    showToast('Please type at least 2 characters for location search.', 'warning');
    return;
  }

  const list = document.getElementById('search-results-list');
  list.innerHTML = `<div class="p-3 text-muted small"><span class="spinner-border spinner-border-sm me-2"></span>Searching locations...</div>`;
  list.classList.remove('d-none');

  try {
    const res = await AirGuardAPI.searchLocation(query.trim());
    if (res.success && res.results && res.results.length > 0) {
      list.innerHTML = res.results.map(r => `
        <button type="button" class="list-group-item list-group-item-action py-2" onclick="selectSearchResult(${r.latitude}, ${r.longitude}, '${escapeHtml(r.displayName)}')">
          <i class="fa-solid fa-location-dot text-danger me-2"></i><strong>${escapeHtml(r.name)}</strong>, <span class="text-muted small">${escapeHtml(r.admin1)} ${escapeHtml(r.country)}</span>
          <span class="badge bg-light text-dark float-end small">${r.latitude.toFixed(2)}°, ${r.longitude.toFixed(2)}°</span>
        </button>
      `).join('');
    } else {
      list.innerHTML = `<div class="p-3 text-danger small">No locations found matching "${escapeHtml(query)}"</div>`;
    }
  } catch (err) {
    list.innerHTML = `<div class="p-3 text-danger small">Error searching locations.</div>`;
  }
}

function selectSearchResult(lat, lon, name) {
  currentCoords.lat = lat;
  currentCoords.lon = lon;
  currentCoords.name = name;
  document.getElementById('search-results-list').classList.add('d-none');
  document.getElementById('location-input').value = name;
  showToast(`Switched monitoring target to ${name}`, 'success');
  loadAirQuality();
}

// Handle Browser Geolocation with Explicit Permission
async function handleGeolocation() {
  const btn = document.getElementById('btn-geolocation');
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Requesting GPS...`;

  try {
    const pos = await requestUserCoordinates();
    currentCoords.lat = pos.latitude;
    currentCoords.lon = pos.longitude;
    currentCoords.name = `GPS Location (${pos.latitude.toFixed(3)}°, ${pos.longitude.toFixed(3)}°)`;
    showToast('GPS position received with permission.', 'success');
    loadAirQuality();
  } catch (err) {
    showToast(err.message, 'warning');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-location-crosshairs text-primary me-1"></i> Detect My GPS`;
  }
}

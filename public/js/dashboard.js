/**
 * AirGuard AI - Dashboard Controller
 * Real atmospheric data with Chart.js visualization & EPA AQI scale
 */

let currentChart = null;
let currentAirData = null;
let activeCoords = { ...getProfileLocation(Auth.getUser()) };

// Initialize on DOM load
document.addEventListener('DOMContentLoaded', async () => {
  if (!Auth.requireAuth()) {
    return;
  }
  const user = Auth.getUser();
  if (user) {
    document.getElementById('welcome-text').textContent = `Welcome back, ${user.name.split(' ')[0]}`;
    activeCoords = { ...getProfileLocation(user) };
    const lifestyleEl = document.getElementById('lifestyle-tag');
    if (lifestyleEl && user.lifestyle) {
      lifestyleEl.textContent = `${user.lifestyle} Routine`;
    }
  }

  // Bind event listeners
  document.getElementById('btn-refresh').addEventListener('click', () => loadDashboardData());
  document.getElementById('btn-detect-loc').addEventListener('click', handleGPSDetect);
  
  const searchInput = document.getElementById('nav-location-search');
  const searchBtn = document.getElementById('nav-search-btn');
  if (searchInput && searchBtn) {
    searchBtn.addEventListener('click', () => handleSearchLocation(searchInput.value));
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleSearchLocation(searchInput.value);
    });
  }

  document.getElementById('btn-chart-aqi').addEventListener('click', () => switchChartMode('aqi'));
  document.getElementById('btn-chart-pm').addEventListener('click', () => switchChartMode('pm'));
  document.getElementById('btn-retry')?.addEventListener('click', () => loadDashboardData());
  document.querySelectorAll('[data-checklist-toggle]').forEach((input) => {
    input.addEventListener('change', () => toggleChecklistItem(input));
  });

  // Load checklist saved states
  loadChecklistState();

  // Load air quality data
  await loadDashboardData();
  checkUnreadNotifications();
});

// Load Dashboard Data from Open-Meteo via backend proxy
async function loadDashboardData() {
  const loader = document.getElementById('dashboard-loader');
  const errorBox = document.getElementById('dashboard-error');
  const view = document.getElementById('dashboard-view');

  loader.classList.remove('d-none');
  errorBox.classList.add('d-none');
  view.classList.add('d-none');

  try {
    const data = await AirGuardAPI.getCurrentAQI(activeCoords.lat, activeCoords.lon);

    if (data.success) {
      currentAirData = data;
      renderDashboard(data);
      loader.classList.add('d-none');
      view.classList.remove('d-none');
    } else {
      loader.classList.add('d-none');
      errorBox.classList.remove('d-none');
      document.getElementById('error-message').textContent = data.error || 'Failed to retrieve air quality data from Open-Meteo.';
    }
  } catch (err) {
    loader.classList.add('d-none');
    errorBox.classList.remove('d-none');
    document.getElementById('error-message').textContent = 'An unexpected connection error occurred: ' + err.message;
  }
}

// Render Dashboard View
function renderDashboard(data) {
  // 1. Welcome & Location info
  document.getElementById('location-name').textContent = activeCoords.name;
  const coords = data.coordinates || {};
  document.getElementById('coordinates-text').textContent =
    `${formatCoordinate(coords.latitude, 'N', 'S')}, ${formatCoordinate(coords.longitude, 'E', 'W')}`;

  document.getElementById('last-updated-time').textContent = data.timestamp
    ? `Measured ${new Date(data.timestamp).toLocaleString()}`
    : 'Measurement time unavailable';

  // 2. AQI Gauge & Category
  const aqiNumber = Number(data.usAqi);
  const aqiVal = Number.isFinite(aqiNumber) ? Math.round(aqiNumber) : '--';
  document.getElementById('current-aqi-value').textContent = aqiVal;
  document.getElementById('current-aqi-category').textContent = data.category;
  const safeColorValue = safeColor(data.color);
  document.getElementById('current-aqi-category').style.color = safeColorValue;

  const ring = document.getElementById('aqi-meter-ring');
  ring.style.borderColor = safeColorValue;
  ring.style.boxShadow = `0 0 25px ${safeColorValue}55`;

  const badge = document.getElementById('aqi-category-badge');
  badge.className = `badge aqi-hero-badge ${data.badgeClass || ''}`;
  badge.textContent = data.category || 'Data Unavailable';

  document.getElementById('health-implications-text').textContent = data.healthImplications;
  document.getElementById('cautionary-statement').textContent = data.cautionaryStatement;

  // 3. Pollutant concentrations (Requirements 5, 6, 7, 8, 9)
  const p = data.pollutants || {};
  renderPollutantItem('pm25', p.pm2_5?.value, 15, 35, 55, 'Âµg/mÂ³');
  renderPollutantItem('pm10', p.pm10?.value, 45, 100, 150, 'Âµg/mÂ³');
  renderPollutantItem('co', p.carbon_monoxide?.value, 4000, 9000, 15000, 'Âµg/mÂ³');
  renderPollutantItem('no2', p.nitrogen_dioxide?.value, 25, 50, 100, 'Âµg/mÂ³');
  renderPollutantItem('ozone', p.ozone?.value, 50, 100, 160, 'Âµg/mÂ³', 100);
  renderPollutantItem('so2', p.sulphur_dioxide?.value, 20, 40, 80, 'Âµg/mÂ³', 40);

  // 4. Recommendations
  renderRecommendations(data);

  // 5. Hourly AQI Chart (Requirement 10)
  renderHourlyChart(data.hourlyChart, 'aqi');
}

// Render individual pollutant card
function renderPollutantItem(id, val, goodLimit, moderateLimit, sensitiveLimit, unit, whoGuideline = goodLimit) {
  const valEl = document.getElementById(`val-${id}`);
  const statusEl = document.getElementById(`status-${id}`);
  if (!valEl || !statusEl) return;

  if (val === null || val === undefined) {
    valEl.textContent = 'N/A';
    statusEl.innerHTML = `<span class="badge bg-secondary-subtle text-muted small">Not reported</span>`;
    return;
  }

  const num = typeof val === 'number' ? (val > 100 ? Math.round(val) : val.toFixed(1)) : val;
  valEl.textContent = num;

  let badgeColor = 'text-success bg-success-subtle';
  let label = 'Good';
  let fillColor = '#10b981';

  if (val > sensitiveLimit) {
    badgeColor = 'text-danger bg-danger-subtle';
    label = 'Unhealthy';
    fillColor = '#ef4444';
  } else if (val > moderateLimit) {
    badgeColor = 'text-warning bg-warning-subtle';
    label = 'Moderate';
    fillColor = '#eab308';
  } else if (val > goodLimit) {
    badgeColor = 'text-primary bg-primary-subtle';
    label = 'Acceptable';
    fillColor = '#0284c7';
  }

  // Reference is the published WHO guideline passed as whoGuideline.
  const pct = Math.round((val / whoGuideline) * 100);
  const width = Math.min(100, Math.max(0, pct));

  statusEl.innerHTML = `
    <div class="d-flex justify-content-between align-items-center">
      <span class="badge ${badgeColor} small">${label}</span>
      <span class="text-muted" style="font-size: 0.72rem;">${pct}% of WHO guideline</span>
    </div>
    <div class="pollutant-progress-track" role="progressbar" aria-valuenow="${Math.min(pct, 100)}" aria-valuemin="0" aria-valuemax="100" aria-label="${escapeHtml(id)} relative to reference guideline">
      <div class="pollutant-progress-fill" style="width: ${width}%; background-color: ${fillColor};"></div>
    </div>
  `;
}

// Render Recommendations tailored to current AQI
function renderRecommendations(data) {
  const container = document.getElementById('recommendations-container');
  const aqi = Number.isFinite(data.usAqi) ? data.usAqi : null;

  if (aqi === null) {
    container.innerHTML = `
      <div class="p-3 rounded-3 small text-muted" role="status" style="background: rgba(0,0,0,0.02); border: 1px solid var(--border-color);">
        AQI-specific recommendations are unavailable because no validated US AQI reading was returned for this location. Consult your local environmental agency advisory.
      </div>
    `;
    return;
  }

  let recs = [];

  if (aqi <= 50) {
    recs = [
      { icon: 'fa-person-running text-success', title: 'Ideal for Outdoor Exercise', desc: 'Air quality is pristine. Enjoy morning runs, outdoor sports, and active commuting.' },
      { icon: 'fa-wind text-primary', title: 'Open Windows & Ventilate', desc: 'Natural air exchange recommended to lower indoor CO2 and freshen living rooms.' },
      { icon: 'fa-bicycle text-success', title: 'Zero-Emission Transit', desc: 'Great day to walk or bike to work; maximize personal fitness and minimize carbon.' }
    ];
  } else if (aqi <= 100) {
    recs = [
      { icon: 'fa-head-side-mask text-warning', title: 'Sensitive Groups Monitor Symptoms', desc: 'Individuals with asthma or heart conditions should limit prolonged outdoor exertion.' },
      { icon: 'fa-fan text-info', title: 'Normal Indoor Ventilation', desc: 'Safe for general ventilation during midday hours when wind speeds disperse particulates.' },
      { icon: 'fa-bus text-success', title: 'Public Transit Advised', desc: 'Take metro or city buses to help prevent AQI from escalating during peak traffic hours.' }
    ];
  } else if (aqi <= 150) {
    recs = [
      { icon: 'fa-mask-face text-warning', title: 'Wear N95 Mask for Outdoor Commutes', desc: 'Fine PM2.5 levels irritate airways. Ensure a snug facial seal when walking near arterial roads.' },
      { icon: 'fa-dumbbell text-primary', title: 'Shift Cardio Indoors', desc: 'Avoid heavy outdoor jogging; deep heavy breathing draws fine soot deep into bronchial branches.' },
      { icon: 'fa-house text-success', title: 'Run HEPA Purifier', desc: 'Operate certified True HEPA purifiers in bedrooms; keep windows closed during morning rush hour.' }
    ];
  } else {
    recs = [
      { icon: 'fa-triangle-exclamation text-danger', title: 'Severe Smog Warning: Restrict Outdoor Activity', desc: 'Dangerous particle density. All individuals should minimize time spent outdoors.' },
      { icon: 'fa-shield-halved text-danger', title: 'Strict N95/FFP2 Mask Protocol', desc: 'Cloth or surgical masks are inadequate. Wear certified N95 respirators if stepping outside.' },
      { icon: 'fa-house-lock text-primary', title: 'Seal Building Envelope & Filter Continuously', desc: 'Keep windows and doors closed. Avoid vacuuming without HEPA exhaust or burning incense indoors.' }
    ];
  }

  container.innerHTML = recs.map(r => `
    <div class="d-flex align-items-start gap-3 p-2 rounded-3 mb-2" style="background: rgba(0,0,0,0.02); border: 1px solid var(--border-color);">
      <div class="rounded-circle p-2 bg-white border mt-1">
        <i class="fa-solid ${r.icon}"></i>
      </div>
      <div>
        <strong class="d-block text-dark small">${escapeHtml(r.title)}</strong>
        <span class="text-muted small">${escapeHtml(r.desc)}</span>
      </div>
    </div>
  `).join('');
}

// Render Chart.js Forecast Curve
function renderHourlyChart(hourlyData, mode = 'aqi') {
  const ctx = document.getElementById('hourlyAqiChart');
  if (!ctx || !hourlyData || !hourlyData.labels) return;

  if (currentChart) {
    currentChart.destroy();
  }

  let datasets = [];

  if (mode === 'aqi') {
    datasets = [{
      label: 'US AQI',
      data: hourlyData.aqi,
      borderColor: '#059669',
      backgroundColor: 'rgba(16, 185, 129, 0.12)',
      borderWidth: 2.5,
      tension: 0.35,
      fill: true,
      pointRadius: 2,
      pointHoverRadius: 6
    }];
  } else {
    datasets = [
      {
        label: 'PM2.5 (Âµg/mÂ³)',
        data: hourlyData.pm2_5,
        borderColor: '#f97316',
        backgroundColor: 'rgba(249, 115, 22, 0.1)',
        borderWidth: 2,
        tension: 0.35,
        fill: true,
        pointRadius: 2
      },
      {
        label: 'PM10 (Âµg/mÂ³)',
        data: hourlyData.pm10,
        borderColor: '#3b82f6',
        backgroundColor: 'transparent',
        borderWidth: 2,
        tension: 0.35,
        pointRadius: 2
      }
    ];
  }

  currentChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: hourlyData.labels,
      datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: mode === 'pm',
          position: 'top'
        },
        tooltip: {
          mode: 'index',
          intersect: false
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxTicksLimit: 12, font: { size: 11 } }
        },
        y: {
          grid: { color: 'rgba(0,0,0,0.06)' },
          beginAtZero: true,
          title: {
            display: true,
            text: mode === 'aqi' ? 'Air Quality Index' : 'Concentration (Âµg/mÂ³)'
          }
        }
      }
    }
  });
}

function switchChartMode(mode) {
  if (!currentAirData || !currentAirData.hourlyChart) return;
  document.getElementById('btn-chart-aqi').classList.toggle('active', mode === 'aqi');
  document.getElementById('btn-chart-pm').classList.toggle('active', mode === 'pm');
  renderHourlyChart(currentAirData.hourlyChart, mode);
}

// Daily Checklist State Persistence
function toggleChecklistItem(el) {
  const parent = el.closest('.checklist-item');
  const id = parent.getAttribute('data-id');
  parent.classList.toggle('done', el.checked);
  
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(getChecklistStorageKey()) || '{}') || {}; } catch (_err) { saved = {}; }
  saved[id] = el.checked;
  localStorage.setItem(getChecklistStorageKey(), JSON.stringify(saved));
  
  updateChecklistCounter();
}

function getChecklistStorageKey() {
  const user = Auth.getUser();
  const uid = user?.id || user?._id || 'guest';
  return `airguard_checklist_${uid}`;
}

function loadChecklistState() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(getChecklistStorageKey()) || '{}') || {}; } catch (_err) { saved = {}; }
  document.querySelectorAll('.checklist-item').forEach(item => {
    const id = item.getAttribute('data-id');
    const input = item.querySelector('input[type="checkbox"]');
    const checked = Boolean(saved[id]);
    if (input) input.checked = checked;
    item.classList.toggle('done', checked);
  });
  updateChecklistCounter();
}

function updateChecklistCounter() {
  const total = document.querySelectorAll('.checklist-item').length;
  const done = document.querySelectorAll('.checklist-item.done').length;
  const el = document.getElementById('checklist-progress');
  if (el) el.textContent = `${done}/${total} Complete`;
}

// GPS Location Detection with Explicit Permission Dialog
async function handleGPSDetect() {
  const btn = document.getElementById('btn-detect-loc');
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Locating...`;

  try {
    const coords = await requestUserCoordinates();
    activeCoords.lat = coords.latitude;
    activeCoords.lon = coords.longitude;
    activeCoords.name = `GPS Location (${coords.latitude.toFixed(2)}Â°, ${coords.longitude.toFixed(2)}Â°)`;
    showToast('GPS coordinates acquired with browser permission.', 'success');
    await loadDashboardData();
  } catch (err) {
    showToast(err.message, 'warning');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-crosshairs me-1 text-primary"></i> Use GPS`;
  }
}

// Location Search Handler
async function handleSearchLocation(query) {
  if (!query || query.trim().length < 2) {
    showToast('Please type at least 2 characters to search for a city', 'warning');
    return;
  }

  const btn = document.getElementById('nav-search-btn');
  if (btn) btn.disabled = true;

  try {
    const res = await AirGuardAPI.searchLocation(query.trim());
    if (res.success && res.results && res.results.length > 0) {
      const top = res.results[0];
      activeCoords.lat = top.latitude;
      activeCoords.lon = top.longitude;
      activeCoords.name = top.displayName;
      showToast(`Switched location to ${top.displayName}`, 'success');
      await loadDashboardData();
    } else {
      showToast(`No cities found matching "${query}"`, 'error');
    }
  } catch (e) {
    showToast('Unable to reach location search service', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// Check for unread notification alerts
async function checkUnreadNotifications() {
  if (!Auth.isLoggedIn()) return;
  try {
    const res = await AirGuardAPI.getNotifications();
    if (res.success && res.unreadCount > 0) {
      const badge = document.getElementById('unread-badge');
      if (badge) {
        badge.textContent = String(res.unreadCount);
        badge.setAttribute('aria-label', `${res.unreadCount} unread notifications`);
        badge.classList.remove('d-none');
      }
    }
  } catch (e) {
    // Non-blocking
  }
}


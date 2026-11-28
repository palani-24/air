/**
 * AirGuard AI - Interactive Leaflet Pollution Map
 */

let map = null;
let currentMarker = null;
let activeLocation = { lat: 28.6139, lon: 77.2090, name: 'New Delhi, India' };

document.addEventListener('DOMContentLoaded', async () => {
  const user = Auth.getUser();
  if (user && user.latitude && user.longitude) {
    activeLocation.lat = user.latitude;
    activeLocation.lon = user.longitude;
    activeLocation.name = `${user.city || 'Home City'}, ${user.country || ''}`.trim();
  }

  initMap();

  // Bind controls
  const searchInput = document.getElementById('map-search-input');
  const searchBtn = document.getElementById('map-search-btn');
  searchBtn.addEventListener('click', () => searchMapLocation(searchInput.value));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchMapLocation(searchInput.value);
  });

  document.getElementById('map-gps-btn').addEventListener('click', jumpToGPS);
  document.getElementById('btn-set-primary').addEventListener('click', saveAsPrimaryLocation);

  // Load initial location data
  await updateMapLocation(activeLocation.lat, activeLocation.lon, activeLocation.name);
});

// Initialize Leaflet Map
function initMap() {
  map = L.map('pollutionMap', {
    zoomControl: true,
    scrollWheelZoom: true
  }).setView([activeLocation.lat, activeLocation.lon], 10);

  // High-performance CartoDB Voyager tiles (beautiful environmental colors, zero 403 blocks)
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 19,
    subdomains: 'abcd',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
  }).addTo(map);

  // Map Click Listener to select arbitrary global coordinates
  map.on('click', async (e) => {
    const lat = e.latlng.lat;
    const lon = e.latlng.lng;
    const customName = `Custom Coordinate (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`;
    await updateMapLocation(lat, lon, customName);
  });
}

// Update Location & Query Open-Meteo
async function updateMapLocation(lat, lon, name) {
  activeLocation = { lat, lon, name };

  // Set card loading state
  document.getElementById('selected-location-title').textContent = name;
  document.getElementById('selected-coords-text').textContent = `${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E`;
  document.getElementById('selected-aqi-number').textContent = '--';
  document.getElementById('selected-aqi-category').textContent = 'Loading atmospheric data...';

  try {
    const data = await AirGuardAPI.getCurrentAQI(lat, lon);

    if (data.success) {
      renderMapDetails(data, name);
      placeMarker(lat, lon, data, name);
      map.panTo([lat, lon]);
    } else {
      showToast(data.error || 'Failed to retrieve air quality for this point.', 'error');
    }
  } catch (err) {
    showToast('Network error while querying air quality.', 'error');
  }
}

// Place / Move Pin with Custom Color-coded Popup
function placeMarker(lat, lon, data, name) {
  if (currentMarker) {
    map.removeLayer(currentMarker);
  }

  const aqiVal = data.usAqi !== null ? Math.round(data.usAqi) : 'N/A';
  const color = data.color || '#059669';

  // Custom SVG Leaflet Icon
  const iconHtml = `
    <div style="background-color: ${color}; width: 36px; height: 36px; border-radius: 50%; border: 3px solid white; box-shadow: 0 4px 10px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 13px;">
      ${aqiVal}
    </div>
  `;

  const customIcon = L.divIcon({
    html: iconHtml,
    className: 'custom-map-pin',
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });

  currentMarker = L.marker([lat, lon], { icon: customIcon }).addTo(map);

  const popupContent = `
    <div style="font-family: inherit; min-width: 180px;">
      <h6 style="font-weight: 700; margin-bottom: 4px; color: #0f172a;">${escapeHtml(name)}</h6>
      <div style="color: ${color}; font-weight: 700; font-size: 1.15rem; margin-bottom: 2px;">
        US AQI: ${aqiVal}
      </div>
      <div style="font-size: 0.8rem; color: #64748b; margin-bottom: 6px;">
        ${escapeHtml(data.category)}
      </div>
      <div style="font-size: 0.75rem; border-top: 1px solid #e2e8f0; padding-top: 4px; color: #334155;">
        <strong>PM2.5:</strong> ${data.pollutants?.pm2_5?.value ?? 'N/A'} µg/m³<br>
        <strong>PM10:</strong> ${data.pollutants?.pm10?.value ?? 'N/A'} µg/m³
      </div>
    </div>
  `;

  currentMarker.bindPopup(popupContent).openPopup();
}

// Render Side Card with Real Readings
function renderMapDetails(data, name) {
  document.getElementById('selected-location-title').textContent = name;
  document.getElementById('selected-coords-text').textContent = 
    `Lat: ${data.coordinates.latitude.toFixed(4)}°, Lon: ${data.coordinates.longitude.toFixed(4)}° (${data.coordinates.timezone || 'UTC'})`;

  const aqiVal = data.usAqi !== null ? Math.round(data.usAqi) : '--';
  document.getElementById('selected-aqi-number').textContent = aqiVal;
  document.getElementById('selected-aqi-category').textContent = data.category;
  document.getElementById('selected-aqi-category').style.color = data.color;

  const badge = document.getElementById('selected-badge');
  badge.className = `badge aqi-hero-badge ${data.badgeClass}`;
  badge.textContent = data.category;

  const p = data.pollutants;
  document.getElementById('selected-pm25').textContent = p.pm2_5?.value !== null ? `${p.pm2_5.value} µg/m³` : 'N/A';
  document.getElementById('selected-pm10').textContent = p.pm10?.value !== null ? `${p.pm10.value} µg/m³` : 'N/A';
  document.getElementById('selected-no2').textContent = p.nitrogen_dioxide?.value !== null ? `${p.nitrogen_dioxide.value} µg/m³` : 'N/A';
  document.getElementById('selected-ozone').textContent = p.ozone?.value !== null ? `${p.ozone.value} µg/m³` : 'N/A';
  document.getElementById('selected-co').textContent = p.carbon_monoxide?.value !== null ? `${p.carbon_monoxide.value} µg/m³` : 'N/A';
}

// Search Map Locations
async function searchMapLocation(query) {
  if (!query || query.trim().length < 2) {
    showToast('Type at least 2 characters to search', 'warning');
    return;
  }

  const resultsBox = document.getElementById('map-search-results');
  resultsBox.innerHTML = `<div class="p-2 text-muted small"><span class="spinner-border spinner-border-sm me-1"></span> Searching...</div>`;
  resultsBox.classList.remove('d-none');

  try {
    const res = await AirGuardAPI.searchLocation(query.trim());
    if (res.success && res.results && res.results.length > 0) {
      resultsBox.innerHTML = res.results.map(r => `
        <button type="button" class="list-group-item list-group-item-action py-2" onclick="selectMapSearchResult(${r.latitude}, ${r.longitude}, '${escapeHtml(r.displayName)}')">
          <i class="fa-solid fa-location-dot text-danger me-2"></i><strong>${escapeHtml(r.name)}</strong>, <span class="text-muted small">${escapeHtml(r.admin1)} ${escapeHtml(r.country)}</span>
        </button>
      `).join('');
    } else {
      resultsBox.innerHTML = `<div class="p-2 text-danger small">No locations found.</div>`;
    }
  } catch (e) {
    resultsBox.innerHTML = `<div class="p-2 text-danger small">Search failed.</div>`;
  }
}

function selectMapSearchResult(lat, lon, name) {
  document.getElementById('map-search-results').classList.add('d-none');
  document.getElementById('map-search-input').value = name;
  updateMapLocation(lat, lon, name);
}

// Jump to Browser GPS with Explicit Permission
async function jumpToGPS() {
  const btn = document.getElementById('map-gps-btn');
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Locating...`;

  try {
    const coords = await requestUserCoordinates();
    const gpsName = `GPS Location (${coords.latitude.toFixed(3)}°, ${coords.longitude.toFixed(3)}°)`;
    showToast('GPS position received with permission.', 'success');
    await updateMapLocation(coords.latitude, coords.longitude, gpsName);
  } catch (err) {
    showToast(err.message, 'warning');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-crosshairs text-primary me-1"></i> Jump to GPS`;
  }
}

// Save Selected Location as Primary Profile Location
async function saveAsPrimaryLocation() {
  if (!Auth.isLoggedIn()) {
    showToast('Please log in to save default locations to your profile.', 'warning');
    return;
  }

  const btn = document.getElementById('btn-set-primary');
  btn.disabled = true;

  try {
    const res = await AirGuardAPI.updateProfile({
      city: activeLocation.name.split(',')[0],
      latitude: activeLocation.lat,
      longitude: activeLocation.lon
    });

    if (res.success) {
      Auth.setUser(res.user);
      showToast('Updated default profile location successfully!', 'success');
    } else {
      showToast(res.error || 'Failed to update profile.', 'error');
    }
  } catch (e) {
    showToast('Failed to save profile location.', 'error');
  } finally {
    btn.disabled = false;
  }
}

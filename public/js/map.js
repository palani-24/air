/**
 * AirGuard AI - Interactive Leaflet Pollution Map
 */

let map = null;
let currentMarker = null;
let activeLocation = { ...getProfileLocation(Auth.getUser()) };

document.addEventListener('DOMContentLoaded', async () => {
  initMap();

  const searchInput = document.getElementById('map-search-input');
  const searchBtn = document.getElementById('map-search-btn');
  searchBtn.addEventListener('click', () => searchMapLocation(searchInput.value));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchMapLocation(searchInput.value);
  });

  document.getElementById('map-gps-btn').addEventListener('click', jumpToGPS);
  document.getElementById('btn-set-primary').addEventListener('click', saveAsPrimaryLocation);

  await updateMapLocation(activeLocation.lat, activeLocation.lon, activeLocation.name, activeLocation.city);
});

function initMap() {
  map = L.map('pollutionMap', { zoomControl: true, scrollWheelZoom: true })
    .setView([activeLocation.lat, activeLocation.lon], 10);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 19,
    subdomains: 'abcd',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
  }).addTo(map);

  map.on('click', async (e) => {
    const lat = e.latlng.lat;
    const lon = e.latlng.lng;
    await updateMapLocation(lat, lon, `Custom coordinate (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`);
  });
}

function pollutantText(pollutant) {
  if (!pollutant || pollutant.value === null || pollutant.value === undefined) return 'N/A';
  return `${pollutant.value} µg/m³`;
}

async function updateMapLocation(lat, lon, name, city = null) {
  activeLocation = { lat, lon, name, city };
  const aiLink = document.getElementById('btn-consult-ai');
  if (aiLink) {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      city: city || name
    });
    aiLink.href = `/ai-assistant.html?${params.toString()}`;
  }

  document.getElementById('selected-location-title').textContent = name;
  document.getElementById('selected-coords-text').textContent =
    `${formatCoordinate(lat, 'N', 'S')}, ${formatCoordinate(lon, 'E', 'W')}`;
  document.getElementById('selected-aqi-number').textContent = '--';
  document.getElementById('selected-aqi-category').textContent = 'Loading measured data...';

  try {
    const data = await AirGuardAPI.getCurrentAQI(lat, lon);
    if (data.success) {
      renderMapDetails(data, name);
      placeMarker(lat, lon, data, name);
      map.panTo([lat, lon]);
    } else {
      showToast(data.error || 'Live air quality data is unavailable for this point.', 'error');
    }
  } catch (_err) {
    showToast('Network error while querying the air quality service.', 'error');
  }
}

function placeMarker(lat, lon, data, name) {
  if (currentMarker) map.removeLayer(currentMarker);

  const aqiVal = formatMeasurement(data.usAqi, 0);
  const color = safeColor(data.color);

  const iconHtml = `
    <div style="background-color: ${color}; width: 36px; height: 36px; border-radius: 50%; border: 3px solid white; box-shadow: 0 4px 10px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 13px;">
      ${escapeHtml(aqiVal)}
    </div>
  `;
  currentMarker = L.marker([lat, lon], {
    icon: L.divIcon({ html: iconHtml, className: 'custom-map-pin', iconSize: [36, 36], iconAnchor: [18, 18] })
  }).addTo(map);

  const pm25 = pollutantText(data.pollutants?.pm2_5);
  const pm10 = pollutantText(data.pollutants?.pm10);
  const popup = document.createElement('div');
  popup.style.fontFamily = 'inherit';
  popup.style.minWidth = '180px';

  const heading = document.createElement('h6');
  heading.style.marginBottom = '4px';
  heading.textContent = name;

  const aqi = document.createElement('div');
  aqi.style.color = color;
  aqi.style.fontWeight = '700';
  aqi.textContent = `US AQI: ${aqiVal}`;

  const category = document.createElement('div');
  category.style.fontSize = '0.8rem';
  category.style.color = '#64748b';
  category.textContent = data.category || 'Data Unavailable';

  const pollutants = document.createElement('div');
  pollutants.style.fontSize = '0.75rem';
  pollutants.textContent = `PM2.5: ${pm25} | PM10: ${pm10}`;

  popup.append(heading, aqi, category, pollutants);
  currentMarker.bindPopup(popup).openPopup();
}

function renderMapDetails(data, name) {
  document.getElementById('selected-location-title').textContent = name;
  const coords = data.coordinates || {};
  document.getElementById('selected-coords-text').textContent =
    `${formatCoordinate(coords.latitude, 'N', 'S')}, ${formatCoordinate(coords.longitude, 'E', 'W')} (${coords.timezone || 'timezone N/A'})`;

  const aqiVal = formatMeasurement(data.usAqi, 0);
  document.getElementById('selected-aqi-number').textContent = aqiVal;
  document.getElementById('selected-aqi-category').textContent = data.category || 'Data Unavailable';
  document.getElementById('selected-aqi-category').style.color = safeColor(data.color);

  const badge = document.getElementById('selected-badge');
  badge.className = `badge aqi-hero-badge ${data.badgeClass || ''}`;
  badge.textContent = data.category || 'Data Unavailable';

  document.getElementById('selected-pm25').textContent = pollutantText(data.pollutants?.pm2_5);
  document.getElementById('selected-pm10').textContent = pollutantText(data.pollutants?.pm10);
  document.getElementById('selected-no2').textContent = pollutantText(data.pollutants?.nitrogen_dioxide);
  document.getElementById('selected-ozone').textContent = pollutantText(data.pollutants?.ozone);
  document.getElementById('selected-co').textContent = pollutantText(data.pollutants?.carbon_monoxide);
}

async function searchMapLocation(query) {
  if (!query || query.trim().length < 2) {
    showToast('Type at least 2 characters to search.', 'warning');
    return;
  }

  const resultsBox = document.getElementById('map-search-results');
  resultsBox.replaceChildren();
  const loading = document.createElement('div');
  loading.className = 'p-2 text-muted small';
  loading.textContent = 'Searching...';
  resultsBox.appendChild(loading);
  resultsBox.classList.remove('d-none');

  try {
    const res = await AirGuardAPI.searchLocation(query.trim());
    resultsBox.replaceChildren();
    if (res.success && Array.isArray(res.results) && res.results.length > 0) {
      for (const result of res.results) {
        if (!Number.isFinite(Number(result.latitude)) || !Number.isFinite(Number(result.longitude))) continue;
        resultsBox.appendChild(createSearchResultButton(result, selectMapSearchResult, (r) => `
          <i class="fa-solid fa-location-dot text-danger me-2" aria-hidden="true"></i>
          <strong>${escapeHtml(r.name)}</strong>,
          <span class="text-muted small">${escapeHtml(r.admin1)} ${escapeHtml(r.country)}</span>
        `));
      }
    } else {
      const empty = document.createElement('div');
      empty.className = 'p-2 text-muted small';
      empty.textContent = 'No locations found.';
      resultsBox.appendChild(empty);
    }
  } catch (_err) {
    const error = document.createElement('div');
    error.className = 'p-2 text-danger small';
    error.textContent = 'Location search is temporarily unavailable.';
    resultsBox.replaceChildren(error);
  }
}

function selectMapSearchResult(result) {
  document.getElementById('map-search-results').classList.add('d-none');
  document.getElementById('map-search-input').value = result.displayName || result.name;
  activeLocation.city = result.name;
  updateMapLocation(Number(result.latitude), Number(result.longitude), result.displayName || result.name, result.name);
}

async function jumpToGPS() {
  const btn = document.getElementById('map-gps-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span> Locating...';

  try {
    const coords = await requestUserCoordinates();
    const gpsName = `GPS Location (${coords.latitude.toFixed(3)}°, ${coords.longitude.toFixed(3)}°)`;
    showToast('GPS position received with permission.', 'success');
    await updateMapLocation(coords.latitude, coords.longitude, gpsName);
  } catch (err) {
    showToast(err.message, 'warning');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-crosshairs text-primary me-1" aria-hidden="true"></i> Jump to GPS';
  }
}

async function saveAsPrimaryLocation() {
  if (!Auth.isLoggedIn()) {
    showToast('Please log in to save a default location to your profile.', 'warning');
    return;
  }

  const btn = document.getElementById('btn-set-primary');
  btn.disabled = true;

  try {
    const city = activeLocation.city
      || (activeLocation.isDefault ? DEFAULT_LOCATION.city : String(activeLocation.name).split('(')[0].trim());
    const res = await AirGuardAPI.updateProfile({
      city: city || DEFAULT_LOCATION.city,
      latitude: activeLocation.lat,
      longitude: activeLocation.lon
    });

    if (res.success) {
      Auth.setUser(res.user);
      activeLocation.isDefault = false;
      showToast('Default profile location updated.', 'success');
    } else {
      showToast(res.error || 'Failed to update profile.', 'error');
    }
  } catch (_err) {
    showToast('Failed to save profile location.', 'error');
  } finally {
    btn.disabled = false;
  }
}

/**
 * Optional AI guidance for indoor air. Static scientific guidance remains.
 */
let indoorContext = { aqi: null, pm25: null, city: '' };

document.addEventListener('DOMContentLoaded', async () => {
  await loadIndoorContext();
  document.getElementById('btn-indoor-ai')?.addEventListener('click', loadIndoorGuidance);
});

async function loadIndoorContext() {
  const loc = getProfileLocation(Auth.getUser());
  indoorContext.city = loc.name || '';
  try {
    const data = await AirGuardAPI.getCurrentAQI(loc.lat, loc.lon);
    if (data.success) {
      indoorContext.aqi = Number.isFinite(Number(data.usAqi)) ? Number(data.usAqi) : null;
      indoorContext.pm25 = Number.isFinite(Number(data.pollutants?.pm2_5?.value)) ? Number(data.pollutants.pm2_5.value) : null;
      const ctx = document.getElementById('indoor-ai-context');
      if (ctx) ctx.textContent = 'Context: ' + indoorContext.city + ' · AQI ' + formatMeasurement(indoorContext.aqi, 0) + ' · PM2.5 ' + formatMeasurement(indoorContext.pm25, 1) + ' µg/m³';
    } else {
      markIndoorContextUnavailable();
    }
  } catch (_err) {
    markIndoorContextUnavailable();
  }
}

function markIndoorContextUnavailable() {
  indoorContext.aqi = null;
  indoorContext.pm25 = null;
  const ctx = document.getElementById('indoor-ai-context');
  if (ctx) ctx.textContent = 'Context: ' + (indoorContext.city || 'Selected location') + ' · live measurements unavailable';
}

async function loadIndoorGuidance() {
  const btn = document.getElementById('btn-indoor-ai');
  const status = document.getElementById('indoor-ai-status');
  const container = document.getElementById('indoor-ai-results');
  if (!btn || !container) return;
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>Loading...';
  if (status) status.textContent = 'Requesting optional AI guidance...';
  try {
    const res = await AirGuardAPI.getGuidance({
      focus: 'indoor',
      language: Auth.getUser()?.language || 'en',
      aqi: indoorContext.aqi,
      pm25: indoorContext.pm25,
      city: indoorContext.city
    });
    if (res.success && Array.isArray(res.guidance) && res.guidance.length > 0) {
      renderIndoorGuidance(res.guidance.slice(0, 4));
      if (status) status.textContent = 'AI-generated guidance (optional). Verify with local health guidance.';
    } else {
      renderIndoorUnavailable(res.error || 'AI guidance is unavailable.', res.code);
      if (status) status.textContent = 'AI guidance unavailable';
    }
  } catch (_err) {
    renderIndoorUnavailable('AI guidance is unavailable right now.');
    if (status) status.textContent = 'AI guidance unavailable';
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

function renderIndoorGuidance(items) {
  const container = document.getElementById('indoor-ai-results');
  container.innerHTML = items.map(item =>
    '<div class="col-md-6">' +
      '<div class="p-3 rounded-3 bg-light border h-100">' +
        '<h6 class="fw-bold small mb-1">' + escapeHtml(item.title || 'Guidance') + '</h6>' +
        '<p class="small text-muted mb-2">' + escapeHtml(item.detail || '') + '</p>' +
        '<p class="small mb-0"><strong class="text-success">Why:</strong> <span class="text-muted">' + escapeHtml(item.why || '') + '</span></p>' +
      '</div>' +
    '</div>'
  ).join('');
}

function renderIndoorUnavailable(reason, code) {
  const container = document.getElementById('indoor-ai-results');
  const msg = code === 'MISSING_API_KEY'
    ? 'Optional AI guidance is not configured on this server. The static indoor air guidance above remains available.'
    : (reason || 'AI guidance is unavailable right now.');
  container.innerHTML = '<div class="col-12"><div class="alert alert-secondary mb-0" role="status"><i class="fa-solid fa-circle-info me-2" aria-hidden="true"></i>' + escapeHtml(msg) + '</div></div>';
}

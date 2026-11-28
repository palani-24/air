/**
 * Optional AI guidance for family safety. Static scientific guidance remains.
 */
let familyContext = { aqi: null, pm25: null, city: '' };

document.addEventListener('DOMContentLoaded', async () => {
  await loadFamilyContext();
  document.getElementById('btn-family-ai')?.addEventListener('click', loadFamilyGuidance);
});

async function loadFamilyContext() {
  const loc = getProfileLocation(Auth.getUser());
  familyContext.city = loc.name || '';
  try {
    const data = await AirGuardAPI.getCurrentAQI(loc.lat, loc.lon);
    if (data.success) {
      familyContext.aqi = Number.isFinite(Number(data.usAqi)) ? Number(data.usAqi) : null;
      familyContext.pm25 = Number.isFinite(Number(data.pollutants?.pm2_5?.value)) ? Number(data.pollutants.pm2_5.value) : null;
      const ctx = document.getElementById('family-ai-context');
      if (ctx) ctx.textContent = 'Context: ' + familyContext.city + ' · AQI ' + formatMeasurement(familyContext.aqi, 0) + ' · PM2.5 ' + formatMeasurement(familyContext.pm25, 1) + ' µg/m³';
    } else {
      markFamilyContextUnavailable();
    }
  } catch (_err) {
    markFamilyContextUnavailable();
  }
}

function markFamilyContextUnavailable() {
  familyContext.aqi = null;
  familyContext.pm25 = null;
  const ctx = document.getElementById('family-ai-context');
  if (ctx) ctx.textContent = 'Context: ' + (familyContext.city || 'Selected location') + ' · live measurements unavailable';
}

async function loadFamilyGuidance() {
  const btn = document.getElementById('btn-family-ai');
  const status = document.getElementById('family-ai-status');
  const container = document.getElementById('family-ai-results');
  if (!btn || !container) return;
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>Loading...';
  if (status) status.textContent = 'Requesting optional AI guidance...';
  try {
    const res = await AirGuardAPI.getGuidance({
      focus: 'family',
      language: Auth.getUser()?.language || 'en',
      aqi: familyContext.aqi,
      pm25: familyContext.pm25,
      city: familyContext.city
    });
    if (res.success && Array.isArray(res.guidance) && res.guidance.length > 0) {
      renderFamilyGuidance(res.guidance.slice(0, 4));
      if (status) status.textContent = 'AI-generated guidance (optional). Verify with local health guidance.';
    } else {
      renderFamilyUnavailable(res.error || 'AI guidance is unavailable.', res.code);
      if (status) status.textContent = 'AI guidance unavailable';
    }
  } catch (_err) {
    renderFamilyUnavailable('AI guidance is unavailable right now.');
    if (status) status.textContent = 'AI guidance unavailable';
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

function renderFamilyGuidance(items) {
  const container = document.getElementById('family-ai-results');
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

function renderFamilyUnavailable(reason, code) {
  const container = document.getElementById('family-ai-results');
  const msg = code === 'MISSING_API_KEY'
    ? 'Optional AI guidance is not configured on this server. The static family safety guidance above remains available.'
    : (reason || 'AI guidance is unavailable right now.');
  container.innerHTML = '<div class="col-12"><div class="alert alert-secondary mb-0" role="status"><i class="fa-solid fa-circle-info me-2" aria-hidden="true"></i>' + escapeHtml(msg) + '</div></div>';
}

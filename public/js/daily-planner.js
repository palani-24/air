/**
 * AirGuard AI - Daily Routine Planner Controller
 *
 * Measurements are null until the real air-quality API responds. If the AI
 * endpoint is unavailable we show a clearly labelled generic guidance notice
 * instead of a fabricated "scientifically analysed" plan.
 */

let plannerContext = {
  aqi: null,
  pm25: null,
  city: '',
  lifestyle: null
};

document.addEventListener('DOMContentLoaded', async () => {
  const location = getProfileLocation(Auth.getUser());
  plannerContext.city = location.name;

  const user = Auth.getUser();
  if (user?.lifestyle) {
    plannerContext.lifestyle = user.lifestyle;
    const select = document.getElementById('plannerLifestyle');
    if (select) select.value = user.lifestyle;
  }
  plannerContext.coordinates = location;

  await loadPlannerAQI();
  document.getElementById('planner-form').addEventListener('submit', handleGeneratePlan);
});

async function loadPlannerAQI() {
  const loc = plannerContext.coordinates || getProfileLocation(Auth.getUser());
  try {
    const data = await AirGuardAPI.getCurrentAQI(loc.lat, loc.lon);
    if (data.success) {
      plannerContext.aqi = Number.isFinite(data.usAqi) ? data.usAqi : null;
      plannerContext.pm25 = data.pollutants?.pm2_5?.value ?? null;

      const tag = document.getElementById('planner-aqi-tag');
      if (tag) {
        tag.className = `badge aqi-hero-badge ${data.badgeClass || 'badge-secondary'}`;
        const aqi = formatMeasurement(plannerContext.aqi, 0);
        tag.textContent = plannerContext.aqi === null
          ? 'Current AQI unavailable'
          : `Current AQI: ${aqi} (${data.category})`;
      }
      return;
    }
    markAqiUnavailable();
  } catch (_err) {
    markAqiUnavailable();
  }
}

function markAqiUnavailable() {
  plannerContext.aqi = null;
  plannerContext.pm25 = null;
  const tag = document.getElementById('planner-aqi-tag');
  if (tag) {
    tag.className = 'badge badge-secondary';
    tag.textContent = 'Live AQI unavailable';
  }
}

async function handleGeneratePlan(e) {
  e.preventDefault();

  const wakeTime = document.getElementById('wakeTime').value;
  const schedule = document.getElementById('workSchedule').value;
  const travelMode = document.getElementById('travelMode').value;
  const outdoorActivity = document.getElementById('outdoorActivity').value;
  const lifestyle = document.getElementById('plannerLifestyle').value;

  const btn = document.getElementById('btn-generate-plan');
  const btnText = document.getElementById('gen-text');
  const btnSpinner = document.getElementById('gen-spinner');
  const emptyState = document.getElementById('plan-empty-state');
  const resultsContainer = document.getElementById('plan-results-container');
  const statusBadge = document.getElementById('plan-status-badge');

  btn.disabled = true;
  btnText.classList.add('d-none');
  btnSpinner.classList.remove('d-none');
  statusBadge.textContent = 'Requesting a personalised plan...';

  try {
    const res = await AirGuardAPI.getDailyPlan({
      wakeTime,
      schedule,
      travelMode,
      outdoorActivity,
      location: plannerContext.city,
      lifestyle,
      aqi: plannerContext.aqi,
      pm25: plannerContext.pm25,
      language: Auth.getUser()?.language || 'en'
    });

    if (res.success && Array.isArray(res.dailyPlan) && res.dailyPlan.length > 0) {
      renderPlanItems(res.dailyPlan);
      emptyState.classList.add('d-none');
      resultsContainer.classList.remove('d-none');
      const hasAqi = Number.isFinite(Number(plannerContext.aqi));
      const hasPm25 = Number.isFinite(Number(plannerContext.pm25));
      statusBadge.textContent = hasAqi || hasPm25
        ? 'AI-generated plan (based on available measurements)'
        : 'AI-generated plan (live measurements unavailable)';
      showToast('Personalised plan generated.', 'success');
    } else {
      renderUnavailableState(res.error);
      emptyState.classList.add('d-none');
      resultsContainer.classList.remove('d-none');
      statusBadge.textContent = 'Plan unavailable';
      showToast(res.error || 'A personalised plan could not be generated.', 'warning');
    }
  } catch (_err) {
    renderUnavailableState('The planning service could not be reached.');
    emptyState.classList.add('d-none');
    resultsContainer.classList.remove('d-none');
    statusBadge.textContent = 'Plan unavailable';
  } finally {
    btn.disabled = false;
    btnText.classList.remove('d-none');
    btnSpinner.classList.add('d-none');
  }
}

function renderPlanItems(plan) {
  const container = document.getElementById('plan-results-container');
  const icons = [
    'fa-sun text-warning',
    'fa-train-subway text-primary',
    'fa-briefcase text-info',
    'fa-house-chimney text-success',
    'fa-moon text-primary'
  ];

  container.innerHTML = plan.map((item, index) => `
    <div class="card-custom p-3 mb-3 border-start border-4 border-success">
      <div class="d-flex align-items-center gap-2 mb-2">
        <i class="fa-solid ${escapeHtml(icons[index % icons.length])} fs-5" aria-hidden="true"></i>
        <h6 class="fw-bold mb-0">${escapeHtml(item.period)}</h6>
      </div>
      <p class="small fw-semibold mb-2">${escapeHtml(item.recommendation)}</p>
      <div class="p-2 rounded bg-light border small">
        <strong class="text-success"><i class="fa-solid fa-microscope me-1" aria-hidden="true"></i>Scientific rationale (WHY):</strong>
        <p class="text-muted mb-0 mt-1">${escapeHtml(item.why)}</p>
      </div>
    </div>
  `).join('');
}

/** Honest failure state: no invented numbers, no pseudo-scientific template. */
function renderUnavailableState(reason) {
  const container = document.getElementById('plan-results-container');
  const aqiLabel = plannerContext.aqi === null
    ? 'No live AQI measurement was available for this request.'
    : `Live AQI at request time: ${formatMeasurement(plannerContext.aqi, 0)}.`;

  container.innerHTML = `
    <div class="card-custom p-4 border-start border-4 border-secondary" role="status">
      <h5 class="fw-bold mb-2"><i class="fa-solid fa-circle-info me-2" aria-hidden="true"></i>Personalised plan unavailable</h5>
      <p class="text-muted mb-2">${escapeHtml(reason || 'The AI service did not return a plan.')}</p>
      <p class="text-muted mb-2">${escapeHtml(aqiLabel)} No substitute measurements or generated routine are displayed.</p>
      <p class="small text-muted mb-0">Until the service is available, follow your local health advisory, keep windows closed during high-smog periods, use a properly fitted respirator outdoors, and reduce strenuous activity when official guidance advises it.</p>
    </div>
  `;
}

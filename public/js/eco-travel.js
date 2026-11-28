/**
 * AirGuard AI - Eco Travel Calculator Controller
 */

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('travel-form');
  form?.addEventListener('submit', handleCalculateTrip);

  // No fabricated default trip on load; wait for user input.
  renderEmptyState();
});

function renderEmptyState() {
  const tripHeader = document.getElementById('trip-header-summary');
  if (tripHeader) tripHeader.textContent = 'Enter a trip to compare modes';
  const baseline = document.getElementById('baseline-kg-display');
  if (baseline) baseline.textContent = '--';
  const container = document.getElementById('alternatives-list');
  if (container) {
    container.innerHTML = `
      <div class="p-4 text-center text-muted border rounded-3 bg-light" role="status">
        <i class="fa-solid fa-route fs-3 mb-2" aria-hidden="true"></i>
        <h6 class="fw-bold mb-1">Enter a trip to compare modes</h6>
        <p class="small mb-0">Add a start point, destination, and distance, then calculate to see estimated tailpipe emissions by mode.</p>
      </div>
    `;
  }
}

function handleCalculateTrip(e) {
  e.preventDefault();
  const start = String(document.getElementById('startLocation')?.value || '').trim();
  const dest = String(document.getElementById('destination')?.value || '').trim();
  const parsed = Number(document.getElementById('distanceKm')?.value);
  if (!Number.isFinite(parsed) || parsed < 0.5) {
    showToast('Enter a valid trip distance of at least 0.5 km.', 'warning');
    return;
  }
  calculateTrip(parsed, start, dest);
}

async function calculateTrip(dist, start, dest) {
  const distanceKm = Number(dist);
  const tripHeader = document.getElementById('trip-header-summary');
  if (tripHeader) tripHeader.textContent = `${escapeHtml(distanceKm.toFixed(1))} km Trip (${escapeHtml(start || 'Origin')} → ${escapeHtml(dest || 'Destination')})`;

  try {
    const res = await AirGuardAPI.compareTravel({
      startLocation: start,
      destination: dest,
      distanceKm
    });

    if (res.success) {
      renderComparisonResults(res);
    } else {
      clearComparisonResults(res.error);
      showToast(res.error || 'Comparison unavailable', 'error');
    }
  } catch (err) {
    clearComparisonResults('Comparison service unavailable.');
    showToast('Failed to calculate travel comparison', 'error');
  }
}

function clearComparisonResults(reason) {
  const baseline = document.getElementById('baseline-kg-display');
  if (baseline) baseline.textContent = '--';
  const container = document.getElementById('alternatives-list');
  if (container) {
    container.innerHTML = `<p class="text-muted small" role="status">${escapeHtml(reason || 'No comparison data available.')}</p>`;
  }
}

function renderComparisonResults(data) {
  const baselineKgEl = document.getElementById('baseline-kg-display');
  const total = Number(data.baseline?.totalEmissionsKg);
  if (baselineKgEl) baselineKgEl.textContent = Number.isFinite(total) ? total.toFixed(2) : '--';

  const container = document.getElementById('alternatives-list');
  if (!container) return;

  const icons = {
    carpool: 'fa-users text-warning',
    electric_vehicle: 'fa-bolt text-primary',
    public_transport: 'fa-train-subway text-success',
    cycle: 'fa-bicycle text-success',
    walk: 'fa-person-walking text-success',
    baseline_petrol_car: 'fa-car text-danger'
  };

  // Filter out baseline from the alternatives list
  const alts = Array.isArray(data.comparisons)
    ? data.comparisons.filter(c => c.modeId !== 'baseline_petrol_car')
    : [];
  if (alts.length === 0) {
    container.innerHTML = '<p class="text-muted small mb-0">Travel comparison data is unavailable.</p>';
    return;
  }

  container.innerHTML = alts.map(item => {
    const factor = Number(item.factorGramsPerKm);
    const emissions = Number(item.emissionsKg);
    const reduction = Number(item.percentReduction);
    const saved = Number(item.savedVsBaselineKg);
    return `
      <div class="card-custom p-3 mb-2 d-flex align-items-center justify-content-between">
        <div class="d-flex align-items-center gap-3">
          <div class="rounded-circle p-2 bg-light border">
            <i class="fa-solid ${icons[item.modeId] || 'fa-leaf'} fs-5" aria-hidden="true"></i>
          </div>
          <div>
            <strong class="d-block text-dark small">${escapeHtml(item.name)}</strong>
            <span class="small text-muted">Factor: ${escapeHtml(Number.isFinite(factor) ? factor.toFixed(0) : '--')} g CO2/km &bull; Trip footprint: ${escapeHtml(Number.isFinite(emissions) ? emissions.toFixed(2) : '--')} kg</span>
          </div>
        </div>
        
        <div class="text-end">
          <span class="badge bg-success-subtle text-success small fw-bold">
            -${escapeHtml(Number.isFinite(reduction) ? reduction.toFixed(0) : '0')}% Emissions
          </span>
          <div class="small fw-bold text-dark mt-1">Saves ${escapeHtml(Number.isFinite(saved) ? saved.toFixed(2) : '--')} kg CO2</div>
        </div>
      </div>
    `;
  }).join('');
}

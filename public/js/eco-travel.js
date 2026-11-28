/**
 * AirGuard AI - Eco Travel Calculator Controller
 */

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('travel-form');
  form.addEventListener('submit', handleCalculateTrip);

  // Run initial calculation with default values
  calculateTrip(12, 'Home', 'Office / University');
});

function handleCalculateTrip(e) {
  e.preventDefault();
  const start = document.getElementById('startLocation').value.trim();
  const dest = document.getElementById('destination').value.trim();
  const dist = parseFloat(document.getElementById('distanceKm').value) || 10;
  calculateTrip(dist, start, dest);
}

async function calculateTrip(dist, start, dest) {
  const tripHeader = document.getElementById('trip-header-summary');
  if (tripHeader) tripHeader.textContent = `${dist} km Trip (${escapeHtml(start)} → ${escapeHtml(dest)})`;

  try {
    const res = await AirGuardAPI.compareTravel({
      startLocation: start,
      destination: dest,
      distanceKm: dist
    });

    if (res.success) {
      renderComparisonResults(res);
    }
  } catch (err) {
    showToast('Failed to calculate travel comparison', 'error');
  }
}

function renderComparisonResults(data) {
  const baselineKgEl = document.getElementById('baseline-kg-display');
  if (baselineKgEl) baselineKgEl.textContent = data.baseline.totalEmissionsKg.toFixed(2);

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
  const alts = data.comparisons.filter(c => c.modeId !== 'baseline_petrol_car');

  container.innerHTML = alts.map(item => `
    <div class="card-custom p-3 mb-2 d-flex align-items-center justify-content-between">
      <div class="d-flex align-items-center gap-3">
        <div class="rounded-circle p-2 bg-light border">
          <i class="fa-solid ${icons[item.modeId] || 'fa-leaf'} fs-5"></i>
        </div>
        <div>
          <strong class="d-block text-dark small">${escapeHtml(item.name)}</strong>
          <span class="small text-muted">Factor: ${item.factorGramsPerKm} g CO2/km &bull; Trip footprint: ${item.emissionsKg} kg</span>
        </div>
      </div>
      
      <div class="text-end">
        <span class="badge bg-success-subtle text-success small fw-bold">
          -${item.percentReduction}% Emissions
        </span>
        <div class="small fw-bold text-dark mt-1">Saves ${item.savedVsBaselineKg} kg CO2</div>
      </div>
    </div>
  `).join('');
}

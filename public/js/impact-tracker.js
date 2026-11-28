/**
 * AirGuard AI - Environmental Impact Tracker Controller
 */

let weeklyChart = null;
let applyDistanceMode = () => {};

document.addEventListener('DOMContentLoaded', async () => {
  // Check auth
  if (!Auth.isLoggedIn()) {
    Auth.requireAuth();
    return;
  }

  // Adjust distance input visibility based on action type
  const actTypeSelect = document.getElementById('actType');
  const distGroup = document.getElementById('distance-group');
  const distLabel = document.getElementById('actDistLabel');
  const distInput = document.getElementById('actDist');
  applyDistanceMode = () => {
    const val = actTypeSelect?.value;
    if (!distGroup || !distInput || !distLabel) return;
    if (val === 'tree_planted' || val === 'air_filter_maintained') {
      distGroup.classList.add('d-none');
      distInput.value = '0';
      distLabel.textContent = 'Distance Traveled (Kilometers)';
    } else {
      distGroup.classList.remove('d-none');
      distLabel.textContent = val === 'work_from_home'
        ? 'Avoided Commute Distance (Kilometers)'
        : 'Distance Traveled (Kilometers)';
    }
  };
  if (actTypeSelect) actTypeSelect.addEventListener('change', applyDistanceMode);
  applyDistanceMode();

  // Modal form submit
  document.getElementById('activity-modal-form').addEventListener('submit', handleLogActivity);

  // Load summary and history
  await loadTrackerData();
});

async function loadTrackerData() {
  await Promise.all([
    loadSummary(),
    loadHistory()
  ]);
}

async function loadSummary() {
  try {
    const res = await AirGuardAPI.getEcoSummary();
    if (res.success && res.summary) {
      const s = res.summary;
      document.getElementById('kpi-total-co2').textContent = Number(s.totalSavedCo2Kg || 0).toFixed(2);
      document.getElementById('kpi-eco-score').textContent = Number(s.totalEcoScore || 0);
      document.getElementById('kpi-clean-dist').textContent = Number(s.totalDistanceKm || 0).toFixed(1);
      document.getElementById('kpi-action-count').textContent = Number(s.totalActivitiesLogged || 0);

      renderWeeklyChart(s.weeklyChart);
    } else {
      markSummaryUnavailable();
    }
  } catch (_err) {
    markSummaryUnavailable();
  }
}

function markSummaryUnavailable() {
  ['kpi-total-co2', 'kpi-eco-score', 'kpi-clean-dist', 'kpi-action-count'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = '--';
  });
}

async function loadHistory() {
  const tableBody = document.getElementById('activity-table-body');
  try {
    const res = await AirGuardAPI.getEcoHistory(50);
    if (res.success && res.activities && res.activities.length > 0) {
      const rows = res.activities.map(act => {
        const d = new Date(act.date || act.createdAt);
        const dateLabel = Number.isNaN(d.getTime()) ? '--' : d.toLocaleDateString();
        const distanceKm = Number(act.distanceKm);
        const savedKg = Number(act.savedEmissionsKg);
        const scorePts = Number(act.ecoScorePoints);
        return `
          <tr>
            <td><span class="text-muted">${escapeHtml(dateLabel)}</span></td>
            <td><strong>${escapeHtml(formatActionName(act.actionType))}</strong></td>
            <td>${Number.isFinite(distanceKm) && distanceKm > 0 ? `${escapeHtml(distanceKm.toFixed(1))} km` : '--'}</td>
            <td><span class="text-success fw-bold">${escapeHtml((Number.isFinite(savedKg) ? savedKg : 0).toFixed(2))} kg</span></td>
            <td><span class="badge bg-primary-subtle text-primary">+${escapeHtml(String(Number.isFinite(scorePts) ? scorePts : 0))} pts</span></td>
            <td><span class="text-muted small">${escapeHtml(act.notes || '')}</span></td>
          </tr>
        `;
      }).join('');
      tableBody.innerHTML = rows;
    } else {
      tableBody.innerHTML = `
        <tr>
          <td colspan="6" class="text-center py-4 text-muted">
            No eco activities recorded yet. Click "Record Clean Action" to begin logging your avoided emissions!
          </td>
        </tr>
      `;
    }
  } catch (err) {
    tableBody.innerHTML = `<tr><td colspan="6" class="text-danger text-center">Failed to load activity history.</td></tr>`;
  }
}

function renderWeeklyChart(weekly) {
  const ctx = document.getElementById('weeklyProgressChart');
  if (!ctx || !weekly) return;
  if (typeof Chart === 'undefined') {
    console.warn('Chart.js unavailable; skipping weekly impact chart.');
    return;
  }

  if (weeklyChart) {
    try { weeklyChart.destroy(); } catch (_err) { /* ignore chart cleanup errors */ }
  }

  weeklyChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: weekly.labels,
      datasets: [
        {
          label: 'Estimated Avoided CO2 (kg)',
          data: weekly.savingsKg,
          backgroundColor: 'rgba(16, 185, 129, 0.7)',
          borderColor: '#10b981',
          borderWidth: 1,
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.parsed.y} kg avoided tailpipe CO2`
          }
        }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          beginAtZero: true,
          title: { display: true, text: 'CO2 Saved (kg)' }
        }
      }
    }
  });
}

async function handleLogActivity(e) {
  e.preventDefault();
  const actType = document.getElementById('actType')?.value;
  const noDistanceActions = ['tree_planted', 'air_filter_maintained'];
  const rawDist = Number.parseFloat(document.getElementById('actDist')?.value);
  const dist = noDistanceActions.includes(actType)
    ? 0
    : (Number.isFinite(rawDist) && rawDist >= 0 ? rawDist : 0);
  const notes = String(document.getElementById('actNotes')?.value || '').trim();
  const btn = document.getElementById('btn-save-act');

  if (actType === 'work_from_home' && dist <= 0) {
    showToast('Enter the commute distance you avoided; no distance means no claimed saving.', 'warning');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Saving...';
  }

  let saved = false;
  try {
    const res = await AirGuardAPI.logActivity({
      actionType: actType,
      distanceKm: dist,
      notes
    });

    if (res.success) {
      saved = true;
      showToast(res.message || 'Eco activity recorded successfully!', 'success');

      // Close modal; UI cleanup failures must not turn a successful save into an error.
      try {
        const modalEl = document.getElementById('logActivityModal');
        const modal = window.bootstrap?.Modal?.getInstance(modalEl);
        if (modal) modal.hide();
      } catch (modalErr) {
        console.warn('Modal cleanup failed after successful save:', modalErr);
      }

      document.getElementById('activity-modal-form')?.reset();
      try { applyDistanceMode(); } catch (_err) { /* ignore */ }
      try { await loadTrackerData(); } catch (refreshErr) {
        console.warn('Activity refresh failed after successful save:', refreshErr);
        showToast('Activity saved, but the tracker view could not be refreshed. Reload to see the latest data.', 'warning');
      }
    } else {
      showToast(res.error || 'Failed to record activity', 'error');
    }
  } catch (err) {
    if (!saved) showToast('Failed to record activity', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Save Activity';
    }
  }
}

function formatActionName(type) {
  const map = {
    walk: 'Walking Trip',
    cycle: 'Bicycle / E-bike Commute',
    public_transport: 'Metro / City Bus',
    carpool: 'Carpooling Ride',
    electric_vehicle: 'EV Commute',
    tree_planted: 'Tree Planted',
    work_from_home: 'Telecommuting (WFH)',
    air_filter_maintained: 'Filter Maintenance'
  };
  return map[type] || type.replace('_', ' ');
}

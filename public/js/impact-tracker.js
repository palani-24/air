/**
 * AirGuard AI - Environmental Impact Tracker Controller
 */

let weeklyChart = null;

document.addEventListener('DOMContentLoaded', async () => {
  // Check auth
  if (!Auth.isLoggedIn()) {
    Auth.requireAuth();
    return;
  }

  // Adjust distance input visibility based on action type
  const actTypeSelect = document.getElementById('actType');
  const distGroup = document.getElementById('distance-group');
  actTypeSelect.addEventListener('change', () => {
    const val = actTypeSelect.value;
    if (val === 'tree_planted' || val === 'air_filter_maintained' || val === 'work_from_home') {
      distGroup.classList.add('d-none');
    } else {
      distGroup.classList.remove('d-none');
    }
  });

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
      document.getElementById('kpi-total-co2').textContent = s.totalSavedCo2Kg.toFixed(2);
      document.getElementById('kpi-eco-score').textContent = s.totalEcoScore;
      document.getElementById('kpi-clean-dist').textContent = s.totalDistanceKm.toFixed(1);
      document.getElementById('kpi-action-count').textContent = s.totalActivitiesLogged;

      renderWeeklyChart(s.weeklyChart);
    }
  } catch (err) {
    console.error('Failed to load eco summary:', err);
  }
}

async function loadHistory() {
  const tableBody = document.getElementById('activity-table-body');
  try {
    const res = await AirGuardAPI.getEcoHistory(50);
    if (res.success && res.activities && res.activities.length > 0) {
      const rows = res.activities.map(act => {
        const d = new Date(act.date || act.createdAt);
        return `
          <tr>
            <td><span class="text-muted">${d.toLocaleDateString()}</span></td>
            <td><strong>${escapeHtml(formatActionName(act.actionType))}</strong></td>
            <td>${act.distanceKm > 0 ? act.distanceKm + ' km' : '--'}</td>
            <td><span class="text-success fw-bold">${act.savedEmissionsKg.toFixed(2)} kg</span></td>
            <td><span class="badge bg-primary-subtle text-primary">+${act.ecoScorePoints} pts</span></td>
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

  if (weeklyChart) {
    weeklyChart.destroy();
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
  const actType = document.getElementById('actType').value;
  const dist = parseFloat(document.getElementById('actDist').value) || 0;
  const notes = document.getElementById('actNotes').value.trim();
  const btn = document.getElementById('btn-save-act');

  btn.disabled = true;
  btn.textContent = 'Saving...';

  try {
    const res = await AirGuardAPI.logActivity({
      actionType: actType,
      distanceKm: dist,
      notes
    });

    if (res.success) {
      showToast(res.message || 'Eco activity recorded successfully!', 'success');
      
      // Close modal
      const modalEl = document.getElementById('logActivityModal');
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();

      // Reset form
      document.getElementById('activity-modal-form').reset();

      // Refresh UI
      await loadTrackerData();
    } else {
      showToast(res.error || 'Failed to record activity', 'error');
    }
  } catch (err) {
    showToast('Failed to record activity', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save Activity';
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

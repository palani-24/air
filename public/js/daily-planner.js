/**
 * AirGuard AI - Daily Routine Planner Controller
 */

let plannerContext = {
  aqi: 175,
  pm25: 84.2,
  city: 'New Delhi',
  lifestyle: 'Active'
};

document.addEventListener('DOMContentLoaded', async () => {
  const user = Auth.getUser();
  if (user) {
    if (user.city) plannerContext.city = user.city;
    if (user.lifestyle) {
      plannerContext.lifestyle = user.lifestyle;
      const select = document.getElementById('plannerLifestyle');
      if (select) select.value = user.lifestyle;
    }
  }

  // Load real atmospheric metrics
  await loadPlannerAQI();

  // Form submit
  document.getElementById('planner-form').addEventListener('submit', handleGeneratePlan);
});

// Load Current AQI for baseline
async function loadPlannerAQI() {
  const user = Auth.getUser();
  const lat = user?.latitude || 28.6139;
  const lon = user?.longitude || 77.2090;

  try {
    const data = await AirGuardAPI.getCurrentAQI(lat, lon);
    if (data.success) {
      plannerContext.aqi = data.usAqi;
      plannerContext.pm25 = data.pollutants?.pm2_5?.value || 70;
      
      const tag = document.getElementById('planner-aqi-tag');
      if (tag) {
        tag.className = `badge aqi-hero-badge ${data.badgeClass}`;
        tag.innerHTML = `<i class="fa-solid fa-wind me-1"></i> Current AQI: ${Math.round(data.usAqi || 0)} (${data.category})`;
      }
    }
  } catch (e) {
    console.warn('AQI load warning:', e);
  }
}

// Generate Plan Handler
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
  statusBadge.textContent = 'Analyzing atmospheric dynamics...';

  try {
    const res = await AirGuardAPI.getDailyPlan({
      wakeTime,
      schedule,
      travelMode,
      outdoorActivity,
      location: plannerContext.city,
      lifestyle,
      aqi: plannerContext.aqi,
      pm25: plannerContext.pm25
    });

    if (res.success && res.dailyPlan && res.dailyPlan.length > 0) {
      renderPlanItems(res.dailyPlan);
      emptyState.classList.add('d-none');
      resultsContainer.classList.remove('d-none');
      statusBadge.textContent = 'Custom Plan Active';
      showToast('Personalized daily smog plan synthesized!', 'success');
    } else {
      // If backend reports missing API key or error, provide honest structured fallback with scientific WHYs
      renderFallbackPlan(wakeTime, schedule, travelMode, outdoorActivity, plannerContext.aqi);
      emptyState.classList.add('d-none');
      resultsContainer.classList.remove('d-none');
      statusBadge.textContent = 'Standard Scientific Plan';
      if (res.code === 'MISSING_API_KEY') {
        showToast('Gemini API key is not configured in .env. Displaying evidence-based template.', 'warning');
      }
    }
  } catch (err) {
    renderFallbackPlan(wakeTime, schedule, travelMode, outdoorActivity, plannerContext.aqi);
    emptyState.classList.add('d-none');
    resultsContainer.classList.remove('d-none');
    statusBadge.textContent = 'Standard Scientific Plan';
  } finally {
    btn.disabled = false;
    btnText.classList.remove('d-none');
    btnSpinner.classList.add('d-none');
  }
}

// Render dynamic plan items
function renderPlanItems(plan) {
  const container = document.getElementById('plan-results-container');
  const icons = [
    'fa-sun text-warning',
    'fa-train-subway text-primary',
    'fa-briefcase text-info',
    'fa-house text-success',
    'fa-moon text-indigo'
  ];

  container.innerHTML = plan.map((item, index) => `
    <div class="card-custom p-3 mb-3 border-start border-4 border-success">
      <div class="d-flex align-items-center gap-2 mb-2">
        <i class="fa-solid ${icons[index % icons.length]} fs-5"></i>
        <h6 class="fw-bold mb-0 text-dark">${escapeHtml(item.period)}</h6>
      </div>
      
      <p class="small text-dark fw-semibold mb-2">${escapeHtml(item.recommendation)}</p>
      
      <div class="p-2 rounded bg-light border small">
        <strong class="text-success"><i class="fa-solid fa-microscope me-1"></i>Scientific Rationale (WHY):</strong>
        <p class="text-muted mb-0 mt-1">${escapeHtml(item.why)}</p>
      </div>
    </div>
  `).join('');
}

// Fallback Evidence-Based Plan when Gemini API Key is unconfigured
function renderFallbackPlan(wakeTime, schedule, travelMode, outdoorActivity, aqi) {
  const isDangerous = aqi > 150;
  const fallback = [
    {
      period: `Morning Routine (${wakeTime} - 08:30 AM)`,
      recommendation: isDangerous 
        ? "Keep windows and external balcony doors sealed tightly. Run bedroom HEPA purifier on maximum speed. Drink warm water before rising."
        : "Brief natural cross-ventilation acceptable between 11 AM - 3 PM, but keep windows sealed during early dawn hours.",
      why: "Dawn surface cooling creates a dense nocturnal inversion layer that traps nocturnal truck exhaust and fine particles (PM2.5) directly at head level until solar heating breaks the inversion layer."
    },
    {
      period: `Commute & Travel (${travelMode})`,
      recommendation: isDangerous 
        ? "Wear a certified N95 or FFP2 respirator with tight nasal wire adjustment. In private vehicles, set HVAC to internal cabin recirculation."
        : "Standard transit mask recommended if riding open two-wheelers or waiting at roadside bus stops.",
      why: "Vehicle tailpipes emit hot aerosols and ultrafine NO2. Without face sealing, passing trucks elevate personal particulate exposure 15-fold compared to filtered indoor baseline."
    },
    {
      period: `Work / School Routine (${schedule})`,
      recommendation: "Ensure indoor workspaces have closed entry vestibules. Maintain hydration (2.5L water) to preserve mucous membrane clearance.",
      why: "Airway respiratory cilia require adequate mucosal hydration to transport deposited particles upwards and out of the bronchial tract."
    },
    {
      period: `Exercise / Outdoor Activity Alternative (${outdoorActivity})`,
      recommendation: isDangerous 
        ? "Strictly cancel all vigorous outdoor jogging or cardio. Substitute with indoor stationary cycling, yoga, or core bodyweight training."
        : "Perform outdoor activities during midday hours when wind mixing dilutes surface concentrations.",
      why: "Strenuous aerobic exercise shifts breathing from nasal to oral, bypassing natural nasal filtration and drawing 10x higher volume of sub-micron particles deep into alveolar capillaries."
    },
    {
      period: "Evening & Rest (08:00 PM - Night)",
      recommendation: "Wipe down bedside tables and floors with a damp microfiber cloth (never dry sweep). Run air purifier on quiet night mode 2 meters from bed.",
      why: "Dry sweeping aerosolizes settled PM10 and dust mite antigens into breathing zones. Damp mopping permanently captures fine sediment without re-suspension."
    }
  ];

  renderPlanItems(fallback);
}

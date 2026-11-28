/**
 * AirGuard AI - Central Client API, state management and shared utilities.
 */

/**
 * Same-origin by default: on Vercel `/api` rewrites to the serverless backend,
 * and locally Express serves both the static UI and the API on port 3000.
 * A separate backend host can be supplied without code edits by setting
 * `window.AIRGUARD_API_BASE` or a `<meta name="airguard-api-base">` tag.
 */
function resolveApiBase() {
  const configured = window.AIRGUARD_API_BASE
    || document.querySelector('meta[name="airguard-api-base"]')?.content
    || '/api';
  const value = String(configured).trim().replace(/\/+$/, '');
  if (!value) return '/api';
  if (/^https?:\/\//i.test(value)) return value;
  return value.startsWith('/') ? value : `/${value}`;
}

const API_BASE = resolveApiBase();
const DEFAULT_LOCATION = { latitude: 28.6139, longitude: 77.2090, city: 'New Delhi', country: 'India' };
// Gemini can try multiple models server-side; keep the browser waiting longer
// than the server's per-model timeout so an explicit AI error is not lost.
const REQUEST_TIMEOUT_MS = 45000;

// Authentication & Token Management
const Auth = {
  getToken() {
    return localStorage.getItem('airguard_token');
  },
  setToken(token) {
    if (token) localStorage.setItem('airguard_token', token);
    else localStorage.removeItem('airguard_token');
  },
  getUser() {
    try {
      const raw = localStorage.getItem('airguard_user');
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      localStorage.removeItem('airguard_user');
      return null;
    }
  },
  setUser(user) {
    if (user) {
      // Older /me responses used _id; keep one canonical id for all controllers.
      const normalized = { ...user };
      if (!normalized.id && normalized._id) normalized.id = normalized._id;
      localStorage.setItem('airguard_user', JSON.stringify(normalized));
      if (normalized.theme) applyTheme(normalized.theme);
    } else {
      localStorage.removeItem('airguard_user');
    }
  },
  isLoggedIn() {
    return Boolean(this.getToken());
  },
  async logout({ skipRevocation = false } = {}) {
    // Revoke the JWT server-side when possible; a copied token must not remain
    // usable after the user signs out. Local state is always cleared.
    if (!skipRevocation && this.getToken()) {
      try {
        await request('/auth/logout', { method: 'POST', suppressLogoutOn401: true });
      } catch (_err) {
        // Local logout must still complete if the API is unreachable.
      }
    }
    this.setToken(null);
    this.setUser(null);
    window.location.href = '/login.html';
  },
  requireAuth() {
    if (!this.isLoggedIn()) {
      const current = window.location.pathname;
      // Only same-origin absolute paths are accepted by the login page.
      window.location.href = `/login.html?redirect=${encodeURIComponent(current)}`;
      return false;
    }
    return true;
  }
};

/** Returns real profile coordinates, or the documented default with a flag. */
function getProfileLocation(user) {
  if (user && Number.isFinite(user.latitude) && Number.isFinite(user.longitude)) {
    return {
      lat: user.latitude,
      lon: user.longitude,
      name: [user.city, user.country].filter(Boolean).join(', ') || 'Saved location',
      isDefault: false
    };
  }
  return {
    lat: DEFAULT_LOCATION.latitude,
    lon: DEFAULT_LOCATION.longitude,
    name: `${DEFAULT_LOCATION.city}, ${DEFAULT_LOCATION.country} (default)`,
    isDefault: true
  };
}

/** Human-readable hemisphere label. Handles zero correctly. */
function formatCoordinate(value, positive, negative) {
  if (!Number.isFinite(value)) return 'N/A';
  return `${value.toFixed(4)}° ${value < 0 ? negative : positive}`;
}

/** Never turns a missing measurement into zero or a fabricated number. */
function formatMeasurement(value, decimals = 1) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'N/A';
  return Number(value).toFixed(decimals);
}

async function request(endpoint, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const { suppressLogoutOn401 = false, ...fetchOptions } = options;
  const headers = { 'Content-Type': 'application/json', ...(fetchOptions.headers || {}) };
  const token = Auth.getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...fetchOptions,
      headers,
      // Auth uses an explicit Bearer token; never send cookies cross-origin.
      credentials: fetchOptions.credentials || 'omit',
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({
      success: false,
      error: `Server responded with HTTP ${res.status}`
    }));

    if (!res.ok && !data.error) {
      data.error = `Request failed with HTTP ${res.status}. Please try again.`;
    }
    if (res.status === 403 && /Origin not allowed/i.test(data.error || '')) {
      data.error = 'This site is not authorised to call the API. Please use the official AirGuard AI site or contact support.';
      data.code = 'ORIGIN_NOT_ALLOWED';
    }
    data.status = res.status;

    if (res.status === 401 && Auth.isLoggedIn()) {
      const validation401Codes = new Set(['INVALID_CURRENT_PASSWORD']);
      const shouldSuppressLogout = suppressLogoutOn401 || validation401Codes.has(data.code);
      if (!shouldSuppressLogout) {
        showToast('Session expired. Please log in again.', 'warning');
        // The token is already rejected; do not recurse into the logout API.
        Auth.logout({ skipRevocation: true });
      }
      return data;
    }
    return data;
  } catch (err) {
    console.error(`[API Request Error] ${endpoint}:`, err);
    return {
      success: false,
      error: err.name === 'AbortError'
        ? 'The request timed out. Please try again.'
        : 'Unable to reach the API (network or CORS error). Check your connection and try again.',
      code: 'NETWORK_ERROR'
    };
  } finally {
    clearTimeout(timer);
  }
}

// Toast Notifications System
function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-atomic', 'false');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `custom-toast ${type === 'error' ? 'toast-error' : type === 'warning' ? 'toast-warning' : ''}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const icon = type === 'error' ? 'fa-circle-exclamation text-danger'
    : type === 'warning' ? 'fa-triangle-exclamation text-warning'
      : 'fa-circle-check text-success';

  const content = document.createElement('div');
  content.className = 'flex-grow-1';
  content.textContent = String(message || '');

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn-close btn-close-sm';
  close.style.fontSize = '0.75rem';
  close.setAttribute('aria-label', 'Dismiss notification');
  close.addEventListener('click', () => toast.remove());

  toast.innerHTML = `<i class="fa-solid ${icon} fs-5" aria-hidden="true"></i>`;
  toast.append(content, close);
  container.appendChild(toast);
  setTimeout(() => {
    if (toast.parentElement) toast.remove();
  }, 4500);
}

/** XSS prevention for HTML text contexts. */
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Builds a button with listeners instead of an inline onclick attribute. */
function createSearchResultButton(result, onSelect, labelBuilder) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'list-group-item list-group-item-action py-2';
  button.innerHTML = labelBuilder(result);
  button.addEventListener('click', () => onSelect(result));
  return button;
}

/** Only accept backend colours that are valid hex values. */
function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#059669';
}

function applyTheme(theme) {
  const safeTheme = ['light', 'dark', 'eco-navy'].includes(theme) ? theme : 'light';
  document.body.classList.remove('theme-dark', 'theme-eco-navy');
  if (safeTheme === 'dark') document.body.classList.add('theme-dark');
  if (safeTheme === 'eco-navy') document.body.classList.add('theme-eco-navy');
  localStorage.setItem('airguard_theme', safeTheme);
}

async function requestUserCoordinates() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      return reject(new Error('Geolocation is not supported by your browser.'));
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy
      }),
      (err) => {
        let msg = 'Unable to access your location.';
        if (err.code === err.PERMISSION_DENIED) {
          msg = 'Location permission was denied. You can search for any city instead.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = 'Location information is currently unavailable.';
        } else if (err.code === err.TIMEOUT) {
          msg = 'Location request timed out.';
        }
        reject(new Error(msg));
      },
      { timeout: 10000, enableHighAccuracy: false }
    );
  });
}

const AirGuardAPI = {
  register: (data) => request('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login: (data) => request('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  getMe: () => request('/auth/me'),
  updateProfile: (data) => request('/auth/profile', { method: 'PUT', body: JSON.stringify(data) }),
  updatePassword: (data) => request('/auth/password', {
    method: 'PUT',
    body: JSON.stringify(data),
    suppressLogoutOn401: true
  }),

  getCurrentAQI: (lat, lon, city) => {
    const params = new URLSearchParams();
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      params.append('lat', lat);
      params.append('lon', lon);
    }
    if (city) params.append('city', city);
    return request(`/air-quality/current?${params.toString()}`);
  },
  getForecast: (lat, lon) => request(`/air-quality/forecast?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`),
  searchLocation: (query) => request(`/air-quality/search?q=${encodeURIComponent(query)}`),

  chat: (message, language = 'en', context = {}) =>
    request('/ai/chat', { method: 'POST', body: JSON.stringify({ message, language, context }) }),
  getChatHistory: () => request('/ai/history'),
  clearChatHistory: () => request('/ai/history', { method: 'DELETE' }),
  getRecommendations: (data) => request('/ai/recommendations', { method: 'POST', body: JSON.stringify(data) }),
  getDailyPlan: (data) => request('/ai/daily-plan', { method: 'POST', body: JSON.stringify(data) }),
  getGuidance: (data) => request('/ai/guidance', { method: 'POST', body: JSON.stringify(data) }),

  logActivity: (data) => request('/eco/activity', { method: 'POST', body: JSON.stringify(data) }),
  getEcoHistory: (limit = 30) => request(`/eco/history?limit=${limit}`),
  getEcoSummary: () => request('/eco/summary'),
  compareTravel: (trip) => request('/eco/compare', { method: 'POST', body: JSON.stringify(trip) }),

  getPosts: (page = 1) => request(`/community/posts?page=${page}`),
  createPost: (data) => request('/community/posts', { method: 'POST', body: JSON.stringify(data) }),
  likePost: (id) => request(`/community/posts/${encodeURIComponent(id)}/like`, { method: 'POST' }),
  getChallenges: () => request('/community/challenges'),
  getLeaderboard: () => request('/community/leaderboard'),

  getNotifications: () => request('/notifications'),
  markRead: (id) => request(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PUT' }),
  markAllRead: () => request('/notifications/read-all', { method: 'PUT' }),
  updateAlertPreferences: (prefs) => request('/notifications/preferences', { method: 'PUT', body: JSON.stringify(prefs) })
};

document.addEventListener('DOMContentLoaded', () => {
  const savedTheme = localStorage.getItem('airguard_theme') || Auth.getUser()?.theme || 'light';
  applyTheme(savedTheme);

  const user = Auth.getUser();
  const userNavEl = document.getElementById('nav-user-name');
  if (userNavEl && user) userNavEl.textContent = String(user.name || '').split(' ')[0];

  const authLinksEl = document.getElementById('nav-auth-links');
  if (authLinksEl) {
    if (Auth.isLoggedIn()) {
      authLinksEl.innerHTML = `
        <div class="dropdown">
          <button class="btn btn-sm btn-outline-emerald dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-label="Account menu">
            <i class="fa-solid fa-user-circle me-1" aria-hidden="true"></i> ${escapeHtml(user?.name || 'Account')}
          </button>
          <ul class="dropdown-menu dropdown-menu-end shadow-sm">
            <li><a class="dropdown-item" href="/dashboard.html"><i class="fa-solid fa-gauge me-2" aria-hidden="true"></i>Dashboard</a></li>
            <li><a class="dropdown-item" href="/settings.html"><i class="fa-solid fa-gear me-2" aria-hidden="true"></i>Settings</a></li>
            <li><hr class="dropdown-divider"></li>
            <li><button class="dropdown-item text-danger" type="button" data-auth-logout><i class="fa-solid fa-right-from-bracket me-2" aria-hidden="true"></i>Logout</button></li>
          </ul>
        </div>
      `;
      authLinksEl.querySelector('[data-auth-logout]')?.addEventListener('click', () => Auth.logout());
    } else {
      authLinksEl.innerHTML = `
        <a href="/login.html" class="btn btn-sm btn-outline-emerald me-2">Login</a>
        <a href="/register.html" class="btn btn-sm btn-emerald">Get Started</a>
      `;
    }
  }
});

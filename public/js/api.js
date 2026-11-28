/**
 * AirGuard AI - Central Client API & State Management
 */

const API_BASE = '/api';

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
      const u = localStorage.getItem('airguard_user');
      return u ? JSON.parse(u) : null;
    } catch (e) {
      return null;
    }
  },
  setUser(user) {
    if (user) {
      localStorage.setItem('airguard_user', JSON.stringify(user));
      if (user.theme) applyTheme(user.theme);
    } else {
      localStorage.removeItem('airguard_user');
    }
  },
  isLoggedIn() {
    return Boolean(this.getToken());
  },
  logout() {
    this.setToken(null);
    this.setUser(null);
    window.location.href = '/login.html';
  },
  requireAuth() {
    if (!this.isLoggedIn()) {
      const current = encodeURIComponent(window.location.pathname);
      window.location.href = `/login.html?redirect=${current}`;
      return false;
    }
    return true;
  }
};

// Generic Fetch Wrapper
async function request(endpoint, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const token = Auth.getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers
    });

    const data = await res.json().catch(() => ({
      success: false,
      error: `Server responded with HTTP status ${res.status}`
    }));

    if (res.status === 401 && Auth.isLoggedIn()) {
      showToast('Session expired. Please log in again.', 'warning');
      Auth.logout();
      return data;
    }

    return data;
  } catch (err) {
    console.error(`[API Request Error] ${endpoint}:`, err);
    return {
      success: false,
      error: 'Network connection failed. Please ensure the server is running.',
      details: err.message
    };
  }
}

// Toast Notifications System
function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `custom-toast ${type === 'error' ? 'toast-error' : type === 'warning' ? 'toast-warning' : ''}`;
  
  const icon = type === 'error' ? 'fa-circle-exclamation text-danger' : 
               type === 'warning' ? 'fa-triangle-exclamation text-warning' : 
               'fa-circle-check text-success';
  
  toast.innerHTML = `
    <i class="fa-solid ${icon} fs-5"></i>
    <div class="flex-grow-1">${escapeHtml(message)}</div>
    <button type="button" class="btn-close btn-close-sm" style="font-size: 0.75rem;" onclick="this.parentElement.remove()"></button>
  `;

  container.appendChild(toast);
  setTimeout(() => {
    if (toast.parentElement) toast.remove();
  }, 4500);
}

// XSS Prevention Utility
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Theme Application
function applyTheme(theme) {
  document.body.classList.remove('theme-dark', 'theme-eco-navy');
  if (theme === 'dark') {
    document.body.classList.add('theme-dark');
  } else if (theme === 'eco-navy') {
    document.body.classList.add('theme-eco-navy');
  }
  localStorage.setItem('airguard_theme', theme);
}

// Geolocation with Explicit Permission
async function requestUserCoordinates() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      return reject(new Error('Geolocation is not supported by your browser.'));
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy
        });
      },
      (err) => {
        let msg = 'Unable to access your location.';
        if (err.code === err.PERMISSION_DENIED) {
          msg = 'Location permission was denied. You can manually enter or search for any city.';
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

// API Service Endpoints
const AirGuardAPI = {
  // Auth
  register: (data) => request('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login: (data) => request('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  getMe: () => request('/auth/me'),
  updateProfile: (data) => request('/auth/profile', { method: 'PUT', body: JSON.stringify(data) }),
  updatePassword: (data) => request('/auth/password', { method: 'PUT', body: JSON.stringify(data) }),

  // Air Quality
  getCurrentAQI: (lat, lon, city) => {
    const params = new URLSearchParams();
    if (lat !== undefined && lon !== undefined) {
      params.append('lat', lat);
      params.append('lon', lon);
    }
    if (city) params.append('city', city);
    return request(`/air-quality/current?${params.toString()}`);
  },
  getForecast: (lat, lon) => request(`/air-quality/forecast?lat=${lat}&lon=${lon}`),
  searchLocation: (query) => request(`/air-quality/search?q=${encodeURIComponent(query)}`),

  // AI Assistant
  chat: (message, language = 'en', context = {}) => 
    request('/ai/chat', { method: 'POST', body: JSON.stringify({ message, language, context }) }),
  getChatHistory: () => request('/ai/history'),
  clearChatHistory: () => request('/ai/history', { method: 'DELETE' }),
  getRecommendations: (data) => request('/ai/recommendations', { method: 'POST', body: JSON.stringify(data) }),
  getDailyPlan: (data) => request('/ai/daily-plan', { method: 'POST', body: JSON.stringify(data) }),

  // Eco Travel & Impact
  logActivity: (data) => request('/eco/activity', { method: 'POST', body: JSON.stringify(data) }),
  getEcoHistory: (limit = 30) => request(`/eco/history?limit=${limit}`),
  getEcoSummary: () => request('/eco/summary'),
  compareTravel: (trip) => request('/eco/compare', { method: 'POST', body: JSON.stringify(trip) }),

  // Community
  getPosts: (page = 1) => request(`/community/posts?page=${page}`),
  createPost: (data) => request('/community/posts', { method: 'POST', body: JSON.stringify(data) }),
  likePost: (id) => request(`/community/posts/${id}/like`, { method: 'POST' }),
  getChallenges: () => request('/community/challenges'),
  getLeaderboard: () => request('/community/leaderboard'),

  // Notifications
  getNotifications: () => request('/notifications'),
  markRead: (id) => request(`/notifications/${id}/read`, { method: 'PUT' }),
  markAllRead: () => request('/notifications/read-all', { method: 'PUT' }),
  updateAlertPreferences: (prefs) => request('/notifications/preferences', { method: 'PUT', body: JSON.stringify(prefs) })
};

// Auto initialize theme on load
document.addEventListener('DOMContentLoaded', () => {
  const savedTheme = localStorage.getItem('airguard_theme') || (Auth.getUser()?.theme) || 'light';
  applyTheme(savedTheme);

  // Update navigation profile if present
  const user = Auth.getUser();
  const userNavEl = document.getElementById('nav-user-name');
  if (userNavEl && user) {
    userNavEl.textContent = user.name.split(' ')[0];
  }
  const authLinksEl = document.getElementById('nav-auth-links');
  if (authLinksEl) {
    if (Auth.isLoggedIn()) {
      authLinksEl.innerHTML = `
        <div class="dropdown">
          <button class="btn btn-sm btn-outline-emerald dropdown-toggle" type="button" data-bs-toggle="dropdown">
            <i class="fa-solid fa-user-circle me-1"></i> ${escapeHtml(user?.name || 'Account')}
          </button>
          <ul class="dropdown-menu dropdown-menu-end shadow-sm">
            <li><a class="dropdown-item" href="/dashboard.html"><i class="fa-solid fa-gauge me-2"></i>Dashboard</a></li>
            <li><a class="dropdown-item" href="/settings.html"><i class="fa-solid fa-gear me-2"></i>Settings</a></li>
            <li><hr class="dropdown-divider"></li>
            <li><button class="dropdown-item text-danger" onclick="Auth.logout()"><i class="fa-solid fa-right-from-bracket me-2"></i>Logout</button></li>
          </ul>
        </div>
      `;
    } else {
      authLinksEl.innerHTML = `
        <a href="/login.html" class="btn btn-sm btn-outline-emerald me-2">Login</a>
        <a href="/register.html" class="btn btn-sm btn-emerald">Get Started</a>
      `;
    }
  }
});

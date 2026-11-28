/**
 * AirGuard AI - Bilingual Gemini Assistant Client Controller
 *
 * Environmental values start as null. They are only populated from the real
 * Open-Meteo proxy response, so no fabricated measurement ever reaches the AI.
 */

let activeContext = {
  city: '',
  country: '',
  aqi: null,
  category: 'Data Unavailable',
  pm25: null,
  pm10: null,
  no2: null,
  lifestyle: null,
  familySize: null,
  coordinates: null
};

document.addEventListener('DOMContentLoaded', async () => {
  const user = Auth.getUser();
  const params = new URLSearchParams(window.location.search);
  const rawLat = params.get('lat');
  const rawLon = params.get('lon');
  const hasLat = rawLat !== null && String(rawLat).trim() !== '';
  const hasLon = rawLon !== null && String(rawLon).trim() !== '';
  const paramLat = hasLat ? Number(rawLat) : NaN;
  const paramLon = hasLon ? Number(rawLon) : NaN;
  const coordsInRange = Number.isFinite(paramLat) && Number.isFinite(paramLon)
    && paramLat >= -90 && paramLat <= 90 && paramLon >= -180 && paramLon <= 180;
  const fromMap = hasLat && hasLon && coordsInRange;
  if ((hasLat || hasLon) && !fromMap) {
    showToast('Map coordinates in the link were invalid and were ignored.', 'warning');
  }

  if (user) {
    if (user.city) activeContext.city = user.city;
    if (user.country) activeContext.country = user.country;
    if (user.lifestyle) activeContext.lifestyle = user.lifestyle;
    if (Number.isFinite(user.familySize)) activeContext.familySize = user.familySize;
    if (user.language === 'ta') {
      const taRadio = document.getElementById('lang-ta');
      if (taRadio) taRadio.checked = true;
    }
  }

  if (fromMap) {
    activeContext.coordinates = { lat: paramLat, lon: paramLon };
    const cityParam = String(params.get('city') || '').trim();
    activeContext.city = cityParam || 'Selected map location';
    activeContext.isMapContext = true;
  } else {
    activeContext.coordinates = getProfileLocation(user);
  }

  // Load real atmospheric context before accepting questions.
  await refreshEnvironmentalContext();

  if (Auth.isLoggedIn()) await loadPersistedHistory();

  document.getElementById('btn-send').addEventListener('click', sendMessage);
  document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  document.getElementById('btn-clear-chat').addEventListener('click', handleClearChat);
  document.querySelectorAll('[data-preset-question]').forEach((chip) => {
    chip.addEventListener('click', () => askPreset(chip.dataset.presetQuestion));
  });
});

async function refreshEnvironmentalContext() {
  const loc = activeContext.coordinates || getProfileLocation(Auth.getUser());
  try {
    const lat = Number.isFinite(loc.lat) ? loc.lat : loc.latitude;
    const lon = Number.isFinite(loc.lon) ? loc.lon : loc.longitude;
    const data = await AirGuardAPI.getCurrentAQI(lat, lon);
    if (data.success) {
      activeContext.aqi = Number.isFinite(data.usAqi) ? data.usAqi : null;
      activeContext.category = data.category || 'Data Unavailable';
      activeContext.pm25 = data.pollutants?.pm2_5?.value ?? null;
      activeContext.pm10 = data.pollutants?.pm10?.value ?? null;
      activeContext.no2 = data.pollutants?.nitrogen_dioxide?.value ?? null;

      const where = [activeContext.city, activeContext.country].filter(Boolean).join(', ') || 'Your area';
      document.getElementById('ctx-city').textContent = activeContext.isMapContext
        ? `${where} (selected on map)`
        : where;

      const badge = document.getElementById('ctx-aqi-badge');
      badge.className = `badge ${data.badgeClass || 'badge-secondary'}`;
      badge.textContent = activeContext.aqi === null
        ? 'AQI unavailable'
        : `AQI ${Math.round(activeContext.aqi)} (${activeContext.category})`;

      document.getElementById('ctx-pm25-text').textContent =
        `PM2.5: ${formatMeasurement(activeContext.pm25, 1)} µg/m³` +
        (data.timestamp ? ` · measured ${new Date(data.timestamp).toLocaleString()}` : ' · measurement time unavailable');
      return;
    }
    markContextUnavailable(data.error);
  } catch (_err) {
    markContextUnavailable('Live measurement lookup failed.');
  }
}

function markContextUnavailable(reason) {
  activeContext.aqi = null;
  activeContext.category = 'Data Unavailable';
  const badge = document.getElementById('ctx-aqi-badge');
  if (badge) {
    badge.className = 'badge badge-secondary';
    badge.textContent = 'Live AQI unavailable';
  }
  document.getElementById('ctx-pm25-text').textContent = reason || 'No live measurement available';
}

async function loadPersistedHistory() {
  try {
    const res = await AirGuardAPI.getChatHistory();
    if (res.success && Array.isArray(res.messages)) {
      const container = document.getElementById('chat-messages');
      res.messages.forEach((msg) => appendMessage(msg.role, msg.content, false));
      scrollToBottom();
    }
  } catch (_err) {
    console.warn('Chat history could not be loaded.');
  }
}

async function sendMessage() {
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text) return;

  const language = document.getElementById('lang-ta').checked ? 'ta' : 'en';
  appendMessage('user', text);
  input.value = '';

  const sendBtn = document.getElementById('btn-send');
  const sendText = document.getElementById('send-text');
  const sendSpinner = document.getElementById('send-spinner');
  sendBtn.disabled = true;
  sendText.classList.add('d-none');
  sendSpinner.classList.remove('d-none');

  const typingBubble = document.createElement('div');
  typingBubble.id = 'typing-indicator';
  typingBubble.className = 'message-bubble message-model';
  typingBubble.innerHTML = '<span class="spinner-grow spinner-grow-sm text-success me-2" role="status" aria-hidden="true"></span><span>Preparing an evidence-based response...</span>';
  document.getElementById('chat-messages').appendChild(typingBubble);
  scrollToBottom();

  try {
    const res = await AirGuardAPI.chat(text, language, activeContext);
    if (typingBubble.parentElement) typingBubble.remove();

    if (res.success) {
      appendMessage('model', res.reply);
    } else if (res.code === 'MISSING_API_KEY' || res.code === 'GEMINI_API_ERROR') {
      appendMessage('model', 'The AI service is not available right now. Please try again later; no generated advice is being shown.');
    } else {
      appendMessage('model', `Unable to answer: ${res.error || 'service unavailable'}`);
    }
  } catch (_err) {
    if (typingBubble.parentElement) typingBubble.remove();
    appendMessage('model', 'Network error: unable to reach the assistant service.');
  } finally {
    sendBtn.disabled = false;
    sendText.classList.remove('d-none');
    sendSpinner.classList.add('d-none');
    input.focus();
  }
}

function appendMessage(role, content, shouldScroll = true) {
  const container = document.getElementById('chat-messages');
  const bubble = document.createElement('div');
  bubble.className = `message-bubble ${role === 'user' ? 'message-user' : 'message-model'}`;
  bubble.setAttribute('role', role === 'user' ? 'listitem' : 'article');

  // Escape first, then apply a deliberately small markdown subset.
  const formatted = escapeHtml(content)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/\n\n/g, '<br><br>')
    .replace(/\n/g, '<br>');

  bubble.innerHTML = formatted;
  container.appendChild(bubble);
  if (shouldScroll) scrollToBottom();
}

function scrollToBottom() {
  const container = document.getElementById('chat-messages');
  container.scrollTop = container.scrollHeight;
}

function askPreset(question) {
  if (!question) return;
  const input = document.getElementById('chat-input');
  input.value = question;
  if (/[\u0B80-\u0BFF]/.test(question)) {
    const taRadio = document.getElementById('lang-ta');
    if (taRadio) taRadio.checked = true;
  }
  sendMessage();
}

async function handleClearChat() {
  if (!window.confirm('Clear this conversation?')) return;

  const container = document.getElementById('chat-messages');
  container.replaceChildren();
  const welcome = document.createElement('div');
  welcome.className = 'message-bubble message-model';
  welcome.textContent = 'Conversation cleared. How can I help you respond to air quality conditions today?';
  container.appendChild(welcome);

  if (Auth.isLoggedIn()) {
    try {
      const res = await AirGuardAPI.clearChatHistory();
      if (res.success) showToast('Saved chat history cleared.', 'success');
    } catch (_err) {
      console.warn('Clear history request failed.');
    }
  }
}

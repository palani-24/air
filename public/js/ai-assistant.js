/**
 * AirGuard AI - Bilingual Gemini Assistant Client Controller
 */

let activeContext = {
  city: 'New Delhi',
  country: 'India',
  aqi: 168,
  category: 'Unhealthy',
  pm25: 75.4,
  pm10: 120.2,
  no2: 32.5,
  lifestyle: 'Active',
  familySize: 4
};

document.addEventListener('DOMContentLoaded', async () => {
  const user = Auth.getUser();
  if (user) {
    if (user.city) activeContext.city = user.city;
    if (user.country) activeContext.country = user.country;
    if (user.lifestyle) activeContext.lifestyle = user.lifestyle;
    if (user.familySize) activeContext.familySize = user.familySize;
    if (user.language === 'ta') {
      const taRadio = document.getElementById('lang-ta');
      if (taRadio) taRadio.checked = true;
    }
  }

  // Load real atmospheric context
  await refreshEnvironmentalContext();

  // Load chat history if logged in
  if (Auth.isLoggedIn()) {
    await loadPersistedHistory();
  }

  // Event Listeners
  document.getElementById('btn-send').addEventListener('click', sendMessage);
  document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  document.getElementById('btn-clear-chat').addEventListener('click', handleClearChat);
});

// Refresh atmospheric data for context
async function refreshEnvironmentalContext() {
  const user = Auth.getUser();
  const lat = user?.latitude || 28.6139;
  const lon = user?.longitude || 77.2090;

  try {
    const data = await AirGuardAPI.getCurrentAQI(lat, lon);
    if (data.success) {
      activeContext.aqi = data.usAqi;
      activeContext.category = data.category;
      activeContext.pm25 = data.pollutants?.pm2_5?.value;
      activeContext.pm10 = data.pollutants?.pm10?.value;
      activeContext.no2 = data.pollutants?.nitrogen_dioxide?.value;

      document.getElementById('ctx-city').textContent = `${activeContext.city}, ${activeContext.country}`;
      const badge = document.getElementById('ctx-aqi-badge');
      badge.className = `badge ${data.badgeClass}`;
      badge.textContent = `AQI ${Math.round(data.usAqi || 0)} (${data.category})`;
      document.getElementById('ctx-pm25-text').textContent = `PM2.5: ${data.pollutants?.pm2_5?.value ?? 'N/A'} µg/m³`;
    }
  } catch (err) {
    document.getElementById('ctx-city').textContent = activeContext.city;
  }
}

// Load Persistent Chat History from MongoDB
async function loadPersistedHistory() {
  try {
    const res = await AirGuardAPI.getChatHistory();
    if (res.success && res.messages && res.messages.length > 0) {
      const container = document.getElementById('chat-messages');
      res.messages.forEach(msg => {
        appendMessage(msg.role, msg.content, false);
      });
      scrollToBottom();
    }
  } catch (err) {
    console.warn('Could not load chat history:', err);
  }
}

// Send Message to Gemini AI
async function sendMessage() {
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text) return;

  const isTamil = document.getElementById('lang-ta').checked;
  const language = isTamil ? 'ta' : 'en';

  // Render user message immediately
  appendMessage('user', text);
  input.value = '';

  const sendBtn = document.getElementById('btn-send');
  const sendText = document.getElementById('send-text');
  const sendSpinner = document.getElementById('send-spinner');

  sendBtn.disabled = true;
  sendText.classList.add('d-none');
  sendSpinner.classList.remove('d-none');

  // Add temporary typing indicator bubble
  const typingBubble = document.createElement('div');
  typingBubble.id = 'typing-indicator';
  typingBubble.className = 'message-bubble message-model';
  typingBubble.innerHTML = `
    <div class="d-flex align-items-center gap-2 text-muted small">
      <span class="spinner-grow spinner-grow-sm text-success" role="status"></span>
      <span>Gemini AI is analyzing atmospheric context...</span>
    </div>
  `;
  document.getElementById('chat-messages').appendChild(typingBubble);
  scrollToBottom();

  try {
    const res = await AirGuardAPI.chat(text, language, activeContext);
    
    // Remove typing indicator
    if (typingBubble.parentElement) typingBubble.remove();

    if (res.success) {
      appendMessage('model', res.reply);
    } else {
      if (res.code === 'MISSING_API_KEY') {
        appendMessage('model', `⚠️ **Gemini API Key Required**:\n${res.error}\n\nTo enable live AI generation, open the backend \`.env\` file and configure your \`GEMINI_API_KEY\`.`);
      } else {
        appendMessage('model', `⚠️ **AI Service Error**: ${res.error || 'Unable to connect to Gemini API at this time.'}`);
      }
    }
  } catch (err) {
    if (typingBubble.parentElement) typingBubble.remove();
    appendMessage('model', `⚠️ **Network Error**: Unable to reach backend AI endpoint. Please check if the server is running.`);
  } finally {
    sendBtn.disabled = false;
    sendText.classList.remove('d-none');
    sendSpinner.classList.add('d-none');
    input.focus();
  }
}

// Append Message to Chat UI
function appendMessage(role, content, shouldScroll = true) {
  const container = document.getElementById('chat-messages');
  const bubble = document.createElement('div');
  bubble.className = `message-bubble ${role === 'user' ? 'message-user' : 'message-model'}`;

  // Basic markdown-like rendering for bold text and lists
  let formatted = escapeHtml(content)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/\n\n/g, '<br><br>')
    .replace(/\n/g, '<br>');

  bubble.innerHTML = formatted;
  container.appendChild(bubble);

  if (shouldScroll) {
    scrollToBottom();
  }
}

function scrollToBottom() {
  const container = document.getElementById('chat-messages');
  container.scrollTop = container.scrollHeight;
}

// Handle Preset Chips
function askPreset(question) {
  const input = document.getElementById('chat-input');
  input.value = question;
  // If question is in Tamil, switch radio to Tamil
  if (question.includes('உடற்பயிற்சி') || question.includes('தமிழ்')) {
    const taRadio = document.getElementById('lang-ta');
    if (taRadio) taRadio.checked = true;
  }
  sendMessage();
}

// Clear Chat History
async function handleClearChat() {
  if (!confirm('Are you sure you want to clear your chat history?')) return;

  const container = document.getElementById('chat-messages');
  container.innerHTML = `
    <div class="message-bubble message-model">
      <div class="fw-bold mb-1 text-success d-flex align-items-center gap-2">
        <i class="fa-solid fa-leaf"></i> AirGuard Environmental Assistant
      </div>
      <p class="mb-0 small text-muted">Chat history cleared. How can I assist you with air quality and smog defense today?</p>
    </div>
  `;

  if (Auth.isLoggedIn()) {
    try {
      await AirGuardAPI.clearChatHistory();
      showToast('Chat history cleared from database.', 'success');
    } catch (e) {
      console.warn('Clear history failed:', e);
    }
  }
}

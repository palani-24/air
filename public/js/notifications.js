/**
 * AirGuard AI - Notifications Controller
 */

document.addEventListener('DOMContentLoaded', async () => {
  if (!Auth.isLoggedIn()) {
    Auth.requireAuth();
    return;
  }

  // Bind controls before any network wait so early clicks are never dropped.
  document.getElementById('btn-mark-all-read').addEventListener('click', markAllRead);
  document.getElementById('preferences-form').addEventListener('submit', handleSavePreferences);

  // Load preferences and notifications
  await loadNotificationsPage();
});

function updateUnreadCountText() {
  const unread = document.querySelectorAll('#notifications-feed [data-notification-id].border-primary, #notifications-feed [data-notification-id].bg-light').length;
  const el = document.getElementById('unread-count-text');
  if (el) el.textContent = `${unread} unread alert${unread === 1 ? '' : 's'}`;
}

function renderNotificationsError(container, message) {
  if (!container) return;
  container.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'alert alert-danger d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2';
  wrap.setAttribute('role', 'alert');
  const text = document.createElement('div');
  text.textContent = String(message || 'Failed to load alerts feed.');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-sm btn-outline-danger';
  btn.textContent = 'Retry';
  btn.addEventListener('click', loadNotificationsPage);
  wrap.append(text, btn);
  container.appendChild(wrap);
}

async function loadNotificationsPage() {
  const container = document.getElementById('notifications-feed');
  try {
    const res = await AirGuardAPI.getNotifications();
    if (res.success) {
      const unreadCount = Number(res.unreadCount);
      document.getElementById('unread-count-text').textContent = `${Number.isFinite(unreadCount) ? unreadCount : 0} unread alert${unreadCount === 1 ? '' : 's'}`;

      // Populate preferences form if returned
      if (res.userAlertPreferences) {
        document.getElementById('prefEnabled').checked = res.userAlertPreferences.enabled !== false;
        if (Number.isFinite(res.userAlertPreferences.aqiThreshold)) {
          document.getElementById('prefAqi').value = res.userAlertPreferences.aqiThreshold;
        }
        if (Number.isFinite(res.userAlertPreferences.pm25Threshold)) {
          document.getElementById('prefPm25').value = res.userAlertPreferences.pm25Threshold;
        }
        // Email digest delivery is not available; keep preference false.
        document.getElementById('prefEmail').checked = false;
      }

      // Populate feed
      if (Array.isArray(res.notifications) && res.notifications.length > 0) {
        container.innerHTML = res.notifications.map(n => {
          const d = new Date(n.createdAt);
          const dateLabel = Number.isNaN(d.getTime()) ? 'Unknown time' : `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          const icon = n.severity === 'critical' ? 'fa-radiation text-danger' :
                       n.severity === 'danger' ? 'fa-triangle-exclamation text-danger' :
                       n.severity === 'warning' ? 'fa-circle-exclamation text-warning' :
                       'fa-circle-info text-primary';

          return `
            <div class="p-3 rounded-3 mb-3 border ${n.read ? 'bg-white' : 'bg-light border-start border-4 border-primary'}" data-notification-id="${escapeHtml(n._id)}" role="article">
              <div class="d-flex justify-content-between align-items-start mb-1">
                <div class="d-flex align-items-center gap-2">
                  <i class="fa-solid ${icon}" aria-hidden="true"></i>
                  <strong class="text-dark small">${escapeHtml(n.title)}</strong>
                </div>
                <div class="d-flex align-items-center gap-2">
                  <span class="small text-muted">${escapeHtml(dateLabel)}</span>
                  ${!n.read ? `<button type="button" class="btn btn-sm btn-link text-primary p-0 text-decoration-none small" data-mark-read="${escapeHtml(n._id)}">Mark Read</button>` : ''}
                </div>
              </div>
              <p class="small text-muted mb-0 mt-1">${escapeHtml(n.message)}</p>
            </div>
          `;
        }).join('');
        container.querySelectorAll('[data-mark-read]').forEach((button) => {
          button.addEventListener('click', () => markRead(button.dataset.markRead));
        });
      } else {
        container.innerHTML = `<div class="p-5 text-center text-muted" role="status">No alerts have been recorded for your account yet.</div>`;
      }
    } else {
      renderNotificationsError(container, res.error || 'Failed to load alerts feed.');
    }
  } catch (err) {
    renderNotificationsError(container, 'Failed to load alerts feed.');
  }
}

async function markRead(id) {
  try {
    const res = await AirGuardAPI.markRead(id);
    if (res.success) {
      const el = [...document.querySelectorAll('[data-notification-id]')]
        .find((node) => node.dataset.notificationId === String(id));
      if (el) {
        el.classList.remove('bg-light', 'border-start', 'border-4', 'border-primary');
        el.classList.add('bg-white');
        const btn = el.querySelector('[data-mark-read]');
        if (btn) btn.remove();
      }
      updateUnreadCountText();
      showToast('Alert marked as read', 'success');
    } else {
      showToast(res.error || 'Failed to mark alert as read', 'error');
    }
  } catch (e) {
    showToast('Failed to mark alert as read', 'error');
  }
}

async function markAllRead() {
  try {
    const res = await AirGuardAPI.markAllRead();
    if (res.success) {
      showToast('All notifications marked as read', 'success');
      await loadNotificationsPage();
    }
  } catch (e) {
    showToast('Failed to mark all as read', 'error');
  }
}

async function handleSavePreferences(e) {
  e.preventDefault();
  const enabled = document.getElementById('prefEnabled').checked;
  const aqiThreshold = Number.parseInt(document.getElementById('prefAqi').value, 10);
  const pm25Threshold = Number.parseInt(document.getElementById('prefPm25').value, 10);

  const btn = document.getElementById('btn-save-prefs');
  btn.disabled = true;

  try {
    const res = await AirGuardAPI.updateAlertPreferences({
      enabled,
      aqiThreshold,
      pm25Threshold,
      emailAlerts: false
    });

    if (res.success) {
      showToast('Alert thresholds saved successfully!', 'success');
    } else {
      showToast(res.error || 'Failed to update preferences', 'error');
    }
  } catch (err) {
    showToast('Failed to update alert preferences', 'error');
  } finally {
    btn.disabled = false;
  }
}

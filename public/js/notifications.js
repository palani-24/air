/**
 * AirGuard AI - Notifications Controller
 */

document.addEventListener('DOMContentLoaded', async () => {
  if (!Auth.isLoggedIn()) {
    Auth.requireAuth();
    return;
  }

  // Load preferences and notifications
  await loadNotificationsPage();

  // Bind Buttons
  document.getElementById('btn-mark-all-read').addEventListener('click', markAllRead);
  document.getElementById('preferences-form').addEventListener('submit', handleSavePreferences);
});

async function loadNotificationsPage() {
  const container = document.getElementById('notifications-feed');
  try {
    const res = await AirGuardAPI.getNotifications();
    if (res.success) {
      document.getElementById('unread-count-text').textContent = `${res.unreadCount} unread alert${res.unreadCount === 1 ? '' : 's'}`;

      // Populate preferences form if returned
      if (res.userAlertPreferences) {
        document.getElementById('prefEnabled').checked = res.userAlertPreferences.enabled !== false;
        if (Number.isFinite(res.userAlertPreferences.aqiThreshold)) {
          document.getElementById('prefAqi').value = res.userAlertPreferences.aqiThreshold;
        }
        if (Number.isFinite(res.userAlertPreferences.pm25Threshold)) {
          document.getElementById('prefPm25').value = res.userAlertPreferences.pm25Threshold;
        }
        document.getElementById('prefEmail').checked = Boolean(res.userAlertPreferences.emailAlerts);
      }

      // Populate feed
      if (res.notifications.length > 0) {
        container.innerHTML = res.notifications.map(n => {
          const d = new Date(n.createdAt);
          const icon = n.severity === 'critical' ? 'fa-radiation text-danger' :
                       n.severity === 'danger' ? 'fa-triangle-exclamation text-danger' :
                       n.severity === 'warning' ? 'fa-circle-exclamation text-warning' :
                       'fa-circle-info text-primary';

          return `
            <div class="p-3 rounded-3 mb-3 border ${n.read ? 'bg-white' : 'bg-light border-start border-4 border-primary'}" data-notification-id="${escapeHtml(n._id)}" role="article">
              <div class="d-flex justify-content-between align-items-start mb-1">
                <div class="d-flex align-items-center gap-2">
                  <i class="fa-solid ${icon}"></i>
                  <strong class="text-dark small">${escapeHtml(n.title)}</strong>
                </div>
                <div class="d-flex align-items-center gap-2">
                  <span class="small text-muted">${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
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
    }
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger">Failed to load alerts feed.</div>`;
  }
}

async function markRead(id) {
  try {
    const res = await AirGuardAPI.markRead(id);
    if (res.success) {
      const el = [...document.querySelectorAll('[data-notification-id]')]
        .find((node) => node.dataset.notificationId === id);
      if (el) {
        el.classList.remove('bg-light', 'border-start', 'border-4', 'border-primary');
        el.classList.add('bg-white');
        const btn = el.querySelector('[data-mark-read]');
        if (btn) btn.remove();
      }
      showToast('Alert marked as read', 'success');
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
  const aqiThreshold = parseInt(document.getElementById('prefAqi').value, 10);
  const pm25Threshold = parseInt(document.getElementById('prefPm25').value, 10);
  const emailAlerts = document.getElementById('prefEmail').checked;

  const btn = document.getElementById('btn-save-prefs');
  btn.disabled = true;

  try {
    const res = await AirGuardAPI.updateAlertPreferences({
      enabled,
      aqiThreshold,
      pm25Threshold,
      emailAlerts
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

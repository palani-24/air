/**
 * AirGuard AI - Indoor air audit checklist controller.
 * External script keeps the page compatible with the strict CSP.
 */

function getIndoorAuditStorageKey() {
  const user = (typeof Auth !== 'undefined' && Auth.getUser) ? Auth.getUser() : null;
  const uid = user?.id || user?._id || 'guest';
  return `airguard_indoor_audit_${uid}`;
}

document.addEventListener('DOMContentLoaded', () => {
  const toggles = document.querySelectorAll('[data-audit-toggle]');
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(getIndoorAuditStorageKey()) || '{}') || {}; } catch (_err) { saved = {}; }

  toggles.forEach((input, index) => {
    const title = input.parentElement?.querySelector('strong')?.textContent?.trim();
    const key = input.id || `audit-${index}`;
    if (title && !input.hasAttribute('aria-label')) {
      input.setAttribute('aria-label', `Audited: ${title}`);
    }
    if (Object.prototype.hasOwnProperty.call(saved, key)) input.checked = Boolean(saved[key]);
    input.addEventListener('change', updateAuditProgress);
  });

  updateAuditProgress();
});

function updateAuditProgress() {
  const toggles = [...document.querySelectorAll('[data-audit-toggle]')];
  const saved = {};
  document.querySelectorAll('.checklist-item').forEach((item) => {
    const input = item.querySelector('[data-audit-toggle]');
    item.classList.toggle('done', Boolean(input?.checked));
  });
  toggles.forEach((input, index) => {
    saved[input.id || `audit-${index}`] = Boolean(input.checked);
  });
  try { localStorage.setItem(getIndoorAuditStorageKey(), JSON.stringify(saved)); } catch (_err) { /* ignore */ }
  const checked = toggles.filter((input) => input.checked).length;
  const badge = document.getElementById('indoor-audit-badge');
  if (badge) badge.textContent = `${checked}/${toggles.length} Audited`;
}

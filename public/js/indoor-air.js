/**
 * AirGuard AI - Indoor air audit checklist controller.
 * External script keeps the page compatible with the strict CSP.
 */

document.addEventListener('DOMContentLoaded', () => {
  const toggles = document.querySelectorAll('[data-audit-toggle]');

  toggles.forEach((input) => {
    const title = input.parentElement?.querySelector('strong')?.textContent?.trim();
    if (title && !input.hasAttribute('aria-label')) {
      input.setAttribute('aria-label', `Audited: ${title}`);
    }
    input.addEventListener('change', updateAuditProgress);
  });

  updateAuditProgress();
});

function updateAuditProgress() {
  const toggles = [...document.querySelectorAll('[data-audit-toggle]')];
  document.querySelectorAll('.checklist-item').forEach((item) => {
    const input = item.querySelector('[data-audit-toggle]');
    item.classList.toggle('done', Boolean(input?.checked));
  });
  const checked = toggles.filter((input) => input.checked).length;
  const badge = document.getElementById('indoor-audit-badge');
  if (badge) badge.textContent = `${checked}/${toggles.length} Audited`;
}

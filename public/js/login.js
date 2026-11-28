/**
 * AirGuard AI - Login page controller.
 * External script keeps the page compatible with the strict CSP.
 */

document.addEventListener('DOMContentLoaded', () => {
  if (Auth.isLoggedIn()) {
    window.location.replace('/dashboard.html');
    return;
  }

  const toggleButton = document.getElementById('togglePasswordBtn');
  toggleButton?.addEventListener('click', () => {
    const input = document.getElementById('password');
    const icon = document.getElementById('togglePasswordIcon');
    const showPassword = input.type === 'password';
    input.type = showPassword ? 'text' : 'password';
    icon.classList.replace(showPassword ? 'fa-eye' : 'fa-eye-slash', showPassword ? 'fa-eye-slash' : 'fa-eye');
    toggleButton.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
  });

  document.getElementById('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const alertBox = document.getElementById('login-alert');
    const submitButton = document.getElementById('submitBtn');
    const buttonText = document.getElementById('btnText');
    const spinner = document.getElementById('btnSpinner');

    alertBox.classList.add('d-none');
    submitButton.disabled = true;
    buttonText.classList.add('d-none');
    spinner.classList.remove('d-none');

    try {
      const result = await AirGuardAPI.login({ email, password });
      if (result.success && result.token) {
        Auth.setToken(result.token);
        Auth.setUser(result.user);
        showToast(`Welcome back, ${result.user?.name || 'friend'}!`, 'success');
        window.setTimeout(() => window.location.assign(safeRedirectTarget()), 800);
      } else {
        alertBox.textContent = result.error || 'Invalid email or password.';
        alertBox.classList.remove('d-none');
      }
    } catch (_err) {
      alertBox.textContent = 'Unable to connect to authentication service.';
      alertBox.classList.remove('d-none');
    } finally {
      submitButton.disabled = false;
      buttonText.classList.remove('d-none');
      spinner.classList.add('d-none');
    }
  });
});

/** Only allow same-origin absolute paths from the redirect query parameter. */
function safeRedirectTarget() {
  const requested = new URLSearchParams(window.location.search).get('redirect');
  if (!requested || !requested.startsWith('/') || requested.startsWith('//') || requested.includes('\\')) {
    return '/dashboard.html';
  }
  return requested;
}

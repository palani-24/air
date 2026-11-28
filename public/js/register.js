/**
 * AirGuard AI - Registration page controller.
 * External script keeps the page compatible with the strict CSP.
 */

document.addEventListener('DOMContentLoaded', () => {
  if (Auth.isLoggedIn()) {
    window.location.replace('/dashboard.html');
    return;
  }

  document.getElementById('register-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = {
      name: document.getElementById('name').value.trim(),
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('password').value,
      city: document.getElementById('city').value.trim(),
      country: document.getElementById('country').value.trim(),
      language: document.getElementById('language').value,
      lifestyle: document.getElementById('lifestyle').value,
      familySize: Number(document.getElementById('familySize').value)
    };

    const alertBox = document.getElementById('register-alert');
    const submitButton = document.getElementById('submitBtn');
    const buttonText = document.getElementById('btnText');
    const spinner = document.getElementById('btnSpinner');

    alertBox.classList.add('d-none');
    submitButton.disabled = true;
    buttonText.classList.add('d-none');
    spinner.classList.remove('d-none');

    try {
      const result = await AirGuardAPI.register(payload);
      if (result.success && result.token) {
        Auth.setToken(result.token);
        Auth.setUser(result.user);
        showToast('Account registered successfully! Redirecting...', 'success');
        window.setTimeout(() => window.location.assign('/dashboard.html'), 800);
      } else {
        alertBox.textContent = result.error || 'Failed to complete registration.';
        alertBox.classList.remove('d-none');
      }
    } catch (_err) {
      alertBox.textContent = 'Server connection error during registration.';
      alertBox.classList.remove('d-none');
    } finally {
      submitButton.disabled = false;
      buttonText.classList.remove('d-none');
      spinner.classList.add('d-none');
    }
  });
});

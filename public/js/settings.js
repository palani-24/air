/**
 * AirGuard AI - Settings & Profile Controller
 */

document.addEventListener('DOMContentLoaded', async () => {
  if (!Auth.isLoggedIn()) {
    Auth.requireAuth();
    return;
  }

  // Populate profile form from storage or backend
  populateProfile();

  // Form Submissions
  document.getElementById('profile-form').addEventListener('submit', handleUpdateProfile);
  document.getElementById('password-form').addEventListener('submit', handleUpdatePassword);
  document.querySelectorAll('[data-auth-logout]').forEach((button) => {
    // The shared navigation button is already wired by api.js.
    if (button.closest('#nav-auth-links')) return;
    button.addEventListener('click', () => Auth.logout());
  });
  document.querySelectorAll('[data-theme-option]').forEach((input) => {
    input.addEventListener('change', () => changeTheme(input.value));
  });
});

async function populateProfile() {
  const user = Auth.getUser();
  if (user) {
    fillFields(user);
  }

  try {
    const res = await AirGuardAPI.getMe();
    if (res.success && res.user) {
      Auth.setUser(res.user);
      fillFields(res.user);
    }
  } catch (err) {
    console.warn('Failed to refresh user profile:', err);
  }
}

function fillFields(user) {
  document.getElementById('profName').value = user.name || '';
  document.getElementById('profEmail').value = user.email || '';
  document.getElementById('profCity').value = user.city || 'New Delhi';
  document.getElementById('profCountry').value = user.country || 'India';
  document.getElementById('profLanguage').value = user.language || 'en';
  document.getElementById('profFamilySize').value = user.familySize || 4;
  document.getElementById('profLifestyle').value = user.lifestyle || 'Active';

  const theme = user.theme || localStorage.getItem('airguard_theme') || 'light';
  if (theme === 'dark') document.getElementById('themeDark').checked = true;
  else if (theme === 'eco-navy') document.getElementById('themeEcoNavy').checked = true;
  else document.getElementById('themeLight').checked = true;
}

// Change Theme
async function changeTheme(theme) {
  applyTheme(theme);
  if (Auth.isLoggedIn()) {
    try {
      const res = await AirGuardAPI.updateProfile({ theme });
      if (res.success && res.user) Auth.setUser(res.user);
    } catch (_err) {
      // Theme still applies locally; profile sync will retry on next save.
    }
  }
}

// Handle Profile Update
async function handleUpdateProfile(e) {
  e.preventDefault();
  const name = document.getElementById('profName').value.trim();
  const city = document.getElementById('profCity').value.trim();
  const country = document.getElementById('profCountry').value.trim();
  const language = document.getElementById('profLanguage').value;
  const familySize = parseInt(document.getElementById('profFamilySize').value, 10);
  const lifestyle = document.getElementById('profLifestyle').value;

  const btn = document.getElementById('btn-save-profile');
  btn.disabled = true;

  try {
    const res = await AirGuardAPI.updateProfile({
      name, city, country, language, familySize, lifestyle
    });

    if (res.success) {
      Auth.setUser(res.user);
      showToast('Profile and preferences updated successfully!', 'success');
    } else {
      showToast(res.error || 'Failed to update profile', 'error');
    }
  } catch (err) {
    showToast('Failed to update profile', 'error');
  } finally {
    btn.disabled = false;
  }
}

// Handle Password Update
async function handleUpdatePassword(e) {
  e.preventDefault();
  const currentPassword = document.getElementById('currPassword').value;
  const newPassword = document.getElementById('newPassword').value;
  const alertBox = document.getElementById('password-alert');
  const btn = document.getElementById('btn-update-password');

  alertBox.classList.add('d-none');
  btn.disabled = true;

  try {
    const res = await AirGuardAPI.updatePassword({ currentPassword, newPassword });
    if (res.success) {
      showToast('Password updated successfully!', 'success');
      document.getElementById('password-form').reset();
    } else {
      alertBox.textContent = res.error || 'Failed to update password';
      alertBox.classList.remove('d-none');
    }
  } catch (err) {
    alertBox.textContent = 'Server error during password update';
    alertBox.classList.remove('d-none');
  } finally {
    btn.disabled = false;
  }
}

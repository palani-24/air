(function () {
  try {
    var key = 'airguard_theme';
    var saved = localStorage.getItem(key);
    var theme = (saved === 'dark' || saved === 'eco-navy' || saved === 'light') ? saved : 'light';
    document.documentElement.setAttribute('data-theme-preload', theme);
    var apply = function () {
      if (!document.body) return;
      document.body.classList.remove('theme-dark', 'theme-eco-navy');
      if (theme === 'dark') document.body.classList.add('theme-dark');
      if (theme === 'eco-navy') document.body.classList.add('theme-eco-navy');
    };
    if (document.body) apply();
    else document.addEventListener('DOMContentLoaded', apply, { once: true });
  } catch (_err) { /* ignore */ }
})();
